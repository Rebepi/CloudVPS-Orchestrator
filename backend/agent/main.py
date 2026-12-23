import re
import time
import uuid
from typing import Any
from fastapi import FastAPI, Header, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from .config import settings
from .inventory.collector import collector
from .providers.kvm_provider import kvm_provider
from .providers.simulated_provider import simulated_provider

app = FastAPI(title="CloudVPS-Orchestrator Hypervisor Agent", version="2.0.0")


def get_active_provider():
    virt = collector.check_virtualization()
    if virt["provider_mode"] == "kvm":
        return kvm_provider
    return simulated_provider


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    for error in exc.errors():
        if error.get("loc") == ("header", "x-agent-token"):
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"detail": "Invalid or missing agent token"},
            )
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": exc.errors()},
    )


def verify_token(x_agent_token: str | None) -> None:
    if not x_agent_token or x_agent_token != settings.agent_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing agent token",
        )


def _is_protected(instance_id: str) -> bool:
    protected = {s.strip() for s in settings.protected_instance_ids.split(",") if s.strip()}
    return instance_id.lower() in protected


class InstanceCreateRequest(BaseModel):
    id: str = Field(min_length=8, max_length=64)
    name: str = Field(min_length=2, max_length=63)
    vcpu: int = Field(ge=1, le=128)
    memory_bytes: int = Field(ge=512 * 1024 * 1024, le=512 * 1024 * 1024 * 1024)
    disk_bytes: int = Field(ge=5 * 1024 * 1024 * 1024, le=4000 * 1024 * 1024 * 1024)
    ssh_user: str = Field(default="vpsuser", pattern=r"^[a-z_][a-z0-9_-]{0,31}$")
    ssh_public_key: str = Field(default="", max_length=4096)
    base_image_path: str = Field(
        default=f"{settings.images_dir}/debian-12-genericcloud-amd64.qcow2"
    )
    pool_dir: str | None = Field(default=None)
    ssh_port: int | None = Field(default=None, ge=1024, le=65535)
    is_dedicated_cpu: bool = False

    @field_validator("id")
    @classmethod
    def validate_id(cls, v: str) -> str:
        if not re.match(r"^[a-zA-Z0-9_-]+$", v):
            raise ValueError("Instance id must be alphanumeric with dashes or underscores")
        return v


class InstanceActionRequest(BaseModel):
    action: str = Field(pattern="^(start|stop|shutdown|reboot|force_stop|restart|resize)$")
    force: bool = False
    new_vcpu: int | None = Field(default=None, ge=1, le=128)
    new_memory_bytes: int | None = Field(default=None, ge=512 * 1024 * 1024)
    new_disk_bytes: int | None = Field(default=None, ge=5 * 1024 * 1024 * 1024)
    rescue_iso_path: str | None = None


class SnapshotRequest(BaseModel):
    name: str = Field(min_length=2, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")


class BackupExportRequest(BaseModel):
    target_backup_path: str = Field(min_length=5, max_length=255)


@app.get("/health")
def health() -> dict[str, Any]:
    diag = collector.get_diagnostics()
    return {
        "status": "ok" if diag["operational"] else "degraded",
        "operational": diag["operational"],
        "provider_mode": diag["provider_mode"],
        "timestamp": time.time(),
    }


@app.get("/inventory")
def get_inventory(x_agent_token: str | None = Header(None)) -> dict[str, Any]:
    verify_token(x_agent_token)
    return collector.collect()


@app.get("/host-profile")
def get_host_profile(x_agent_token: str | None = Header(None)) -> dict[str, Any]:
    verify_token(x_agent_token)
    inv = collector.collect()
    return {
        "os": inv["os"],
        "is_wsl": inv["is_wsl"],
        "hostname": inv["hostname"],
        "adaptive_profile": inv["adaptive_profile"],
        "recommended_wslconfig": inv["recommended_wslconfig"],
        "provider_mode": inv["virtualization"]["provider_mode"],
    }


@app.get("/diagnostics")
def get_diagnostics(x_agent_token: str | None = Header(None)) -> dict[str, Any]:
    verify_token(x_agent_token)
    return collector.get_diagnostics()


@app.get("/capabilities")
def get_capabilities(x_agent_token: str | None = Header(None)) -> dict[str, Any]:
    verify_token(x_agent_token)
    return get_active_provider().capabilities()


@app.post("/test-vm")
def run_test_vm(x_agent_token: str | None = Header(None)) -> dict[str, Any]:
    verify_token(x_agent_token)
    diag = collector.get_diagnostics()
    if not diag["operational"]:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "message": "Hypervisor not operational for test VM",
                "diagnostics": diag["checks"],
            },
        )
    provider = get_active_provider()
    test_id = f"test-{uuid.uuid4().hex[:8]}"
    spec = {
        "id": test_id,
        "name": test_id,
        "vcpu": 1,
        "memory_bytes": 512 * 1024 * 1024,
        "disk_bytes": 5 * 1024 * 1024 * 1024,
        "ssh_user": "testuser",
        "ssh_public_key": "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGo4Z1k7Yq5n2W0p3z4x8v7u test@local",
    }
    try:
        provider.create(spec)
        if diag["provider_mode"] == "kvm":
            time.sleep(2.0)
        inspected = provider.inspect(test_id)
        provider.delete(test_id)
        return {
            "success": True,
            "hypervisor": diag["hypervisor"]["hypervisor"],
            "provider_mode": diag["provider_mode"],
            "test_instance_id": test_id,
            "status_observed": inspected.get("status"),
        }
    except Exception as exc:
        provider.delete(test_id)
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/instances")
def create_instance(
    req: InstanceCreateRequest, x_agent_token: str | None = Header(None)
) -> dict[str, Any]:
    verify_token(x_agent_token)
    try:
        return get_active_provider().create(req.model_dump())
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/instances/{instance_id}")
def inspect_instance(
    instance_id: str, x_agent_token: str | None = Header(None)
) -> dict[str, Any]:
    verify_token(x_agent_token)
    res = get_active_provider().inspect(instance_id)
    if not res.get("exists"):
        raise HTTPException(status_code=404, detail="Instance not found")
    return res


@app.post("/instances/{instance_id}/actions")
def perform_instance_action(
    instance_id: str,
    req: InstanceActionRequest,
    x_agent_token: str | None = Header(None),
) -> dict[str, Any]:
    verify_token(x_agent_token)
    if _is_protected(instance_id):
        raise HTTPException(
            status_code=403,
            detail="Operacion denegada: El anfitrion fisico (host) no puede ser alterado ni operado.",
        )

    provider = get_active_provider()
    action = req.action.lower()
    try:
        if action == "start":
            return provider.start(instance_id, rescue_iso_path=req.rescue_iso_path)
        if action in ("stop", "shutdown"):
            return provider.stop(instance_id, force=req.force)
        if action == "force_stop":
            return provider.stop(instance_id, force=True)
        if action in ("reboot", "restart"):
            try:
                provider.stop(instance_id, force=req.force)
            except Exception:
                pass
            time.sleep(0.5)
            return provider.start(instance_id)
        if action == "resize":
            if not req.new_vcpu or not req.new_memory_bytes or not req.new_disk_bytes:
                raise HTTPException(
                    status_code=400,
                    detail="Missing new_vcpu, new_memory_bytes, or new_disk_bytes for resize",
                )
            return provider.resize(
                instance_id, req.new_vcpu, req.new_memory_bytes, req.new_disk_bytes
            )
        raise HTTPException(status_code=400, detail=f"Unsupported action {action}")
    except KeyError:
        raise HTTPException(status_code=404, detail="Instance not found")
    except TimeoutError as te:
        raise HTTPException(status_code=408, detail=str(te))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.delete("/instances/{instance_id}")
def delete_instance(
    instance_id: str, x_agent_token: str | None = Header(None)
) -> dict[str, Any]:
    verify_token(x_agent_token)
    if _is_protected(instance_id):
        raise HTTPException(
            status_code=403,
            detail="Operacion denegada: El anfitrion fisico (host) no puede ser eliminado.",
        )
    return get_active_provider().delete(instance_id)


@app.get("/instances/{instance_id}/metrics")
def get_instance_metrics(
    instance_id: str, x_agent_token: str | None = Header(None)
) -> dict[str, Any]:
    verify_token(x_agent_token)
    return get_active_provider().metrics(instance_id)


@app.get("/instances/{instance_id}/ssh-fingerprint")
def get_ssh_fingerprint(
    instance_id: str, x_agent_token: str | None = Header(None)
) -> dict[str, str]:
    verify_token(x_agent_token)
    return {"fingerprint": get_active_provider().get_ssh_fingerprint(instance_id)}


@app.post("/instances/{instance_id}/snapshots")
def create_snapshot(
    instance_id: str,
    req: SnapshotRequest,
    x_agent_token: str | None = Header(None),
) -> dict[str, Any]:
    verify_token(x_agent_token)
    try:
        get_active_provider().snapshot_create(instance_id, req.name)
        return {"status": "created", "snapshot": req.name}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/instances/{instance_id}/snapshots/{name}/revert")
def revert_snapshot(
    instance_id: str, name: str, x_agent_token: str | None = Header(None)
) -> dict[str, Any]:
    verify_token(x_agent_token)
    try:
        get_active_provider().snapshot_revert(instance_id, name)
        return {"status": "reverted", "snapshot": name}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.delete("/instances/{instance_id}/snapshots/{name}")
def delete_snapshot(
    instance_id: str, name: str, x_agent_token: str | None = Header(None)
) -> dict[str, Any]:
    verify_token(x_agent_token)
    try:
        get_active_provider().snapshot_delete(instance_id, name)
        return {"status": "deleted", "snapshot": name}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/instances/{instance_id}/backup-export")
def export_backup(
    instance_id: str,
    req: BackupExportRequest,
    x_agent_token: str | None = Header(None),
) -> dict[str, Any]:
    verify_token(x_agent_token)
    try:
        dst = get_active_provider().backup_export(instance_id, req.target_backup_path)
        return {"status": "exported", "backup_path": dst}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
import datetime
import re
import urllib.parse
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends
from fastapi.responses import RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session
from .config import settings
from .models.base import engine, Base, get_db, SessionLocal
from .models.entities import Node, StoragePool, Operation, utcnow
from .routers import (
    auth,
    capacity,
    instances,
    ssh_keys,
    images,
    nodes,
    admin,
    operations,
    events,
    backups,
    network,
    projects,
    tokens,
    automation,
    terminal,
)
from ..agent.inventory.collector import collector


def _bootstrap_local_node_if_empty() -> None:
    try:
        if settings.database_url.startswith("sqlite"):
            Base.metadata.create_all(bind=engine)
        db = SessionLocal()
        try:
            if db.query(Node).count() == 0:
                inv = collector.collect()
                profile = inv["adaptive_profile"]
                disks = inv["disks"]
                node = Node(
                    name=f"local-{inv['hostname'].lower()[:24]}",
                    hostname=inv["hostname"],
                    agent_url=settings.agent_url,
                    status="online",
                    hypervisor_type=inv["virtualization"]["hypervisor"],
                    total_cpu_cores=profile["physical_cores"],
                    total_cpu_threads=profile["logical_threads"],
                    total_memory_bytes=profile["total_memory_bytes"],
                    host_reserved_cpu=profile["host_reserved_cpu"],
                    host_reserved_memory_bytes=profile["host_reserved_memory_bytes"],
                    safety_margin_memory_bytes=profile["safety_margin_memory_bytes"],
                    vm_overhead_memory_bytes=profile["vm_overhead_memory_bytes"],
                )
                db.add(node)
                db.flush()

                primary_disk = disks[0] if disks else None
                pool_path = primary_disk["path"] if primary_disk else "/"
                pool_name = primary_disk["name"] if primary_disk else "Primary Storage"
                pool_total = primary_disk["total_bytes"] if primary_disk else 100 * 1024 * 1024 * 1024
                pool = StoragePool(
                    node_id=node.id,
                    name=pool_name,
                    path=pool_path,
                    total_bytes=pool_total,
                    host_reserved_bytes=profile["disk_host_reserved_bytes"],
                    safety_margin_bytes=profile["disk_safety_margin_bytes"],
                )
                db.add(pool)
                db.commit()
        finally:
            db.close()
    except Exception:
        pass


def _build_cors_regex() -> str:
    escaped_hosts = ["localhost", r"127\.0\.0\.1"]
    if settings.public_domain and settings.public_domain not in ("localhost", "127.0.0.1"):
        escaped_hosts.append(re.escape(settings.public_domain))
    if settings.cors_origins:
        for origin in settings.cors_origins.split(","):
            host = origin.strip().replace("https://", "").replace("http://", "").split("/")[0].split(":")[0]
            if host:
                escaped_hosts.append(re.escape(host))
    joined = "|".join(dict.fromkeys(escaped_hosts))
    return rf"https?://({joined})(:\d+)?"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _bootstrap_local_node_if_empty()
    yield


app = FastAPI(
    title="CloudVPS-Orchestrator Core API",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=_build_cors_regex(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api/v1")
app.include_router(capacity.router, prefix="/api/v1")
app.include_router(instances.router, prefix="/api/v1")
app.include_router(ssh_keys.router, prefix="/api/v1")
app.include_router(images.router, prefix="/api/v1")
app.include_router(nodes.router, prefix="/api/v1")
app.include_router(admin.router, prefix="/api/v1")
app.include_router(operations.router, prefix="/api/v1")
app.include_router(events.router, prefix="/api/v1")
app.include_router(backups.router, prefix="/api/v1")
app.include_router(network.router, prefix="/api/v1")
app.include_router(projects.router, prefix="/api/v1")
app.include_router(tokens.router, prefix="/api/v1")
app.include_router(automation.router, prefix="/api/v1")
app.include_router(terminal.router, prefix="/api/v1")


@app.get("/invite")
def redirect_to_frontend_invite(token: str = "", email: str = ""):
    target = f"{settings.public_url.rstrip('/')}/invite"
    params = []
    if token:
        params.append(f"token={urllib.parse.quote(token)}")
    if email:
        params.append(f"email={urllib.parse.quote(email)}")
    if params:
        target += "?" + "&".join(params)
    return RedirectResponse(url=target, status_code=302)


@app.get("/api/v1/health")
@app.get("/health/live")
def api_liveness():
    return {"status": "ok", "timestamp": utcnow().isoformat()}


@app.get("/api/v1/health/ready")
@app.get("/health/ready")
def api_readiness(db: Session = Depends(get_db)):
    db_ok = False
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    active_nodes = 0
    try:
        active_nodes = db.query(Node).filter(Node.status == "online").count()
    except Exception:
        pass

    recent_worker_heartbeat = False
    try:
        recent_cutoff = utcnow() - datetime.timedelta(minutes=2)
        recent_worker_heartbeat = (
            db.query(Operation).filter(Operation.worker_heartbeat >= recent_cutoff).count() > 0
        )
    except Exception:
        pass

    is_ready = db_ok and active_nodes > 0

    return {
        "status": "ready" if is_ready else "not_ready",
        "database": "connected" if db_ok else "disconnected",
        "active_nodes": active_nodes,
        "worker_active": recent_worker_heartbeat,
        "timestamp": utcnow().isoformat(),
    }
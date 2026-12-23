import argparse
import shutil
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.agent.inventory.collector import collector
from backend.agent.inventory.profile import recommend_wslconfig
from backend.api.config import settings
from backend.api.models.base import Base, SessionLocal, engine
from backend.api.models.entities import Node, StoragePool

GIB = 1024 * 1024 * 1024


def sync_database_with_host(inv: dict) -> None:
    if settings.database_url.startswith("sqlite"):
        Base.metadata.create_all(bind=engine)

    profile = inv["adaptive_profile"]
    disks = inv["disks"]
    db = SessionLocal()
    try:
        node = db.query(Node).first()
        if not node:
            node = Node(
                name=f"local-{inv['hostname'].lower()[:24]}",
                hostname=inv["hostname"],
                agent_url=settings.agent_url,
                status="online",
                hypervisor_type=inv["virtualization"]["hypervisor"],
            )
            db.add(node)

        node.hostname = inv["hostname"]
        node.hypervisor_type = inv["virtualization"]["hypervisor"]
        node.status = "online"
        node.total_cpu_cores = profile["physical_cores"]
        node.total_cpu_threads = profile["logical_threads"]
        node.total_memory_bytes = profile["total_memory_bytes"]
        node.host_reserved_cpu = profile["host_reserved_cpu"]
        node.host_reserved_memory_bytes = profile["host_reserved_memory_bytes"]
        node.safety_margin_memory_bytes = profile["safety_margin_memory_bytes"]
        node.vm_overhead_memory_bytes = profile["vm_overhead_memory_bytes"]
        db.flush()

        existing_pools = {
            p.path: p for p in db.query(StoragePool).filter(StoragePool.node_id == node.id).all()
        }
        for disk in disks:
            pool = existing_pools.get(disk["path"])
            if not pool:
                pool = StoragePool(
                    node_id=node.id,
                    name=disk["name"],
                    path=disk["path"],
                    total_bytes=disk["total_bytes"],
                    host_reserved_bytes=profile["disk_host_reserved_bytes"],
                    safety_margin_bytes=profile["disk_safety_margin_bytes"],
                )
                db.add(pool)
            else:
                pool.name = disk["name"]
                pool.total_bytes = disk["total_bytes"]
                pool.host_reserved_bytes = profile["disk_host_reserved_bytes"]
                pool.safety_margin_bytes = profile["disk_safety_margin_bytes"]

        db.commit()
    finally:
        db.close()


def main():
    parser = argparse.ArgumentParser(
        description="Detecta recursos del equipo y configura presupuestos adaptativos y .wslconfig (automatico o manual)"
    )
    parser.add_argument("--wsl-mode", choices=["auto", "manual"], default=None)
    parser.add_argument("--processors", type=int, default=None)
    parser.add_argument("--memory-gb", type=int, default=None)
    parser.add_argument("--swap-gb", type=int, default=None)
    parser.add_argument("--no-nested", action="store_true")
    parser.add_argument("--write-wslconfig", action="store_true")
    parser.add_argument("--install-user-wslconfig", action="store_true")
    parser.add_argument("--sync-db", action="store_true")
    args = parser.parse_args()

    inv = collector.collect()
    profile = inv["adaptive_profile"]
    mem_host = inv["memory"].get("host_total_bytes", inv["memory"]["total_bytes"])

    eff_mode = args.wsl_mode or settings.wsl_mode
    eff_processors = args.processors if args.processors is not None else settings.wsl_processors
    eff_memory = args.memory_gb if args.memory_gb is not None else settings.wsl_memory_gb
    eff_swap = args.swap_gb if args.swap_gb is not None else settings.wsl_swap_gb
    eff_nested = False if args.no_nested else settings.wsl_nested_virtualization

    try:
        wsl = recommend_wslconfig(
            logical_threads=profile["logical_threads"],
            host_memory_bytes=mem_host,
            mode=eff_mode,
            processors=eff_processors,
            memory_gib=eff_memory,
            swap_gib=eff_swap,
            nested_virtualization=eff_nested,
        )
    except ValueError as exc:
        sys.stderr.write(f"Error en configuracion WSL2: {exc}\n")
        sys.exit(1)

    print(f"Host: {inv['hostname']} ({inv['os']} {inv['os_release']})")
    print(f"Hardware Tier: {profile['hardware_tier'].upper()}")
    print(
        f"Hypervisor Mode: {inv['virtualization']['provider_mode']} "
        f"({inv['virtualization']['hypervisor']})"
    )
    print(
        f"CPU: {profile['physical_cores']} cores / {profile['logical_threads']} threads -> "
        f"Pool: {profile['pool_total_vcpu']} vCPU (Host reserved: {profile['host_reserved_cpu']})"
    )
    print(
        f"RAM: {profile['total_memory_bytes'] / GIB:.1f} GiB -> "
        f"Pool: {profile['pool_total_memory_bytes'] / GIB:.1f} GiB "
        f"(Host reserved: {profile['host_reserved_memory_bytes'] / GIB:.1f} GiB, "
        f"Margin: {profile['safety_margin_memory_bytes'] / GIB:.2f} GiB)"
    )
    print(
        f"WSL2 Profile ({wsl['mode']}): processors={wsl['processors']}, "
        f"memory={wsl['memory_gib']}GB, swap={wsl['swap_gib']}GB, "
        f"nested={wsl['nested_virtualization']}"
    )
    for warn in wsl["warnings"]:
        print(f"  [WARN] {warn}")

    print(f"Detected Disks ({len(inv['disks'])}):")
    for d in inv["disks"]:
        print(
            f"  - {d['name']} [{d['path']}]: "
            f"{d['free_bytes'] / GIB:.1f} GiB free / {d['total_bytes'] / GIB:.1f} GiB total"
        )

    if args.write_wslconfig:
        target = PROJECT_ROOT / ".wslconfig"
        target.write_text(wsl["content"], encoding="utf-8")
        print(f"\nArchivo .wslconfig generado en: {target}")

    if args.install_user_wslconfig:
        user_target = Path.home() / ".wslconfig"
        if user_target.exists():
            backup_path = Path.home() / ".wslconfig.bak"
            shutil.copy2(user_target, backup_path)
            print(f"Respaldo previo guardado en: {backup_path}")
        user_target.write_text(wsl["content"], encoding="utf-8")
        print(f"Archivo instalado en: {user_target}")
        print("Ejecuta 'wsl --shutdown' para aplicar los nuevos limites de WSL2.")

    if args.sync_db:
        sync_database_with_host(inv)
        print("Nodo y StoragePools sincronizados en base de datos.")


if __name__ == "__main__":
    main()
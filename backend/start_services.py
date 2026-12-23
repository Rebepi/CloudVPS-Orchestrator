import subprocess
import sys
import time
import urllib.request
import urllib.error

def check_url(url: str, timeout: float = 2.0) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False

def start_all():
    sys.stdout.write("Starting VPS Platform Services...\n")

    agent_proc = subprocess.Popen([
        sys.executable, "-m", "uvicorn", "backend.agent.main:app",
        "--host", "127.0.0.1", "--port", "8001"
    ])

    api_proc = subprocess.Popen([
        sys.executable, "-m", "uvicorn", "backend.api.main:app",
        "--host", "0.0.0.0", "--port", "8000"
    ])

    worker_proc = subprocess.Popen([
        sys.executable, "-m", "backend.worker.main"
    ])

    agent_ready = False
    api_ready = False
    for _ in range(15):
        time.sleep(1.0)
        if not agent_ready and check_url("http://127.0.0.1:8001/health"):
            agent_ready = True
        if not api_ready and check_url("http://127.0.0.1:8000/api/v1/health"):
            api_ready = True
        if agent_ready and api_ready:
            break

    if agent_proc.poll() is not None:
        sys.stderr.write(f"Agent failed to start. Exit code: {agent_proc.returncode}\n")
    else:
        sys.stdout.write(f"Agent running (ready={agent_ready}) on port 8001\n")

    if api_proc.poll() is not None:
        sys.stderr.write(f"API failed to start. Exit code: {api_proc.returncode}\n")
    else:
        sys.stdout.write(f"API running (ready={api_ready}) on port 8000\n")

    if worker_proc.poll() is not None:
        sys.stderr.write(f"Worker failed to start. Exit code: {worker_proc.returncode}\n")
    else:
        sys.stdout.write("Background Worker running\n")

    try:
        while True:
            time.sleep(1.0)
            if agent_proc.poll() is not None or api_proc.poll() is not None or worker_proc.poll() is not None:
                sys.stderr.write("One or more services unexpectedly stopped. Terminating all...\n")
                break
    except KeyboardInterrupt:
        pass
    finally:
        sys.stdout.write("Stopping services...\n")
        for p in (agent_proc, api_proc, worker_proc):
            try:
                p.terminate()
                p.wait(timeout=5)
            except Exception:
                try:
                    p.kill()
                except Exception:
                    pass
        sys.stdout.write("All services stopped.\n")

if __name__ == "__main__":
    start_all()
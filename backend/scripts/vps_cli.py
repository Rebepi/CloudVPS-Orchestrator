import argparse
import json
import os
import sys
import time
import urllib.parse
import urllib.request

def api_call(base_url: str, path: str, method: str = "GET", data: dict | None = None, token: str | None = None) -> dict:
    url = f"{base_url.rstrip('/')}/{path.lstrip('/')}"
    req = urllib.request.Request(url, method=method)
    req.add_header("Accept", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    if data is not None:
        req.add_header("Content-Type", "application/json")
        body_bytes = json.dumps(data).encode("utf-8")
        req.data = body_bytes

    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            content = resp.read().decode("utf-8")
            return json.loads(content) if content else {}
    except urllib.error.HTTPError as e:
        error_body = e.read().decode("utf-8")
        try:
            parsed = json.loads(error_body)
            sys.stderr.write(f"API Error ({e.code}): {json.dumps(parsed, indent=2)}\n")
        except Exception:
            sys.stderr.write(f"API Error ({e.code}): {error_body}\n")
        sys.exit(1)
    except Exception as ex:
        sys.stderr.write(f"Connection Error: {str(ex)}\n")
        sys.exit(1)

def main():
    parser = argparse.ArgumentParser(description="VPS Platform Automation CLI")
    parser.add_argument("--api-url", default=os.getenv("VPS_API_URL", "http://127.0.0.1:8000/api/v1"))
    parser.add_argument("--token", default=os.getenv("VPS_API_TOKEN"))

    subparsers = parser.add_subparsers(dest="command")

    subparsers.add_parser("list-instances")

    create_p = subparsers.add_parser("create-instance")
    create_p.add_argument("--name", required=True)
    create_p.add_argument("--image-id", type=int, required=True)
    create_p.add_argument("--vcpu", type=int, default=2)
    create_p.add_argument("--memory-gib", type=float, default=2.0)
    create_p.add_argument("--disk-gib", type=float, default=20.0)
    create_p.add_argument("--key-id", type=int, required=True)
    create_p.add_argument("--idempotency-key", default=None)

    wait_p = subparsers.add_parser("wait-operation")
    wait_p.add_argument("operation_id", type=int)
    wait_p.add_argument("--timeout", type=int, default=120)

    start_p = subparsers.add_parser("start")
    start_p.add_argument("instance_id", type=int)

    stop_p = subparsers.add_parser("stop")
    stop_p.add_argument("instance_id", type=int)
    stop_p.add_argument("--force", action="store_true")

    backup_p = subparsers.add_parser("backup")
    backup_p.add_argument("instance_id", type=int)

    quote_p = subparsers.add_parser("quote")
    quote_p.add_argument("--node-id", type=int, default=1)
    quote_p.add_argument("--vcpu", type=int, default=2)
    quote_p.add_argument("--memory-gib", type=float, default=2.0)
    quote_p.add_argument("--disk-gib", type=float, default=20.0)

    args = parser.parse_args()

    token = args.token
    if not token:
        token_path = os.path.expanduser("~/.vps_token")
        if os.path.exists(token_path):
            with open(token_path, "r") as f:
                token = f.read().strip()

    if not args.command:
        parser.print_help()
        sys.exit(0)

    if args.command == "list-instances":
        res = api_call(args.api_url, "/instances", token=token)
        sys.stdout.write(json.dumps(res, indent=2) + "\n")
    elif args.command == "create-instance":
        payload = {
            "name": args.name,
            "image_id": args.image_id,
            "vcpu": args.vcpu,
            "memory_gib": args.memory_gib,
            "disk_gib": args.disk_gib,
            "ssh_key_id": args.key_id,
            "idempotency_key": args.idempotency_key
        }
        res = api_call(args.api_url, "/instances", method="POST", data=payload, token=token)
        sys.stdout.write(json.dumps(res, indent=2) + "\n")
    elif args.command == "wait-operation":
        op_id = args.operation_id
        deadline = time.time() + args.timeout
        while time.time() < deadline:
            res = api_call(args.api_url, f"/operations/{op_id}", token=token)
            state = res.get("state")
            sys.stdout.write(f"Operation {op_id}: {state} ({res.get('progress', 0)}%) - {res.get('current_step', '')}\n")
            if state in ("succeeded", "failed"):
                sys.stdout.write(json.dumps(res, indent=2) + "\n")
                if state == "failed":
                    sys.exit(1)
                sys.exit(0)
            time.sleep(2)
        sys.stderr.write(f"Timed out waiting for operation {op_id}\n")
        sys.exit(1)
    elif args.command == "start":
        res = api_call(args.api_url, f"/instances/{args.instance_id}/actions", method="POST", data={"action": "start"}, token=token)
        sys.stdout.write(json.dumps(res, indent=2) + "\n")
    elif args.command == "stop":
        action = "force_stop" if args.force else "stop"
        res = api_call(args.api_url, f"/instances/{args.instance_id}/actions", method="POST", data={"action": action, "force": args.force}, token=token)
        sys.stdout.write(json.dumps(res, indent=2) + "\n")
    elif args.command == "backup":
        res = api_call(args.api_url, f"/instances/{args.instance_id}/backup", method="POST", token=token)
        sys.stdout.write(json.dumps(res, indent=2) + "\n")
    elif args.command == "quote":
        payload = {
            "node_id": args.node_id,
            "vcpu": args.vcpu,
            "memory_gib": args.memory_gib,
            "disk_gib": args.disk_gib
        }
        res = api_call(args.api_url, "/capacity/quote", method="POST", data=payload, token=token)
        sys.stdout.write(json.dumps(res, indent=2) + "\n")

if __name__ == "__main__":
    main()
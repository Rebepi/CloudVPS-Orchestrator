import argparse
import os
import sys
from pathlib import Path

def _load_dotenv():
    env_path = Path(__file__).parent.parent / ".env"
    if env_path.exists():
        with open(env_path) as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    key, _, value = line.partition("=")
                    os.environ.setdefault(key.strip(), value.strip())

_load_dotenv()

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

try:
    from backend.api.models.base import SessionLocal
    from backend.api.models.entities import User, UserQuota
    from backend.api.security.auth import hash_password
except ImportError:
    from api.models.base import SessionLocal
    from api.models.entities import User, UserQuota
    from api.security.auth import hash_password

def main():
    parser = argparse.ArgumentParser()
    default_email = os.environ.get("ADMIN_EMAIL")
    default_password = os.environ.get("ADMIN_PASSWORD")

    parser.add_argument("--email", default=default_email)
    parser.add_argument("--password", default=default_password)
    args = parser.parse_args()

    if not args.email:
        sys.stderr.write("Error: ADMIN_EMAIL no definido en .env ni pasado como argumento.\n")
        sys.exit(1)
    if not args.password:
        sys.stderr.write("Error: ADMIN_PASSWORD no definido en .env ni pasado como argumento.\n")
        sys.exit(1)

    db = SessionLocal()
    try:
        existing = db.query(User).filter(User.email == args.email.lower().strip()).first()
        if existing:
            existing.hashed_password = hash_password(args.password)
            existing.is_active = True
            existing.failed_login_attempts = 0
            existing.locked_until = None
            db.commit()
            sys.stdout.write(f"Password updated for {args.email}\n")
            return

        admin_user = User(
            email=args.email.lower().strip(),
            hashed_password=hash_password(args.password),
            role="admin",
            is_active=True
        )
        db.add(admin_user)
        db.flush()

        quota = UserQuota(
            user_id=admin_user.id,
            max_instances=20,
            max_vcpu=32,
            max_memory_bytes=48 * 1024 * 1024 * 1024,
            max_disk_bytes=500 * 1024 * 1024 * 1024
        )
        db.add(quota)
        db.commit()

        sys.stdout.write(f"Admin user created: {args.email}\n")
    finally:
        db.close()

if __name__ == "__main__":
    main()
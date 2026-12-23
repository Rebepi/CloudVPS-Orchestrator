import sys
import os

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

from sqlalchemy import inspect, text
from backend.api.models.base import engine, Base
from backend.api.models import entities

NULL_DEFAULTS = [
    ("images", "status", "'available'"),
    ("images", "architecture", "'x86_64'"),
    ("images", "is_active", "true"),
    ("instances", "status", "'provisioning'"),
    ("instances", "desired_status", "'running'"),
    ("volumes", "status", "'available'"),
    ("backups", "status", "'completed'"),
    ("users", "mfa_enabled", "false"),
    ("users", "is_active", "true"),
    ("users", "failed_login_attempts", "0"),
]

def sync():
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        inspector = inspect(conn)
        existing_tables = set(inspector.get_table_names())

        if "sessions" in existing_tables:
            session_cols = {col["name"] for col in inspector.get_columns("sessions")}
            if "token_hash" not in session_cols:
                conn.execute(text("DROP TABLE IF EXISTS sessions CASCADE"))
                existing_tables.remove("sessions")

        for table_name, table in Base.metadata.tables.items():
            if table_name not in existing_tables:
                table.create(bind=conn)
                print(f"Created table {table_name}")
            else:
                existing_columns = {col["name"]: col for col in inspector.get_columns(table_name)}
                for col in table.columns:
                    if col.name not in existing_columns:
                        col_type = col.type.compile(engine.dialect)
                        stmt = f'ALTER TABLE "{table_name}" ADD COLUMN "{col.name}" {col_type}'
                        conn.execute(text(stmt))
                        print(f"Added column {col.name} to {table_name}")

        for table_name, col_name, default_val in NULL_DEFAULTS:
            if table_name in existing_tables:
                result = conn.execute(
                    text(f'UPDATE "{table_name}" SET "{col_name}" = {default_val} WHERE "{col_name}" IS NULL')
                )
                if result.rowcount > 0:
                    print(f"Fixed {result.rowcount} NULL values in {table_name}.{col_name} -> {default_val}")

if __name__ == "__main__":
    sync()
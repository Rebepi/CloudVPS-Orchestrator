import os
import secrets
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parent.parent
_DEFAULT_SQLITE_URL = f"sqlite:///{(_BACKEND_DIR / 'vps_platform.db').as_posix()}"


class Settings(BaseSettings):
    environment: str = "development"
    database_url: str = _DEFAULT_SQLITE_URL
    secret_key: str = ""
    algorithm: str = "HS256"
    session_expire_hours: int = 24
    agent_url: str = "http://127.0.0.1:8001"
    agent_token: str = ""
    cookie_name: str = "vps_session"
    cookie_secure: bool = False
    cookie_samesite: str = "lax"
    public_domain: str = "localhost"
    public_url: str = "http://localhost:28000"
    cors_origins: str = ""
    wsl_mode: str = "auto"
    wsl_processors: int | None = None
    wsl_memory_gb: int | None = None
    wsl_swap_gb: int | None = None
    wsl_nested_virtualization: bool = True
    cloudflare_tunnel_token: str = ""
    wireguard_enabled: bool = False
    wireguard_endpoint: str = ""
    wireguard_public_key: str = ""
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""
    smtp_from_name: str = "Servirtua"
    smtp_use_tls: bool = True

    model_config = SettingsConfigDict(
        env_file=os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    def __init__(self, **values):
        super().__init__(**values)
        if not self.secret_key:
            if self.environment == "production":
                raise RuntimeError("Insecure setup: SECRET_KEY must be explicitly set in production")
            self.secret_key = secrets.token_urlsafe(32)
        if not self.agent_token:
            if self.environment == "production":
                raise RuntimeError("Insecure setup: AGENT_TOKEN must be explicitly set in production")
            self.agent_token = secrets.token_urlsafe(32)

    @property
    def allowed_hosts(self) -> set[str]:
        hosts = {
            "localhost",
            "127.0.0.1",
            "localhost:5173",
            "127.0.0.1:5173",
            "localhost:28000",
            "127.0.0.1:28000",
            "localhost:3000",
            "localhost:8000",
        }
        if self.public_domain:
            hosts.add(self.public_domain.strip())
        if self.cors_origins:
            for item in self.cors_origins.split(","):
                cleaned = item.strip().replace("https://", "").replace("http://", "").split("/")[0]
                if cleaned:
                    hosts.add(cleaned)
        return hosts


settings = Settings()
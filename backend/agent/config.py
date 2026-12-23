import os
import secrets
from pydantic_settings import BaseSettings, SettingsConfigDict
from .inventory.profile import resolve_default_data_dir

_DEFAULT_ROOT = resolve_default_data_dir()


class AgentSettings(BaseSettings):
    environment: str = "development"
    agent_token: str = ""
    host: str = "127.0.0.1"
    port: int = 8001
    images_dir: str = str(_DEFAULT_ROOT / "images")
    instances_dir: str = str(_DEFAULT_ROOT / "instances")
    pools_dir: str = str(_DEFAULT_ROOT / "pools")
    backups_dir: str = str(_DEFAULT_ROOT / "backups")
    kvm_device: str = "/dev/kvm"
    min_ssh_port: int = 2200
    max_ssh_port: int = 2999
    protected_instance_ids: str = ""
    simulation_mode: str = "auto"

    model_config = SettingsConfigDict(
        env_file=os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    def __init__(self, **values):
        super().__init__(**values)
        if not self.agent_token:
            if self.environment == "production":
                raise RuntimeError("Insecure setup: AGENT_TOKEN must be explicitly configured for the agent")
            self.agent_token = secrets.token_urlsafe(32)


settings = AgentSettings()
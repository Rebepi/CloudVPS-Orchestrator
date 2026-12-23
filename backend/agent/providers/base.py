from abc import ABC, abstractmethod
from typing import Any

class HypervisorProvider(ABC):
    @abstractmethod
    def capabilities(self) -> dict[str, Any]:
        pass

    @abstractmethod
    def inventory(self) -> dict[str, Any]:
        pass

    @abstractmethod
    def create(self, instance_spec: dict[str, Any]) -> dict[str, Any]:
        pass

    @abstractmethod
    def inspect(self, instance_id: str) -> dict[str, Any]:
        pass

    @abstractmethod
    def start(self, instance_id: str) -> dict[str, Any]:
        pass

    @abstractmethod
    def stop(self, instance_id: str, force: bool = False) -> dict[str, Any]:
        pass

    @abstractmethod
    def resize(self, instance_id: str, new_vcpu: int, new_memory_bytes: int, new_disk_bytes: int) -> dict[str, Any]:
        pass

    @abstractmethod
    def delete(self, instance_id: str) -> dict[str, Any]:
        pass

    @abstractmethod
    def metrics(self, instance_id: str) -> dict[str, Any]:
        pass
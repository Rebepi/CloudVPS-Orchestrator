# Arquitectura del Sistema de VPS

## 1. Visión General y Flujo de Tráfico

```text
Navegador Web → [Cloudflare Tunnel / HTTPS / LAN] → Servidor Web / Proxy (Vite / Nginx)
                                                      ├── Rutas UI estáticas (React / Tailwind / Lucide)
                                                      └── Proxy /api/v1 → FastAPI Core API (Puerto 8000)
                                                                              ├── PostgreSQL (Base de datos transaccional)
                                                                              └── Worker Persistente (Cola de operaciones)
                                                                                      ↓ (X-Agent-Token)
                                                                              Host Agent (Puerto 8001 / Loopback)
                                                                                      ↓ (QMP / CLI)
                                                                              Hipervisor KVM / QEMU
                                                                                      ↓
                                                                          Instancias VPS de Clientes
```

## 2. Límites de Confianza y Separación de Privilegios

- **API Core (FastAPI)**: Ejecuta con privilegios de usuario estándar de servicio (`vps`). No posee permisos de root ni interactúa directamente con `/dev/kvm`.
- **Worker de Operaciones**: Procesa tareas en segundo plano consumiendo la cola en PostgreSQL con arriendo exclusivo y heartbeat. No ejecuta comandos de shell en el host anfitrión de manera arbitraria.
- **Host Agent**: Escucha únicamente en interfaz loopback (`127.0.0.1:8001`) y requiere cabecera de autenticación `X-Agent-Token`. Implementa validación estricta de rutas con `validate_safe_path` para restringir la creación de discos exclusivamente a los pools autorizados.
- **Instancias VPS (Invitados)**: Se ejecutan como procesos independientes de QEMU acelerados por `/dev/kvm`. Cada máquina virtual posee su propio kernel Linux, disco qcow2 enlazado y red aislada.
- **Acceso Administrativo**: Las credenciales no están fijadas en código ni archivos de configuración base. La inicialización del administrador primario se ejecuta mediante CLI criptográfico explícito.

## 3. Modelo de Capacidad Determinista

- La memoria RAM y vCPU se calculan de forma estricta:
  `RAM Asignable = Total Nodo - Reserva Host - Margen Seguridad - Overhead por VM - Suma de Reservas Activas`
- Las reservas se efectúan de forma atómica mediante bloqueo pesimista a nivel de fila (`SELECT ... FOR UPDATE`) en PostgreSQL.
- Se previene cualquier condición de carrera y sobreventa involuntaria. En caso de error en cualquier paso del aprovisionamiento, se ejecuta una compensación de transacciones que libera la reserva y borra los artefactos creados.

## 4. Matriz de Control de Acceso (RBAC)

| Recurso | Admin | Operador | Cliente |
| :--- | :---: | :---: | :---: |
| Métricas globales y nodos | Lectura/Escritura | Lectura | Denegado |
| Ajuste de cuotas de usuario | Lectura/Escritura | Denegado | Denegado |
| Auditoría de eventos | Lectura | Lectura | Propia |
| Creación de invitaciones | Lectura/Escritura | Denegado | Denegado |
| Instancias VPS | Total | Control de energía | Solo propias |
| Llaves SSH | Total | Denegado | Solo propias |
| Instantáneas y Backups | Total | Lectura | Solo propias |

## 5. Ciclo de Vida y Recuperabilidad del Agente

- El agente mantiene un registro atómico de estado en disco (`ports.json`, `instances_dir`).
- El apagado de instancias se efectúa primeramente mediante señal ACPI controlada a través de QMP; se cuenta con tiempo de espera configurable antes de ofrecer forzado manual.
- Las instancias marcadas como protegidas (`is_protected=True`) rechazan cualquier petición de borrado tanto en la API como a nivel del agente físico.
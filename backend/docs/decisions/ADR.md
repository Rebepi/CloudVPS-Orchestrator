# Registro de Decisiones de Arquitectura (ADR)

## ADR-001: Hipervisor KVM / QEMU con Aceleración por Hardware

- **Contexto:** La plataforma requiere virtualización real con kernel propio independiente para cada máquina virtual invitada.
- **Decisión:** Utilizar KVM mediante `/dev/kvm` y QEMU en el anfitrión Linux.
- **Consecuencias:** Máximo rendimiento nativo de CPU AMD Ryzen, compatibilidad total con imágenes oficiales cloud y soporte estándar para cloud-init y ACPI.

## ADR-002: Modelo de Admisión y Asignación Sin Sobreveta Inicial

- **Contexto:** Se requiere garantizar que los recursos prometidos estén efectivamente disponibles.
- **Decisión:** Calcular RAM y vCPU restando reservas del anfitrión, márgenes de seguridad y overheads antes de admitir cualquier solicitud. Emplear transacciones de PostgreSQL con bloqueo de fila (`SELECT ... FOR UPDATE`).
- **Consecuencias:** Prevención total de contención y garantías de arranque para instancias apagadas.

## ADR-003: Inicialización Basada en Cloud-Init y Llaves SSH

- **Contexto:** Se requiere entrega desatendida y segura sin contraseñas predeterminadas expuestas.
- **Decisión:** Inyectar configuración por instancia vía archivo seed ISO de cloud-init (`meta-data` y `user-data`) con la llave pública del usuario y login por contraseña desactivado.
- **Consecuencias:** Autenticación SSH segura de grado de producción desde el primer arranque.

## ADR-004: Sesiones Opacas con Almacenamiento Hash SHA-256

- **Contexto:** Las sesiones en texto plano o JWT estáticos con claves fijas representan un vector crítico de compromiso si la base de datos o el tráfico se ven expuestos.
- **Decisión:** Reemplazar JWT por sesiones opacas de 256 bits generadas criptográficamente (`secrets.token_hex(32)`). La base de datos almacena exclusivamente el hash SHA-256 del token, transmitido al cliente mediante cabecera Authorization o cookie HttpOnly/Secure.
- **Consecuencias:** Imposibilidad de falsificar tokens; revocación instantánea; inmunidad ante filtraciones de lectura de la base de datos de sesiones.

## ADR-005: Autenticación de Dos Factores (MFA) TOTP Nativa y Protección por Bloqueo Progresivo

- **Contexto:** Ataques de fuerza bruta y reutilización de credenciales comprometen paneles administrativos y de usuarios.
- **Decisión:** Implementar TOTP RFC 6238 nativo con generación de QR en frontend, confirmación previa de token, códigos de respaldo hasheados y bloqueo temporal automático de cuentas tras 5 intentos fallidos consecutivos durante 15 minutos.
- **Consecuencias:** Seguridad de acceso robusta compatible con cualquier autenticador estándar sin costo de mensajería SMS ni dependencias externas.

## ADR-006: Pipeline Transaccional con Compensación y Heartbeat en Worker

- **Contexto:** Fallos imprevistos en nodos o caídas del proceso worker pueden dejar máquinas virtuales huérfanas, almacenamiento ocupado o capacidad bloqueada falsamente.
- **Decisión:** Emplear una máquina de estados para operaciones con compensaciones durables escalonadas (`created_disk`, `created_seed`, `created_vm`). El worker mantiene un heartbeat activo con expiración de 2 minutos y un escáner de reconciliación periódica.
- **Consecuencias:** Capacidad de recuperación automática ante caídas sin duplicación de instancias ni pérdidas de recursos.

## ADR-007: Validación Estricta de Rutas y Aislamiento de Almacenamiento

- **Contexto:** Parámetros arbitrarios de rutas podrían permitir ataques de cruce de directorios (Path Traversal) para leer o sobreescribir archivos críticos del anfitrión.
- **Decisión:** Implementar `validate_safe_path` resolviendo `os.path.realpath` contra una lista explícita de directorios autorizados (`instances_dir`, `pools_dir`, `images_dir`).
- **Consecuencias:** Bloqueo preventivo de cualquier intento de escape de directorio o manipulación de enlaces simbólicos maliciosos con `PermissionError`.
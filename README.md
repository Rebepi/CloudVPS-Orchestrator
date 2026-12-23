# CloudVPS-Orchestrator — Plataforma Self-Hosted de Orquestación VPS

Plataforma privada y multiplataforma de aprovisionamiento y orquestación de servidores virtuales (VPS) basada en **KVM/QEMU** con adaptación automática a los recursos de cualquier PC, terminal SSH WebSocket, autenticación Zero-Trust Ed25519 + MFA TOTP y reconciliación asíncrona.

![Arquitectura de CloudVPS-Orchestrator](docs/architecture.jpg)

![Flujo de Aprovisionamiento y Rollback](docs/provisioning-flow.jpg)

---

## 1. ¿Cómo Funciona Todo el Sistema?

El sistema es una plataforma privada de aprovisionamiento de VPS basada en KVM/QEMU, orquestada por microservicios en capas:

```text
[ Navegador Web ]
       │
       ▼ (HTTPS / Cloudflare Tunnel / http://localhost:28000)
[ Frontend (React 18 + Vite) ]
       │
       ▼ (API REST / WebSocket Terminal en :8000)
[ Backend Core (FastAPI) ] ◄──► [ PostgreSQL ] (Sesiones, Cuotas, Cola de Operaciones)
       │
       ▼ (Encola 'Operation' en base de datos)
[ Background Worker ] ──(Heartbeat y Leases)──► Reconciliación y Rollback
       │
       ▼ (Llamadas HTTP con X-Agent-Token a 127.0.0.1:8001)
[ Host Agent (FastAPI / QMP) ]
       │
       ├─► qemu-img (Crea discos QCOW2 del tamaño pedido)
       ├─► genisoimage / cloud-localds (Crea seed.iso con cloud-init)
       └─► qemu-system-x86_64 (-enable-kvm, NAT port-forwarding a puerto SSH)
              │
              ▼
       [ Máquinas Virtuales VPS Aisladas ]
```

### Flujo de Creación de una Máquina Virtual:
1. **Petición del Usuario**: El usuario elige recursos (vCPU, RAM, Disco) y selecciona o genera una llave SSH.
2. **Validación y Reserva Atómica**: El API valida cuotas y ejecuta un bloqueo pesimista (`SELECT ... FOR UPDATE`) en PostgreSQL para reservar RAM y vCPU reales sin sobreventa.
3. **Cola de Trabajo Asíncrono**: Se registra una `Operation` en estado `queued`.
4. **Ejecución en Worker**: El Worker toma la tarea mediante arriendo exclusivo (`worker_lease`), envía la orden al **Host Agent** y emite *heartbeats*.
5. **Aprovisionamiento Físico**:
   - Se crea el disco virtual `.qcow2` derivado de la imagen base.
   - Se genera una ISO de **cloud-init** (`seed.iso`) con el usuario y la clave pública SSH.
   - Se asigna un puerto de entrada local para SSH (ej. 2222, 2223) mapeado al puerto 22 interno de la VM.
   - Se lanza el proceso `qemu-system-x86_64` acelerado por KVM por hardware.
6. **Compensación / Rollback**: Si cualquier paso falla, el sistema destruye el proceso huérfano, borra el disco y libera las reservas de recursos automáticamente.

---

## 2. ¿Cómo se Crea el Archivo `.pem` (Llave SSH)?

El archivo `.pem` corresponde a la **clave privada SSH** del cliente para conectarse a la máquina virtual:

1. **Generación Criptográfica en el Navegador (Zero-Trust)**:
   - Se genera en el cliente web mediante la API nativa de JavaScript `window.crypto.subtle.generateKey` con curva de alta seguridad **Ed25519** (`sshUtils.ts`).
   - La clave privada **nunca se almacena en texto plano en el servidor**.
2. **Formato y Descarga**:
   - El frontend codifica la llave privada en formato nativo OpenSSH RFC con la cabecera:
     ```text
     -----BEGIN OPENSSH PRIVATE KEY-----
     ...
     -----END OPENSSH PRIVATE KEY-----
     ```
   - El navegador dispara la descarga inmediata del archivo con extensión `.pem` (ej. `mi-servidor-private.pem`).
   - Opcionalmente, el usuario puede pedir que el sistema le envíe un respaldo adjunto por correo electrónico cifrado (`email_service.py`).
3. **Inyección en la Máquina Virtual**:
   - Únicamente la **clave pública** (`ssh-ed25519 AAAAC3...`) viaja al backend.
   - El Host Agent la inyecta en el archivo `seed.iso` (`user-data` de cloud-init) bajo `ssh_authorized_keys` del usuario `vpsuser`.
   - Se desactiva el acceso por contraseña (`ssh_pwauth: false`) para máxima seguridad.
4. **Uso para Conectarse**:
   - **Desde Terminal Local**:
     ```bash
     ssh -i "ruta/a/tu-llave-private.pem" -p <puerto_asignado> vpsuser@127.0.0.1
     ```
   - **Desde la Consola Web (WebTerminal)**:
     El usuario puede arrastrar o cargar el archivo `.pem` en la página para que el cliente WebSocket autentique directamente contra la sesión SSH.

---

## 3. ¿Cómo se Particiona y Gestiona el Disco?

El almacenamiento no requiere particionado manual gracias a la combinación de **QCOW2 Thin Provisioning** y **Cloud-Init Growpart**:

1. **Creación del Disco Virtual (Capa Copy-On-Write)**:
   - El Host Agent utiliza la herramienta `qemu-img`:
     ```bash
     qemu-img create -f qcow2 -F qcow2 -b /var/lib/vps/images/debian-12-genericcloud-amd64.qcow2 disk.qcow2 <tamaño_bytes>
     ```
   - **Thin Provisioning**: Aunque el usuario pida 50 GB de disco, el archivo `disk.qcow2` solo ocupa unos pocos megabytes al inicio (solo guarda los bloques modificados respecto a la imagen base).
2. **Particionamiento y Auto-Expansión Dinámica**:
   - En la configuración de cloud-init inyectada en cada VM se configuran las directivas:
     ```yaml
     growpart:
       mode: auto
       devices: ["/"]
     resize_rootfs: true
     ```
   - **En el primer arranque**:
     1. El servicio `growpart` del kernel de la VM detecta que el disco virtual asignado por QEMU es mayor que el tamaño original de la plantilla base.
     2. Modifica la tabla de particiones (GPT o MBR) y expande la partición raíz `/dev/vda1` hasta abarcar el 100% del espacio asignado.
     3. La utilidad `resize_rootfs` ejecuta `resize2fs` (en sistemas ext4) o `xfs_growfs` sobre la partición en caliente, entregando todo el espacio utilizable de inmediato sin necesidad de formatear.
3. **Redimensionamiento Posterior**:
   - Cuando se escala el disco desde el panel, el Host Agent ejecuta `qemu-img resize disk.qcow2 +10G` y notifica al SO invitado para expandir la partición.

---

## 4. ¿Qué Sistemas Operativos se Usan?

| Nivel | Sistema Operativo / Entorno | Propósito |
| :--- | :--- | :--- |
| **Host Físico** | **Windows 11 / Windows Server** | Entorno anfitrión donde corre el túnel Cloudflare y la interfaz web local. |
| **Capa de Virtualización (WSL2)** | **Linux (Ubuntu / Debian en WSL2)** | Proporciona acceso al módulo del kernel `/dev/kvm` (con `nestedVirtualization=true` en `.wslconfig`), gestiona QEMU, PostgreSQL y procesos Python. |
| **Máquina Virtual Invitada (VPS)** | **Debian 12 Bookworm Generic Cloud** (`x86_64`) | Imagen oficial optimizada para servidores cloud (`debian-12-genericcloud-amd64.qcow2`), con soporte cloud-init, kernel Linux moderno y sin interfaz gráfica innecesaria. Permite además cualquier distribución Linux cloud (Ubuntu 22.04/24.04, AlmaLinux, etc.) registrada en la tabla `images`. |

---

## 5. Librerías y Dependencias: ¿Para qué sirve cada una?

### Backend (Python - `requirements.txt`)

| Dependencia | Versión | Propósito Conciso |
| :--- | :--- | :--- |
| `fastapi` | `0.115.5` | Framework web asíncrono para construir los endpoints de la API REST y del Agente. |
| `uvicorn[standard]` | `0.32.0` | Servidor ASGI de alto rendimiento para ejecutar FastAPI. |
| `sqlalchemy` | `2.0.36` | ORM para modelar datos, consultas y transacciones atómicas con PostgreSQL. |
| `psycopg2-binary` | `2.9.10` | Driver de conexión nativa entre Python y la base de datos PostgreSQL. |
| `alembic` | `1.14.0` | Gestor de migraciones y versiones para el esquema de la base de datos. |
| `pydantic` | `2.10.3` | Validación y serialización estricta de esquemas y tipos de datos en la API. |
| `pydantic-settings` | `2.6.1` | Carga tipada y validación de variables de entorno desde el archivo `.env`. |
| `python-jose[cryptography]` | `3.3.0` | Manipulación de firmas criptográficas y tokens seguros. |
| `argon2-cffi` | `23.1.0` | Hashing seguro de contraseñas de usuarios resistente a ataques de fuerza bruta por GPU. |
| `httpx` | `0.27.2` | Cliente HTTP síncrono y asíncrono para la comunicación interna API ◄► Agente. |
| `psutil` | `6.1.0` | Monitoreo de recursos del host (CPU, memoria, disco) y verificación de PIDs de QEMU. |
| `python-multipart` | `0.0.12` | Soporte para procesar subidas de archivos (como certificados o llaves `.pem`). |
| `pyotp` | `2.9.0` | Generación y verificación de códigos 2FA TOTP (Google Authenticator, Aegis). |
| `paramiko` | `3.5.0` | Cliente SSH nativo en Python para el puente WebSocket de la consola web. |
| `PyYAML` | `6.0.2` | Serialización segura de archivos `user-data` y `meta-data` de cloud-init. |

### Frontend (Node.js / React - `package.json`)

| Dependencia | Tipo | Propósito Conciso |
| :--- | :--- | :--- |
| `react` & `react-dom` | Producción | Biblioteca principal para construir la interfaz de usuario en componentes. |
| `@tanstack/react-query` | Producción | Gestión del estado del servidor, caché inteligente de peticiones API y refresco automático. |
| `@xterm/xterm` | Producción | Emulador de terminal completo que corre dentro del navegador web. |
| `@xterm/addon-fit` | Producción | Complemento para auto-ajustar el tamaño del terminal web a la pantalla del usuario. |
| `lucide-react` | Producción | Colección de iconos vectoriales modernos y estilizados. |
| `react-hook-form` | Producción | Manejo reactivo y eficiente de formularios sin re-renders innecesarios. |
| `@hookform/resolvers` | Producción | Integra `zod` con `react-hook-form` para validación de formularios. |
| `zod` | Producción | Validación de esquemas de datos TypeScript en tiempo de ejecución. |
| `tailwindcss` | Desarrollo | Framework CSS utilitario para diseño moderno y tema oscuro. |
| `postcss` & `autoprefixer` | Desarrollo | Procesadores de CSS para compatibilidad entre navegadores. |
| `tailwind-merge` & `clsx` | Producción | Concatenación de clases CSS condicionales sin conflictos de especificidad. |
| `typescript` | Desarrollo | Tipado estático para código robusto y detección de errores antes de compilar. |
| `vite` | Desarrollo | Entorno de desarrollo ultrarrápido y empaquetador para producción. |

### Herramientas del Sistema Operativo Anfitrión (Host / Linux)

| Binario / Herramienta | Función en el Sistema |
| :--- | :--- |
| `qemu-system-x86_64` | Emulador e hipervisor que ejecuta el proceso virtual aislado con aceleración KVM. |
| `qemu-img` | Manipula archivos de disco virtual (`create`, `resize`, `snapshot`, `convert`). |
| `genisoimage` / `cloud-localds` | Genera la imagen `seed.iso` que cloud-init lee al encender la VM. |
| `cloudflared` | Cliente del túnel Cloudflare que publica el panel de control a internet de forma segura. |
| `postgresql` | Motor de base de datos relacional para guardar estado, auditoría y transacciones. |

---

## 6. Adaptación Automática a Cualquier PC y Arranque

El sistema detecta automáticamente CPU física/lógica, RAM real (respetando cgroups/WSL2) y todos los discos montados del equipo para calcular presupuestos seguros sin valores fijos:

- **Detección y sincronización de hardware (`auto` o `manual`)**:
  ```bash
  python backend/scripts/configure_host.py --sync-db
  python backend/scripts/configure_host.py --install-user-wslconfig
  python backend/scripts/configure_host.py --wsl-mode manual --processors 8 --memory-gb 16 --swap-gb 4 --install-user-wslconfig
  ```
- **Base de datos y modo hipervisor portable**:
  - Usa **PostgreSQL** cuando se define `DATABASE_URL` en `backend/.env`, o **SQLite local** de forma automática en instalaciones rápidas.
  - En Linux/WSL2 con `/dev/kvm` y QEMU activos usa `KVMProvider`; en equipos sin KVM (Windows nativo/macOS) activa automáticamente `SimulatedHypervisorProvider` (`AGENT_SIMULATION_MODE=auto`) para operar y probar todo el ciclo de vida sin bloqueos.
- **Arranque completo (Windows)**:
  Ejecutar `iniciar.bat` en la raíz del proyecto, que sincroniza el hardware del equipo y levanta:
  1. El Backend (`http://127.0.0.1:8000`) + Host Agent (`http://127.0.0.1:8001`) + Worker.
  2. El Frontend (`http://localhost:28000`).
  3. Opcionalmente el túnel Cloudflare si se configura la variable de entorno `CLOUDFLARE_TUNNEL_TOKEN`.
- **Inicialización de Administrador**:
  ```bash
  python -m backend.scripts.init_admin --email admin@vps.local --password TuPasswordSeguro
  ```
- **Pruebas y verificación**:
  ```bash
  pytest backend/tests -v
  cd frontend && npx tsc --noEmit && npm run build
  ```
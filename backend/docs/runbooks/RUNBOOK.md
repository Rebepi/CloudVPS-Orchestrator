# Guía de Operación y Demostración (Runbook)

## 1. Puesta en Marcha de Servicios

### Requisitos Previos

- Linux o WSL2 con soporte de virtualización KVM (`/dev/kvm`).
- Paquetes del sistema: `qemu-system-x86`, `qemu-utils`, `cloud-image-utils`, `genisoimage`, `postgresql`.
- Python 3.11+ con entorno virtual activado.
- Node.js 18+ para la interfaz web.

### Modo Desarrollo / Producción Local

1. Iniciar el servicio PostgreSQL:
   `sudo service postgresql start`

2. Preparar el entorno virtual e instalar dependencias:
   ```bash
   python3 -m venv venv
   source venv/bin/activate
   pip install -r backend/requirements.txt
   ```

3. Configurar variables de entorno y migrar la base de datos:
   ```bash
   cp backend/.env.example backend/.env
   # Editar backend/.env con las credenciales correspondientes
   alembic upgrade head
   ```

4. Inicializar el usuario administrador (sin credenciales hardcodeadas):
   ```bash
   python -m backend.scripts.init_admin --email admin@vps.local
   # Se generará una contraseña aleatoria segura si no se especifica con --password
   ```

5. Iniciar los servicios del backend:
   ```bash
   # Terminal 1 - Agente del Hipervisor:
   uvicorn backend.agent.main:app --host 127.0.0.1 --port 8001

   # Terminal 2 - API Core:
   uvicorn backend.api.main:app --host 0.0.0.0 --port 8000

   # Terminal 3 - Worker de Operaciones:
   python -m backend.worker.main
   ```

6. Iniciar la Interfaz Web:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

Acceder desde el navegador a `http://localhost:5173`.

## 2. Gestión de Credenciales y Seguridad

- No se utilizan credenciales predeterminadas.
- El primer administrador se inicializa localmente mediante `python -m backend.scripts.init_admin`.
- Las sesiones utilizan tokens opacos aleatorios de 256 bits almacenados como hash SHA-256 en base de datos.
- Tras 5 intentos consecutivos fallidos de inicio de sesión, la cuenta se bloquea automáticamente por 15 minutos.
- Soporte nativo para Autenticación de Dos Factores (MFA) TOTP (Google Authenticator, Aegis, 1Password).

## 3. Pasos del Guion de Demostración

1. Iniciar sesión con el usuario administrador creado.
2. Comprobar la lectura de capacidad en la pantalla del panel (RAM, CPU, Disco del nodo).
3. Configurar o inspeccionar las reservas del sistema anfitrión para garantizar aislamiento.
4. Crear una invitación para un cliente en "Usuarios y Cuotas".
5. Abrir una ventana de incógnito o cerrar sesión y registrar al cliente con el enlace de invitación y su llave pública SSH.
6. Iniciar sesión como cliente y solicitar un VPS (ej. 2 vCPU, 4 GiB RAM, 20 GiB disco).
7. Observar la línea de tiempo de aprovisionamiento persistente hasta completarse al 100%.
8. Conectar por SSH mediante el comando generado con el puerto indicado:
   `ssh -p <puerto> vpsuser@127.0.0.1`
9. Ejecutar `nproc`, `free -h`, `lsblk` y `hostname` dentro de la máquina virtual invitada.
10. Probar el apagado ACPI limpio y el encendido desde el panel.
11. Probar la protección contra borrado en instancias protegidas.
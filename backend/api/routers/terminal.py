import asyncio
import io
import json
import os
import paramiko
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query, Depends, HTTPException, status
from sqlalchemy.orm import Session
from ..config import settings
from ..models.base import get_db, SessionLocal
from ..models.entities import Instance, User, Session as UserSession, ApiToken, utcnow
from ..security.auth import hash_token
from ...agent.inventory.profile import resolve_default_data_dir

router = APIRouter(prefix="/instances", tags=["terminal"])

PLATFORM_KEY_PATH = str(resolve_default_data_dir() / "platform_id_ed25519")

def parse_private_key(key_text: str):
    if not key_text or not key_text.strip():
        return None
    for key_cls in (paramiko.Ed25519Key, paramiko.RSAKey, paramiko.ECDSAKey):
        try:
            buf = io.StringIO(key_text.strip())
            return key_cls.from_private_key(buf)
        except Exception:
            pass
    return None

def authenticate_websocket_user(websocket: WebSocket, token: str | None, db: Session) -> User | None:
    raw_token = token
    if not raw_token:
        auth_header = websocket.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            raw_token = auth_header.split(" ", 1)[1].strip()
    if not raw_token:
        raw_token = websocket.cookies.get(settings.cookie_name)

    if not raw_token:
        return None

    t_hash = hash_token(raw_token)
    if raw_token.startswith("vps_"):
        api_token = db.query(ApiToken).filter(
            ApiToken.token_hash == t_hash,
            ApiToken.revoked == False
        ).first()
        if api_token and (not api_token.expires_at or api_token.expires_at >= utcnow()):
            return db.query(User).filter(User.id == api_token.user_id, User.is_active == True).first()
        return None

    session_record = db.query(UserSession).filter(
        UserSession.token_hash == t_hash,
        UserSession.revoked == False,
        UserSession.expires_at > utcnow()
    ).first()
    if session_record:
        return db.query(User).filter(User.id == session_record.user_id, User.is_active == True).first()

    return None

@router.websocket("/{instance_id}/terminal/ws")
async def instance_terminal_ws(
    websocket: WebSocket,
    instance_id: int,
    token: str | None = Query(None),
    cols: int = Query(100),
    rows: int = Query(30)
):
    await websocket.accept()

    db: Session = SessionLocal()
    client: paramiko.SSHClient | None = None
    channel = None

    try:
        user = authenticate_websocket_user(websocket, token, db)
        if not user:
            await websocket.send_text(json.dumps({
                "type": "error",
                "message": "Sesión no autenticada o token inválido."
            }))
            await websocket.close(code=4001)
            return

        instance = db.query(Instance).filter(Instance.id == instance_id).first()
        if not instance:
            await websocket.send_text(json.dumps({
                "type": "error",
                "message": "Instancia no encontrada."
            }))
            await websocket.close(code=4004)
            return

        if user.role not in ("admin", "operator") and instance.owner_id != user.id:
            await websocket.send_text(json.dumps({
                "type": "error",
                "message": "Permiso denegado para esta instancia."
            }))
            await websocket.close(code=4003)
            return

        if not instance.ssh_port:
            await websocket.send_text(json.dumps({
                "type": "error",
                "message": "La instancia no tiene un puerto SSH configurado."
            }))
            await websocket.close(code=4000)
            return

        await websocket.send_text(json.dumps({
            "type": "status",
            "status": "connecting",
            "message": f"Conectando a {instance.name} ({instance.ssh_user} en puerto {instance.ssh_port})..."
        }))

        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())

        connected = False
        pkey = None

        if os.path.exists(PLATFORM_KEY_PATH):
            try:
                pkey = paramiko.Ed25519Key.from_private_key_file(PLATFORM_KEY_PATH)
                client.connect(
                    hostname="127.0.0.1",
                    port=instance.ssh_port,
                    username=instance.ssh_user or "vpsuser",
                    pkey=pkey,
                    timeout=6,
                    banner_timeout=6,
                    auth_timeout=6
                )
                connected = True
            except Exception:
                connected = False

        if not connected:
            await websocket.send_text(json.dumps({
                "type": "key_required",
                "message": "Se requiere la llave privada .pem para conectar a esta instancia."
            }))

            waiting_for_key = True
            while waiting_for_key:
                raw_msg = await websocket.receive_text()
                try:
                    payload = json.loads(raw_msg)
                except Exception:
                    payload = {"type": "raw_key", "key": raw_msg}

                msg_type = payload.get("type")
                if msg_type in ("key", "private_key", "raw_key"):
                    key_content = payload.get("key") or payload.get("pem") or ""
                    parsed_key = parse_private_key(key_content)
                    if not parsed_key:
                        await websocket.send_text(json.dumps({
                            "type": "error",
                            "message": "Formato de clave privada no válido. Sube un archivo .pem válido."
                        }))
                        continue

                    try:
                        client.connect(
                            hostname="127.0.0.1",
                            port=instance.ssh_port,
                            username=instance.ssh_user or "vpsuser",
                            pkey=parsed_key,
                            timeout=8,
                            banner_timeout=8,
                            auth_timeout=8
                        )
                        connected = True
                        waiting_for_key = False
                    except Exception as exc:
                        await websocket.send_text(json.dumps({
                            "type": "error",
                            "message": f"Error de autenticación con la llave proporcionada: {str(exc)}"
                        }))
                elif msg_type == "ping":
                    await websocket.send_text(json.dumps({"type": "pong"}))

        if not connected:
            await websocket.close(code=4002)
            return

        channel = client.invoke_shell(term="xterm-256color", width=cols, height=rows)
        channel.settimeout(0.1)

        await websocket.send_text(json.dumps({
            "type": "connected",
            "instance_name": instance.name,
            "ssh_user": instance.ssh_user or "vpsuser",
            "ssh_port": instance.ssh_port
        }))

        loop = asyncio.get_running_loop()

        async def ssh_to_ws():
            while True:
                try:
                    def read_data():
                        if channel and channel.recv_ready():
                            return channel.recv(4096)
                        return None
                    data = await loop.run_in_executor(None, read_data)
                    if data:
                        await websocket.send_bytes(data)
                    else:
                        if channel and channel.exit_status_ready():
                            break
                        await asyncio.sleep(0.015)
                except asyncio.CancelledError:
                    break
                except Exception:
                    break

        async def ws_to_ssh():
            while True:
                try:
                    msg = await websocket.receive()
                    msg_type = msg.get("type")
                    if msg_type == "websocket.disconnect":
                        break

                    bytes_data = msg.get("bytes")
                    if bytes_data:
                        channel.sendall(bytes_data)
                        continue

                    text_data = msg.get("text")
                    if text_data:
                        if text_data.startswith("{") and text_data.endswith("}"):
                            try:
                                cmd = json.loads(text_data)
                                cmd_t = cmd.get("type")
                                if cmd_t == "resize":
                                    c = int(cmd.get("cols", 80))
                                    r = int(cmd.get("rows", 24))
                                    channel.resize_pty(width=c, height=r)
                                    continue
                                elif cmd_t == "ping":
                                    await websocket.send_text(json.dumps({"type": "pong"}))
                                    continue
                            except Exception:
                                pass
                        channel.sendall(text_data.encode("utf-8"))
                except asyncio.CancelledError:
                    break
                except Exception:
                    break

        task1 = asyncio.create_task(ssh_to_ws())
        task2 = asyncio.create_task(ws_to_ssh())

        done, pending = await asyncio.wait(
            [task1, task2],
            return_when=asyncio.FIRST_COMPLETED
        )

        for p in pending:
            p.cancel()

    except WebSocketDisconnect:
        pass
    except Exception as e:
        try:
            await websocket.send_text(json.dumps({
                "type": "error",
                "message": f"Error en la sesión del terminal: {str(e)}"
            }))
        except Exception:
            pass
    finally:
        if channel:
            try:
                channel.close()
            except Exception:
                pass
        if client:
            try:
                client.close()
            except Exception:
                pass
        db.close()
        try:
            await websocket.close()
        except Exception:
            pass
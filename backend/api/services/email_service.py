import smtplib
import logging
import os
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.mime.image import MIMEImage
from email.mime.application import MIMEApplication
from datetime import datetime
from ..config import settings

logger = logging.getLogger("vps.email")

def send_invitation_email(recipient_email: str, role: str, invite_url: str, expires_at: datetime | None = None) -> dict:
    if not settings.smtp_user or not settings.smtp_password:
        logger.warning(f"SMTP not configured. Skipping email to {recipient_email}")
        return {"sent": False, "reason": "SMTP_NOT_CONFIGURED"}

    from_email = settings.smtp_from_email or settings.smtp_user
    from_name = settings.smtp_from_name
    sender = f"{from_name} <{from_email}>"

    role_labels = {
        "admin": "Administrador del Sistema",
        "operator": "Operador de Infraestructura",
        "customer": "Usuario de VPS"
    }
    role_descriptions = {
        "admin": "Acceso total a la plataforma, hipervisores, cuotas de cómputo, redes y gestión de accesos.",
        "operator": "Gestión avanzada de máquinas virtuales, snapshots, plantillas, consolas y monitorización.",
        "customer": "Aprovisionamiento y administración de instancias virtuales asignadas."
    }
    role_display = role_labels.get(role, role.capitalize())
    role_desc = role_descriptions.get(role, "Acceso a la plataforma de virtualización.")
    expires_str = expires_at.strftime("%d/%m/%Y a las %H:%M UTC") if expires_at else "7 días"

    subject = f"Invitación a {from_name} — Acceso con rol de {role_display}"

    text_content = f"""Hola,

Has sido invitado a unirte a {from_name} con el rol de {role_display}.

Detalles de la invitación:
- Correo autorizado: {recipient_email}
- Rol asignado: {role_display}
- Descripción: {role_desc}
- Caducidad: {expires_str}

Para aceptar la invitación y configurar tu contraseña de acceso:
{invite_url}

Este enlace es criptográficamente seguro, de un solo uso y expirará el {expires_str}.

Si no esperabas este correo, puedes descartarlo de forma segura.

— Equipo de Infraestructura de {from_name}
"""

    html_content = f"""<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="es">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark" />
  <meta name="supported-color-schemes" content="dark" />
  <title>Invitación a {from_name}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #050811; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f1f5f9; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #050811; padding: 40px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 580px; background-color: #0c1222; border: 1px solid #1e293b; border-radius: 20px; overflow: hidden; box-shadow: 0 25px 60px -15px rgba(0, 0, 0, 0.9);">
          <tr>
            <td style="height: 5px; background: linear-gradient(90deg, #6366f1 0%, #a855f7 50%, #06b6d4 100%);"></td>
          </tr>
          <tr>
            <td style="padding: 40px 40px 28px; text-align: center; border-bottom: 1px solid rgba(255, 255, 255, 0.07); background: linear-gradient(180deg, rgba(99, 102, 241, 0.12) 0%, rgba(12, 18, 34, 0) 100%);">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto 16px;">
                <tr>
                  <td align="center" style="width: 64px; height: 64px; border-radius: 18px; background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 2px; box-shadow: 0 10px 24px rgba(79, 70, 229, 0.45);">
                    <img src="cid:logo_icon" width="60" height="60" alt="{from_name}" style="display: block; border-radius: 16px; border: 0;" />
                  </td>
                </tr>
              </table>
              <h1 style="margin: 0 0 10px; font-size: 24px; font-weight: 800; color: #ffffff; letter-spacing: 0.08em; text-transform: uppercase;">
                {from_name}
              </h1>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto;">
                <tr>
                  <td style="background-color: #1e1b4b; border: 1px solid #4338ca; border-radius: 9999px; padding: 5px 14px; font-size: 11px; font-weight: 700; color: #c7d2fe; letter-spacing: 0.08em; text-transform: uppercase;">
                    Virtualización KVM &bull; Gestión Cloud
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 36px 28px;">
              <h2 style="margin: 0 0 10px; font-size: 20px; font-weight: 700; color: #ffffff; letter-spacing: -0.01em;">
                Invitación Oficial de Acceso
              </h2>
              <p style="margin: 0 0 22px; font-size: 14px; line-height: 1.6; color: #94a3b8;">
                Se ha emitido una invitación formal para acceder y administrar recursos en la infraestructura de computación de <strong style="color: #f1f5f9;">{from_name}</strong>.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #070c18; border: 1px solid #1e293b; border-radius: 14px; margin-bottom: 20px;">
                <tr>
                  <td width="56" valign="middle" style="padding: 14px 0 14px 18px;">
                    <img src="cid:mail_icon" width="38" height="38" alt="Cuenta" style="display: block; border: 0;" />
                  </td>
                  <td valign="middle" style="padding: 14px 18px 14px 12px;">
                    <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: #64748b; margin-bottom: 2px;">
                      Cuenta Autorizada
                    </div>
                    <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 14px; font-weight: 700; color: #ffffff !important; text-decoration: none !important;">
                      {recipient_email}
                    </div>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #0f182e; border: 1px solid rgba(99, 102, 241, 0.4); border-radius: 16px; margin-bottom: 28px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);">
                <tr>
                  <td width="56" valign="top" style="padding: 18px 0 18px 18px;">
                    <img src="cid:shield_icon" width="38" height="38" alt="Rol" style="display: block; border: 0;" />
                  </td>
                  <td valign="middle" style="padding: 18px 18px 18px 12px;">
                    <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: #818cf8; margin-bottom: 4px;">
                      Rol Asignado
                    </div>
                    <div style="font-size: 16px; font-weight: 700; color: #ffffff; margin-bottom: 4px;">
                      {role_display}
                    </div>
                    <div style="font-size: 13px; line-height: 1.5; color: #94a3b8;">
                      {role_desc}
                    </div>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom: 28px;">
                <tr>
                  <td align="center">
                    <a href="{invite_url}" target="_blank" style="display: block; width: 100%; max-width: 440px; box-sizing: border-box; text-align: center; background: linear-gradient(135deg, #4f46e5 0%, #6366f1 50%, #7c3aed 100%); color: #ffffff !important; text-decoration: none; font-size: 15px; font-weight: 700; padding: 16px 28px; border-radius: 14px; box-shadow: 0 10px 24px rgba(79, 70, 229, 0.45); border: 1px solid rgba(255, 255, 255, 0.2); letter-spacing: 0.02em;">
                      Aceptar Invitación y Crear Cuenta &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 14px; margin-bottom: 24px;">
                <tr>
                  <td width="48" valign="top" style="padding: 16px 0 16px 16px;">
                    <img src="cid:clock_icon" width="34" height="34" alt="Caducidad" style="display: block; border: 0;" />
                  </td>
                  <td valign="middle" style="padding: 16px 18px 16px 10px; font-size: 12px; line-height: 1.5; color: #fbbf24;">
                    <strong style="color: #fef08a;">Caducidad de Seguridad:</strong> Este enlace criptográfico es de un solo uso y expirará el <strong>{expires_str}</strong>. Una vez completado el registro quedará invalidado de forma automática.
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 8px; font-size: 12px; color: #64748b;">
                Si el botón no abre directamente, copia y pega este enlace de activación en tu navegador:
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #070c18; border: 1px solid #1e293b; border-radius: 10px;">
                <tr>
                  <td style="padding: 12px 14px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11px; color: #818cf8; word-break: break-all; line-height: 1.5;">
                    <a href="{invite_url}" style="color: #818cf8; text-decoration: none;">{invite_url}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 24px 36px; text-align: center; border-top: 1px solid rgba(255, 255, 255, 0.06); background-color: #080c17;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto 8px;">
                <tr>
                  <td valign="middle" style="padding-right: 6px;">
                    <img src="cid:lock_icon" width="16" height="16" alt="Seguridad" style="display: block; border: 0;" />
                  </td>
                  <td valign="middle" style="font-size: 11px; font-weight: 600; color: #64748b; letter-spacing: 0.04em;">
                    Cifrado de Extremo a Extremo &bull; {from_name} Secure Access Layer
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 4px; font-size: 11px; color: #475569; line-height: 1.5;">
                Mensaje generado de forma automática por la plataforma de virtualización.
              </p>
              <p style="margin: 0; font-size: 11px; color: #334155;">
                Si no reconoces esta invitación, puedes ignorar este mensaje con total seguridad.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""

    msg_root = MIMEMultipart("related")
    msg_root["Subject"] = subject
    msg_root["From"] = sender
    msg_root["To"] = recipient_email

    msg_alt = MIMEMultipart("alternative")
    msg_root.attach(msg_alt)

    msg_alt.attach(MIMEText(text_content, "plain", "utf-8"))
    msg_alt.attach(MIMEText(html_content, "html", "utf-8"))

    assets_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "assets"))
    icon_map = [
        ("logo_icon", "logo.png"),
        ("mail_icon", "mail.png"),
        ("shield_icon", "shield.png"),
        ("clock_icon", "clock.png"),
        ("lock_icon", "lock.png"),
    ]

    for cid_name, filename in icon_map:
        path = os.path.join(assets_dir, filename)
        if os.path.isfile(path):
            try:
                with open(path, "rb") as f:
                    img = MIMEImage(f.read(), _subtype="png")
                    img.add_header("Content-ID", f"<{cid_name}>")
                    img.add_header("Content-Disposition", "inline", filename=filename)
                    msg_root.attach(img)
            except Exception as img_err:
                logger.warning(f"Could not attach icon {filename}: {img_err}")

    try:
        if settings.smtp_port == 465:
            server = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=12)
        else:
            server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=12)
            if settings.smtp_use_tls:
                server.starttls()

        server.login(settings.smtp_user, settings.smtp_password)
        server.sendmail(from_email, [recipient_email], msg_root.as_string())
        server.quit()
        logger.info(f"Invitation email successfully sent to {recipient_email}")
        return {"sent": True, "recipient": recipient_email}
    except Exception as e:
        logger.error(f"Failed to send email to {recipient_email}: {e}")
        return {"sent": False, "error": str(e)}

def send_ssh_key_backup_email(
    recipient_email: str,
    recipient_name: str,
    key_name: str,
    private_key_pem: str,
    ssh_port: int | None = None
) -> dict:
    if not settings.smtp_user or not settings.smtp_password:
        logger.warning(f"SMTP not configured. Skipping SSH key backup email to {recipient_email}")
        return {"sent": False, "reason": "SMTP_NOT_CONFIGURED"}

    from_email = settings.smtp_from_email or settings.smtp_user
    from_name = settings.smtp_from_name
    sender = f"{from_name} <{from_email}>"
    cleaned_key_name = (key_name or "servirtua-key").strip()
    safe_filename = f"{cleaned_key_name.replace(' ', '-')}-private.pem"
    date_str = datetime.utcnow().strftime("%d/%m/%Y a las %H:%M UTC")
    port_str = str(ssh_port) if ssh_port else "<puerto>"

    subject = f"Llave SSH de Respaldo ({cleaned_key_name}) — {from_name}"

    text_content = f"""Hola {recipient_name},

Adjunto encontrarás tu llave privada SSH para conectarte a tus servidores virtuales en {from_name}.

Detalles de la Llave:
- Nombre: {cleaned_key_name}
- Archivo adjunto: {safe_filename}
- Fecha de emisión: {date_str}

CÓMO CONECTARTE DESDE CUALQUIER COMPUTADORA:
1. Guarda el archivo adjunto {safe_filename} en tu equipo.
2. Abre tu terminal (PowerShell, CMD, Terminal de Mac o Linux).
3. Ejecuta el comando de conexión:
   ssh -i "{safe_filename}" -p {port_str} vpsuser@{settings.public_domain or "localhost"}

NOTA DE SEGURIDAD:
Este correo contiene tu clave privada para acceder a tus instancias. 
Servirtua no almacena copias de esta clave en sus bases de datos para garantizar tu privacidad total.
Conserva este correo y el archivo en un lugar seguro.

— Equipo de Infraestructura de {from_name}
"""

    html_content = f"""<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="es">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark" />
  <meta name="supported-color-schemes" content="dark" />
  <title>Respaldo de Llave SSH — {from_name}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #050811; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f1f5f9; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #050811; padding: 40px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 580px; background-color: #0c1222; border: 1px solid #1e293b; border-radius: 20px; overflow: hidden; box-shadow: 0 25px 60px -15px rgba(0, 0, 0, 0.9);">
          <tr>
            <td style="height: 5px; background: linear-gradient(90deg, #6366f1 0%, #a855f7 50%, #06b6d4 100%);"></td>
          </tr>
          <tr>
            <td style="padding: 40px 40px 28px; text-align: center; border-bottom: 1px solid rgba(255, 255, 255, 0.07); background: linear-gradient(180deg, rgba(99, 102, 241, 0.12) 0%, rgba(12, 18, 34, 0) 100%);">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto 16px;">
                <tr>
                  <td align="center" style="width: 64px; height: 64px; border-radius: 18px; background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 2px; box-shadow: 0 10px 24px rgba(79, 70, 229, 0.45);">
                    <img src="cid:logo_icon" width="60" height="60" alt="{from_name}" style="display: block; border-radius: 16px; border: 0;" />
                  </td>
                </tr>
              </table>
              <h1 style="margin: 0 0 10px; font-size: 24px; font-weight: 800; color: #ffffff; letter-spacing: 0.08em; text-transform: uppercase;">
                {from_name}
              </h1>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto;">
                <tr>
                  <td style="background-color: #1e1b4b; border: 1px solid #4338ca; border-radius: 9999px; padding: 5px 14px; font-size: 11px; font-weight: 700; color: #c7d2fe; letter-spacing: 0.08em; text-transform: uppercase;">
                    Credenciales de Acceso SSH
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 36px 28px;">
              <h2 style="margin: 0 0 10px; font-size: 20px; font-weight: 700; color: #ffffff; letter-spacing: -0.01em;">
                Copia de Seguridad de tu Llave SSH
              </h2>
              <p style="margin: 0 0 22px; font-size: 14px; line-height: 1.6; color: #94a3b8;">
                Hola <strong style="color: #f1f5f9;">{recipient_name}</strong>, adjunto a este correo encontrarás el archivo <strong style="color: #a5b4fc;">{safe_filename}</strong> correspondiente a tu llave privada para conectarte a tus servidores virtuales.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #070c18; border: 1px solid #1e293b; border-radius: 14px; margin-bottom: 20px;">
                <tr>
                  <td width="56" valign="middle" style="padding: 14px 0 14px 18px;">
                    <img src="cid:lock_icon" width="38" height="38" alt="Llave" style="display: block; border: 0;" />
                  </td>
                  <td valign="middle" style="padding: 14px 18px 14px 12px;">
                    <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: #64748b; margin-bottom: 2px;">
                      Nombre de la Llave
                    </div>
                    <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 15px; font-weight: 700; color: #ffffff;">
                      {cleaned_key_name}
                    </div>
                    <div style="font-size: 11px; color: #64748b; margin-top: 2px;">
                      Adjunto: <span style="color: #818cf8;">{safe_filename}</span> &bull; {date_str}
                    </div>
                  </td>
                </tr>
              </table>

              <div style="margin: 0 0 20px; padding: 16px 20px; background-color: #070c18; border: 1px solid #1e293b; border-radius: 14px;">
                <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #818cf8; margin-bottom: 8px;">
                  Comando de Conexión Rápida
                </div>
                <div style="background-color: #030712; border: 1px solid #1f293d; border-radius: 8px; padding: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; color: #34d399; overflow-x: auto;">
                  ssh -i "{safe_filename}" -p {port_str} vpsuser@{settings.public_domain or "localhost"}
                </div>
                <div style="font-size: 11px; color: #94a3b8; margin-top: 8px; line-height: 1.5;">
                  En Windows PowerShell, ejecuta: <code style="color: #c7d2fe;">ssh -i "$HOME\\Downloads\\{safe_filename}" -p {port_str} vpsuser@{settings.public_domain or "localhost"}</code>
                </div>
              </div>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.25); border-radius: 14px; margin-bottom: 24px;">
                <tr>
                  <td width="48" valign="top" style="padding: 16px 0 16px 16px;">
                    <img src="cid:shield_icon" width="28" height="28" alt="Seguridad" style="display: block; border: 0;" />
                  </td>
                  <td valign="middle" style="padding: 16px 16px 16px 12px;">
                    <div style="font-size: 11px; font-weight: 700; color: #f59e0b; margin-bottom: 4px;">
                      Privacidad y Seguridad Garantizada
                    </div>
                    <div style="font-size: 12px; line-height: 1.5; color: #cbd5e1;">
                      {from_name} opera bajo arquitectura de <em>Zero-Knowledge</em>. No guardamos copia de tu clave privada en el servidor central; este correo es tu respaldo exclusivo para que accedas desde cualquier dispositivo.
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 24px 36px 32px; background-color: #070c18; border-top: 1px solid rgba(255, 255, 255, 0.05); text-align: center;">
              <p style="margin: 0; font-size: 11px; color: #475569; line-height: 1.6;">
                &copy; {datetime.utcnow().year} {from_name} &bull; Plataforma Cloud KVM Aislada.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""

    msg_root = MIMEMultipart("related")
    msg_root["Subject"] = subject
    msg_root["From"] = sender
    msg_root["To"] = recipient_email

    msg_alt = MIMEMultipart("alternative")
    msg_root.attach(msg_alt)

    msg_alt.attach(MIMEText(text_content, "plain", "utf-8"))
    msg_alt.attach(MIMEText(html_content, "html", "utf-8"))

    # Attach the .pem file
    try:
        pem_part = MIMEApplication(private_key_pem.encode("utf-8"), _subtype="x-pem-file")
        pem_part.add_header("Content-Disposition", "attachment", filename=safe_filename)
        msg_root.attach(pem_part)
    except Exception as att_err:
        logger.warning(f"Could not attach PEM file: {att_err}")

    # Attach brand icons inline
    assets_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "assets"))
    icon_map = [
        ("logo_icon", "logo.png"),
        ("lock_icon", "lock.png"),
        ("shield_icon", "shield.png"),
    ]

    for cid_name, filename in icon_map:
        path = os.path.join(assets_dir, filename)
        if os.path.isfile(path):
            try:
                with open(path, "rb") as f:
                    img = MIMEImage(f.read(), _subtype="png")
                    img.add_header("Content-ID", f"<{cid_name}>")
                    img.add_header("Content-Disposition", "inline", filename=filename)
                    msg_root.attach(img)
            except Exception as img_err:
                logger.warning(f"Could not attach icon {filename}: {img_err}")

    try:
        if settings.smtp_port == 465:
            server = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=12)
        else:
            server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=12)
            if settings.smtp_use_tls:
                server.starttls()

        server.login(settings.smtp_user, settings.smtp_password)
        server.sendmail(from_email, [recipient_email], msg_root.as_string())
        server.quit()
        logger.info(f"SSH key backup email successfully sent to {recipient_email}")
        return {"sent": True, "recipient": recipient_email}
    except Exception as e:
        logger.error(f"Failed to send SSH key backup email to {recipient_email}: {e}")
        return {"sent": False, "error": str(e)}
@echo off
chcp 65001 > nul
title Iniciar CloudVPS-Orchestrator
cls
echo ===================================================================
echo            INICIANDO CLOUDVPS-ORCHESTRATOR (ADAPTATIVO)
echo ===================================================================
echo.

set "SCRIPT_DIR=%~dp0"

if not defined CLOUDFLARE_TUNNEL_TOKEN (
    if exist "%SCRIPT_DIR%backend\.env" (
        for /f "usebackq tokens=1,* delims==" %%A in ("%SCRIPT_DIR%backend\.env") do (
            if /i "%%A"=="CLOUDFLARE_TUNNEL_TOKEN" (
                if not "%%B"=="" set "CLOUDFLARE_TUNNEL_TOKEN=%%B"
            )
        )
    )
)

echo [1/3] Detectando hardware del equipo y sincronizando recursos...
python "%SCRIPT_DIR%backend\scripts\configure_host.py" --sync-db

echo [2/3] Iniciando Backend (API + Agent + Worker)...
where wsl >nul 2>&1
if %ERRORLEVEL%==0 (
    start "CloudVPS - Backend (WSL)" wsl -u root -- bash -c "cd $(wslpath '%SCRIPT_DIR%') && bash backend/run_backend.sh"
) else (
    start "CloudVPS - Backend (Local)" cmd /k "title CloudVPS - Backend && set PYTHONPATH=%SCRIPT_DIR% && cd /d "%SCRIPT_DIR%" && python backend\start_services.py"
)

echo [3/3] Iniciando Frontend (React + Vite en puerto 28000)...
start "CloudVPS - Frontend" cmd /k "title CloudVPS - Frontend && cd /d "%SCRIPT_DIR%frontend" && npm run dev"

if defined CLOUDFLARE_TUNNEL_TOKEN (
    echo [Opcional] Levantando Tunel Cloudflare desde configuracion local...
    start "CloudVPS - Cloudflare Tunnel" cmd /k "title CloudVPS - Cloudflare Tunnel && cloudflared.exe tunnel run --token %CLOUDFLARE_TUNNEL_TOKEN%"
)

echo.
echo ===================================================================
echo  Servicios inicializados.
echo  * Backend API:    http://127.0.0.1:8000
echo  * Agent Local:    http://127.0.0.1:8001
echo  * Frontend Local: http://localhost:28000
echo ===================================================================
echo.
pause
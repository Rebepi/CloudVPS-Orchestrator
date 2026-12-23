#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
export PYTHONPATH="${PROJECT_ROOT}"
cd "${PROJECT_ROOT}"

mkdir -p /var/log/vps 2>/dev/null || true
LOG_DIR="/var/log/vps"
if [ ! -w "${LOG_DIR}" ]; then
    LOG_DIR="${PROJECT_ROOT}/.vps-data/logs"
    mkdir -p "${LOG_DIR}"
fi

pkill -f "backend.agent.main:app" 2>/dev/null || true
pkill -f "backend.api.main:app" 2>/dev/null || true
pkill -f "backend.worker.main" 2>/dev/null || true

nohup python3 -m uvicorn backend.agent.main:app --host 127.0.0.1 --port 8001 > "${LOG_DIR}/agent.log" 2>&1 &
nohup python3 -m uvicorn backend.api.main:app --host 0.0.0.0 --port 8000 > "${LOG_DIR}/api.log" 2>&1 &
nohup python3 -m backend.worker.main > "${LOG_DIR}/worker.log" 2>&1 &

echo "Backend services started from ${PROJECT_ROOT} (logs: ${LOG_DIR})"
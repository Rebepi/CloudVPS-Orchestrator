set -e

APP_DIR="${1:-$(pwd)}"
PYTHON_BIN="${2:-$(which python3)}"

systemctl enable postgresql
systemctl start postgresql

cat << EOF > /etc/systemd/system/vps-agent.service
[Unit]
Description=VPS Agent Service
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=${APP_DIR}
Environment=PYTHONPATH=${APP_DIR}
ExecStart=${PYTHON_BIN} -m uvicorn backend.agent.main:app --host 127.0.0.1 --port 8001
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat << EOF > /etc/systemd/system/vps-api.service
[Unit]
Description=VPS Core API Service
After=network.target postgresql.service

[Service]
Type=simple
User=root
WorkingDirectory=${APP_DIR}
Environment=PYTHONPATH=${APP_DIR}
ExecStart=${PYTHON_BIN} -m uvicorn backend.api.main:app --host 0.0.0.0 --port 8000
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat << EOF > /etc/systemd/system/vps-worker.service
[Unit]
Description=VPS Worker Service
After=network.target postgresql.service vps-api.service

[Service]
Type=simple
User=root
WorkingDirectory=${APP_DIR}
Environment=PYTHONPATH=${APP_DIR}
ExecStart=${PYTHON_BIN} -m backend.worker.main
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable vps-agent vps-api vps-worker
systemctl restart vps-agent
systemctl restart vps-api
systemctl restart vps-worker

echo "Services configured and started successfully"
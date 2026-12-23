systemctl start postgresql 2>/dev/null || service postgresql start 2>/dev/null || true

if systemctl is-active --quiet vps-api 2>/dev/null; then
    systemctl restart vps-agent
    systemctl restart vps-api
    systemctl restart vps-worker
    echo "VPS services restarted via systemd."
    journalctl -u vps-api -u vps-worker -u vps-agent -f
else
    echo "Starting VPS services directly via Python runner..."
    python3 backend/start_services.py
fi
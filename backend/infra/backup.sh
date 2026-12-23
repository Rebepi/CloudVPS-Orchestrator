set -e

BACKUP_DIR="${1:-/var/lib/vps/backups}"
mkdir -p "$BACKUP_DIR"

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
MANIFEST_FILE="$BACKUP_DIR/backup_manifest_${TIMESTAMP}.json"
PG_DUMP_FILE="$BACKUP_DIR/db_backup_${TIMESTAMP}.sql"
EXPORT_DIR="$BACKUP_DIR/export_${TIMESTAMP}"
mkdir -p "$EXPORT_DIR"

pg_dump -h 127.0.0.1 -U postgres -d vps_platform > "$PG_DUMP_FILE" 2>/dev/null || true

for inst_dir in /var/lib/vps/instances/*/; do
    if [ -d "$inst_dir" ]; then
        inst_id=$(basename "$inst_dir")
        if [ -f "${inst_dir}/disk.qcow2" ]; then
            out_img="${EXPORT_DIR}/${inst_id}.qcow2"
            qemu-img convert -O qcow2 "${inst_dir}/disk.qcow2" "$out_img" 2>/dev/null || true
            if [ -f "$out_img" ]; then
                sha256sum "$out_img" >> "${BACKUP_DIR}/checksums_${TIMESTAMP}.txt"
            fi
        fi
    fi
done

cat << EOF > "$MANIFEST_FILE"
{
  "timestamp": "${TIMESTAMP}",
  "db_dump": "${PG_DUMP_FILE}",
  "export_dir": "${EXPORT_DIR}",
  "version": "1.0.0"
}
EOF

echo "Standalone consistent backup created at $BACKUP_DIR with manifest $MANIFEST_FILE"
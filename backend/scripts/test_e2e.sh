#!/bin/bash
set -e

echo "=== 1. Login ==="
LOGIN_RES=$(curl -s -X POST http://127.0.0.1:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@vps.local","password":"adminpassword123"}')
TOKEN=$(echo "$LOGIN_RES" | python3 -c "import sys, json; print(json.load(sys.stdin)['token'])")
echo "Authenticated successfully. Token: ${TOKEN:0:10}..."

echo -e "\n=== 2. Generate and Add Valid SSH Key ==="
rm -f /tmp/test_key /tmp/test_key.pub
ssh-keygen -t ed25519 -N "" -f /tmp/test_key -C "admin@vps.local" >/dev/null 2>&1
PUB_KEY=$(cat /tmp/test_key.pub)

KEY_PAYLOAD=$(python3 -c "import json; print(json.dumps({'name': 'admin-laptop-key', 'public_key': '''$PUB_KEY''' }))")

KEY_RES=$(curl -s -X POST http://127.0.0.1:8000/api/v1/ssh-keys \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d "$KEY_PAYLOAD")

echo "SSH Key response: $KEY_RES"
KEY_ID=$(echo "$KEY_RES" | python3 -c "import sys, json; print(json.load(sys.stdin)['id'])")

echo -e "\n=== 3. Capacity Quote ==="
QUOTE_RES=$(curl -s -X POST http://127.0.0.1:8000/api/v1/capacity/quote \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"node_id":1,"vcpu":2,"memory_gib":4,"disk_gib":20}')
echo "$QUOTE_RES" | python3 -c "import sys, json; data=json.load(sys.stdin); print(f'Fits: {data.get(\"fits\")}, Reasons: {data.get(\"reasons\")}')"

echo -e "\n=== 4. Create New VM Instance ==="
VM_NAME="vps-dev-$(date +%s)"
CREATE_RES=$(curl -s -X POST http://127.0.0.1:8000/api/v1/instances \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d "{\"name\":\"$VM_NAME\",\"image_id\":1,\"vcpu\":2,\"memory_gib\":4,\"disk_gib\":20,\"ssh_key_id\":$KEY_ID}")
echo "Create response: $CREATE_RES"
OP_ID=$(echo "$CREATE_RES" | python3 -c "import sys, json; print(json.load(sys.stdin)['operation_id'])")
INST_ID=$(echo "$CREATE_RES" | python3 -c "import sys, json; print(json.load(sys.stdin)['instance_id'])")

echo -e "\n=== 5. Poll Operation #$OP_ID ==="
for i in {1..15}; do
  OP_STATUS=$(curl -s -X GET "http://127.0.0.1:8000/api/v1/operations/$OP_ID" -H "Authorization: Bearer $TOKEN")
  STATE=$(echo "$OP_STATUS" | python3 -c "import sys, json; d=json.load(sys.stdin); print(f\"{d.get('state')} ({d.get('progress')}%) - {d.get('current_step')}\")")
  echo "Poll $i: $STATE"
  if echo "$STATE" | grep -q "succeeded"; then
    break
  fi
  sleep 1
done

echo -e "\n=== 6. Verify Instance Status ==="
curl -s -X GET "http://127.0.0.1:8000/api/v1/instances/$INST_ID" -H "Authorization: Bearer $TOKEN" | python3 -c "import sys, json; d=json.load(sys.stdin); print(f'Instance {d.get(\"name\")}: status={d.get(\"status\")}, ip={d.get(\"ip_address\")}, ssh_port={d.get(\"ssh_port\")}')"

echo -e "\n=== 7. Connection Details ==="
curl -s -X GET "http://127.0.0.1:8000/api/v1/instances/$INST_ID/connection" -H "Authorization: Bearer $TOKEN" | python3 -c "import sys, json; d=json.load(sys.stdin); print('Direct SSH command: ' + d.get('direct_ssh_command', ''))"

echo -e "\n=== WORKFLOW TEST COMPLETE ==="
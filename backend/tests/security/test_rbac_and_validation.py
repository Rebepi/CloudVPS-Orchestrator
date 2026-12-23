import pytest
from fastapi.testclient import TestClient


def test_admin_can_access_users_endpoint(client, admin_token):
    res = client.get("/api/v1/admin/users")
    assert res.status_code == 200


def test_customer_cannot_access_admin_endpoint(client, customer_token):
    res = client.get("/api/v1/admin/users")
    assert res.status_code in (401, 403)


def test_unauthenticated_cannot_access_protected_route(client):
    res = client.get("/api/v1/instances")
    assert res.status_code in (401, 403)


def test_unauthenticated_cannot_access_admin_users(client):
    res = client.get("/api/v1/admin/users")
    assert res.status_code in (401, 403)


def test_login_rejects_invalid_credentials(client):
    res = client.post("/api/v1/auth/login", json={
        "email": "nobody@vps.local",
        "password": "wrongpassword"
    })
    assert res.status_code == 401


def test_login_rejects_private_ssh_key_upload(client, admin_token, customer_user):
    private_key_pem = (
        "-----BEGIN OPENSSH PRIVATE KEY-----\n"
        "b3BlbnNzaC1rZXktdjEAAAAA\n"
        "-----END OPENSSH PRIVATE KEY-----"
    )
    res = client.post("/api/v1/ssh-keys", json={
        "name": "hacker-key",
        "public_key": private_key_pem
    })
    assert res.status_code == 422


def test_customer_cannot_delete_other_user_instance(client, admin_user, customer_user, customer_token):
    res = client.delete("/api/v1/instances/99999")
    assert res.status_code in (401, 403, 404)


def test_schema_rejects_negative_vcpu(client, admin_token):
    res = client.post("/api/v1/capacity/quote", json={
        "node_id": 1,
        "vcpu": -1,
        "memory_gib": 4,
        "disk_gib": 20
    })
    assert res.status_code == 422


def test_schema_rejects_nan_memory(client, admin_token):
    import json
    res = client.post(
        "/api/v1/capacity/quote",
        content=b'{"node_id": 1, "vcpu": 2, "memory_gib": "NaN", "disk_gib": 20}',
        headers={"Content-Type": "application/json"}
    )
    assert res.status_code == 422


def test_customer_cannot_access_other_customer_instance(client, admin_user, customer_user, db_session, customer_token):
    from backend.api.models.entities import Instance
    import uuid
    other_instance = Instance(
        uuid=str(uuid.uuid4()),
        name="other-vm",
        owner_id=admin_user.id,
        node_id=1,
        image_id=1,
        vcpu=2,
        memory_bytes=4 * 1024 ** 3,
        disk_bytes=20 * 1024 ** 3,
        status="stopped",
        desired_status="stopped",
        is_protected=False,
        auto_start=False,
        ip_address="10.0.2.15",
        ssh_user="vpsuser"
    )
    db_session.add(other_instance)
    db_session.commit()
    db_session.refresh(other_instance)

    res = client.delete(f"/api/v1/instances/{other_instance.id}")
    assert res.status_code in (401, 403, 404)


def test_admin_can_create_invitation(client, admin_token):
    res = client.post("/api/v1/admin/invitations", json={
        "email": "newinvitee@vps.local",
        "role": "customer"
    })
    assert res.status_code == 200
    data = res.json()
    assert "invite_url" in data
    assert "token" in data


def test_invitation_token_used_only_once(client, admin_token, db_session):
    res = client.post("/api/v1/admin/invitations", json={
        "email": "single_use@vps.local",
        "role": "customer"
    })
    assert res.status_code == 200
    token = res.json()["token"]

    reg1 = client.post("/api/v1/auth/register", json={
        "email": "single_use@vps.local",
        "password": "NewPass123!",
        "invitation_token": token
    })
    assert reg1.status_code == 200

    reg2 = client.post("/api/v1/auth/register", json={
        "email": "second_attempt@vps.local",
        "password": "AnotherPass123!",
        "invitation_token": token
    })
    assert reg2.status_code in (400, 404, 422)
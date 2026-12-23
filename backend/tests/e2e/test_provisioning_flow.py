import pytest
import uuid
from unittest.mock import patch, MagicMock


def test_full_login_and_session_flow(client, admin_user):
    res = client.post("/api/v1/auth/login", json={
        "email": admin_user.email,
        "password": "AdminPass123!"
    })
    assert res.status_code == 200
    data = res.json()
    assert data.get("status") in ("ok", "success")
    assert "user" in data

    me_res = client.get("/api/v1/auth/me")
    assert me_res.status_code == 200
    assert me_res.json()["email"] == admin_user.email


def test_logout_invalidates_session(client, admin_user):
    client.post("/api/v1/auth/login", json={
        "email": admin_user.email,
        "password": "AdminPass123!"
    })

    logout_res = client.post("/api/v1/auth/logout")
    assert logout_res.status_code == 200

    me_res = client.get("/api/v1/auth/me")
    assert me_res.status_code in (401, 403)


def test_brute_force_lockout(client, db_session):
    from backend.api.models.entities import User, UserQuota
    from backend.api.security.auth import hash_password

    lockout_user = User(
        email="lockout_test@vps.local",
        hashed_password=hash_password("RealPass123!"),
        role="customer",
        is_active=True,
        mfa_enabled=False,
        failed_login_attempts=0
    )
    db_session.add(lockout_user)
    db_session.flush()
    db_session.add(UserQuota(user_id=lockout_user.id, max_instances=1, max_vcpu=2, max_memory_bytes=4 * 1024 * 1024 * 1024, max_disk_bytes=20 * 1024 * 1024 * 1024))
    db_session.commit()

    for _ in range(5):
        r = client.post("/api/v1/auth/login", json={
            "email": "lockout_test@vps.local",
            "password": "WrongPassword!"
        })
        assert r.status_code == 401

    locked_res = client.post("/api/v1/auth/login", json={
        "email": "lockout_test@vps.local",
        "password": "RealPass123!"
    })
    assert locked_res.status_code in (401, 429)


def test_instance_list_empty_for_new_customer(client, customer_user):
    client.post("/api/v1/auth/login", json={
        "email": customer_user.email,
        "password": "CustomerPass123!"
    })
    res = client.get("/api/v1/instances")
    assert res.status_code == 200
    assert isinstance(res.json(), list)


def test_capacity_quote_endpoint_accessible_when_authenticated(client, admin_user):
    client.post("/api/v1/auth/login", json={
        "email": admin_user.email,
        "password": "AdminPass123!"
    })
    res = client.post("/api/v1/capacity/quote", json={
        "node_id": 1,
        "vcpu": 2,
        "memory_gib": 4,
        "disk_gib": 20
    })
    assert res.status_code in (200, 404)


def test_ssh_key_creation_and_listing(client, customer_user):
    client.post("/api/v1/auth/login", json={
        "email": customer_user.email,
        "password": "CustomerPass123!"
    })

    create_res = client.post("/api/v1/ssh-keys", json={
        "name": "my-test-key",
        "public_key": "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl test@machine"
    })
    assert create_res.status_code in (200, 201)
    key_id = create_res.json()["id"]

    list_res = client.get("/api/v1/ssh-keys")
    assert list_res.status_code == 200
    ids = [k["id"] for k in list_res.json()]
    assert key_id in ids

    del_res = client.delete(f"/api/v1/ssh-keys/{key_id}")
    assert del_res.status_code == 200


def test_admin_can_list_users(client, admin_user):
    client.post("/api/v1/auth/login", json={
        "email": admin_user.email,
        "password": "AdminPass123!"
    })
    res = client.get("/api/v1/admin/users")
    assert res.status_code == 200
    users = res.json()
    assert isinstance(users, list)
    assert any(u["email"] == admin_user.email for u in users)


def test_admin_can_create_and_revoke_invitation(client, admin_user):
    client.post("/api/v1/auth/login", json={
        "email": admin_user.email,
        "password": "AdminPass123!"
    })

    create_res = client.post("/api/v1/admin/invitations", json={
        "email": "provisional@vps.local",
        "role": "customer"
    })
    assert create_res.status_code == 200
    inv_id = create_res.json()["id"]

    del_res = client.delete(f"/api/v1/admin/invitations/{inv_id}")
    assert del_res.status_code == 200


def test_health_endpoints_unauthenticated(client):
    live_res = client.get("/health/live")
    assert live_res.status_code == 200

    ready_res = client.get("/health/ready")
    assert ready_res.status_code in (200, 503)


def test_password_change_requires_current_password(client, customer_user):
    client.post("/api/v1/auth/login", json={
        "email": customer_user.email,
        "password": "CustomerPass123!"
    })

    bad_res = client.post("/api/v1/auth/password/change", json={
        "current_password": "WrongOldPassword!",
        "new_password": "NewPass456!"
    })
    assert bad_res.status_code in (400, 401, 403)
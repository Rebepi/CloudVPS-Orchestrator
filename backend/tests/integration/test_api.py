import pytest

def test_api_health(client):
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json().get("status") == "ok"

def test_admin_login(client, admin_user):
    res = client.post("/api/v1/auth/login", json={
        "email": admin_user.email,
        "password": "AdminPass123!"
    })
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "success"
    assert "token" in data
    assert data["user"]["role"] == "admin"

def test_capacity_quote_endpoint(client, customer_user):
    client.post("/api/v1/auth/login", json={
        "email": customer_user.email,
        "password": "CustomerPass123!"
    })
    res = client.post("/api/v1/capacity/quote", json={
        "node_id": 1,
        "vcpu": 2,
        "memory_gib": 4.0,
        "disk_gib": 20.0
    })
    assert res.status_code in (200, 404)
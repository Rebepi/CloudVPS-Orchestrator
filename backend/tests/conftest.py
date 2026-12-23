import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from backend.api.models.base import Base, get_db
from backend.api.models.entities import User, UserQuota
from backend.api.security.auth import hash_password
from backend.api.config import settings
from backend.api.main import app

SQLALCHEMY_TEST_URL = "sqlite:///:memory:"

engine = create_engine(
    SQLALCHEMY_TEST_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


@pytest.fixture(autouse=True)
def create_test_schema():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture
def db_session():
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.rollback()
        session.close()


@pytest.fixture
def client(db_session):
    def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


@pytest.fixture
def admin_user(db_session):
    user = User(
        email="admin_test@vps.local",
        hashed_password=hash_password("AdminPass123!"),
        role="admin",
        is_active=True,
        mfa_enabled=False,
        failed_login_attempts=0
    )
    db_session.add(user)
    db_session.flush()
    quota = UserQuota(
        user_id=user.id,
        max_instances=50,
        max_vcpu=128,
        max_memory_bytes=512 * 1024 * 1024 * 1024,
        max_disk_bytes=10000 * 1024 * 1024 * 1024
    )
    db_session.add(quota)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture
def customer_user(db_session):
    user = User(
        email="customer_test@vps.local",
        hashed_password=hash_password("CustomerPass123!"),
        role="customer",
        is_active=True,
        mfa_enabled=False,
        failed_login_attempts=0
    )
    db_session.add(user)
    db_session.flush()
    quota = UserQuota(
        user_id=user.id,
        max_instances=3,
        max_vcpu=8,
        max_memory_bytes=16 * 1024 * 1024 * 1024,
        max_disk_bytes=200 * 1024 * 1024 * 1024
    )
    db_session.add(quota)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture
def admin_token(client, admin_user):
    res = client.post("/api/v1/auth/login", json={
        "email": admin_user.email,
        "password": "AdminPass123!"
    })
    assert res.status_code == 200
    return client.cookies.get(settings.cookie_name)


@pytest.fixture
def customer_token(client, customer_user):
    res = client.post("/api/v1/auth/login", json={
        "email": customer_user.email,
        "password": "CustomerPass123!"
    })
    assert res.status_code == 200
    return client.cookies.get(settings.cookie_name)
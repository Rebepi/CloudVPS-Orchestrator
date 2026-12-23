import pytest
from backend.api.security.auth import hash_password, verify_password, hash_token


def test_password_hashing():
    raw_pass = "SuperSecretPassword123!"
    hashed = hash_password(raw_pass)
    assert hashed != raw_pass
    assert verify_password(raw_pass, hashed) is True
    assert verify_password("WrongPassword!", hashed) is False


def test_session_token_hash_is_deterministic():
    token = "some-opaque-session-token"
    h1 = hash_token(token)
    h2 = hash_token(token)
    assert h1 == h2
    assert len(h1) == 64


def test_different_tokens_produce_different_hashes():
    h1 = hash_token("token-alpha")
    h2 = hash_token("token-beta")
    assert h1 != h2
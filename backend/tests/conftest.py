"""Pytest setup.

Environment variables are set *before* importing the app so tests use their own
SQLite file and upload folder and never touch the real demo database.
"""
import os
import shutil
from pathlib import Path

import pytest

TEST_DIR = Path(__file__).resolve().parent / "_tmp"
if TEST_DIR.exists():
    shutil.rmtree(TEST_DIR, ignore_errors=True)
TEST_DIR.mkdir(parents=True, exist_ok=True)

os.environ["DATABASE_URL"] = "sqlite:///" + (TEST_DIR / "test.db").as_posix()
os.environ["UPLOAD_DIR"] = str(TEST_DIR / "uploads")
os.environ["SECRET_KEY"] = "unit-test-secret-key-that-is-long-enough-32+"
os.environ["DEMO_MODE"] = "true"
os.environ["SEED_ON_STARTUP"] = "true"
os.environ["CORS_ORIGINS"] = "http://localhost:5173"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from tests.helpers import DEMO_PASSWORD, create_user, link_guardian, login  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def user_token(client):
    return login(client, "maya@demo.local")


@pytest.fixture(scope="session")
def guardian_token(client):
    return login(client, "priya@demo.local")


@pytest.fixture(scope="session")
def guardian2_id():
    # A fictional guardian who is NOT linked to Maya.
    return create_user("neha@test.local", "Neha Unlinked", "guardian")


@pytest.fixture(scope="session")
def guardian2_token(client, guardian2_id):
    return login(client, "neha@test.local", DEMO_PASSWORD)


@pytest.fixture(scope="session")
def eve_token(client):
    create_user("eve@test.local", "Eve Outsider", "user")
    return login(client, "eve@test.local", DEMO_PASSWORD)


@pytest.fixture(scope="session")
def admin_token(client):
    return login(client, "admin@demo.local")

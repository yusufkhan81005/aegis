"""Evidence preservation: hashing, chaining and signature verification.

Every evidence item is stored with:
  - the hash computed by the user's browser (sha256_client)
  - the hash computed by the server after receiving the bytes (sha256_server)
  - a chain hash that includes the previous item's chain hash
  - an HMAC signature made with a server-side secret

Altering a file, or editing database rows directly, breaks one of these checks.
"""
import re
import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Evidence, Incident, User, iso, utcnow
from ..security import sha256_hex, sign_evidence_hash
from . import audit

GENESIS = "0" * 64
SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")
ALLOWED_KINDS = {"note", "audio", "image", "file"}


def _safe_name(name: str) -> str:
    cleaned = SAFE_NAME.sub("_", Path(name or "evidence.bin").name)
    return cleaned[:80] or "evidence.bin"


def compute_chain_hash(previous_hash: str, sha256_server: str, captured_iso: str, sha256_client: str) -> str:
    payload = f"{previous_hash}|{sha256_server}|{captured_iso}|{sha256_client}"
    return sha256_hex(payload.encode("utf-8"))


def add_evidence(
    db: Session,
    incident: Incident,
    actor: User,
    *,
    kind: str,
    description: str | None,
    captured_at,
    consent_confirmed: bool,
    file_bytes: bytes,
    original_name: str,
    content_type: str,
    client_sha256: str | None,
) -> Evidence:
    settings = get_settings()
    if kind not in ALLOWED_KINDS:
        raise HTTPException(status_code=422, detail=f"kind must be one of {sorted(ALLOWED_KINDS)}")
    if not consent_confirmed:
        raise HTTPException(status_code=400, detail="Consent must be confirmed before storing evidence")
    if len(file_bytes) == 0:
        raise HTTPException(status_code=400, detail="Evidence is empty")
    if len(file_bytes) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Evidence exceeds {settings.max_upload_mb} MB limit")

    if captured_at is None:
        captured_at = utcnow()
    if captured_at.tzinfo is not None:
        captured_at = captured_at.replace(tzinfo=None)

    sha_server = sha256_hex(file_bytes)
    sha_client = (client_sha256 or "").strip().lower() or sha_server
    if len(sha_client) != 64 or any(ch not in "0123456789abcdef" for ch in sha_client):
        raise HTTPException(status_code=422, detail="client_sha256 must be a 64-character hex SHA-256 digest")

    last = (
        db.query(Evidence)
        .filter(Evidence.incident_id == incident.id)
        .order_by(desc(Evidence.id))
        .first()
    )
    previous_hash = last.chain_hash if last else GENESIS
    captured_str = iso(captured_at) or ""
    chain_hash = compute_chain_hash(previous_hash, sha_server, captured_str, sha_client)

    original_name = (original_name or "note.txt")[:255]
    stored_name = f"{uuid.uuid4().hex}_{_safe_name(original_name)}"
    folder = settings.resolved_upload_dir() / str(incident.id)
    folder.mkdir(parents=True, exist_ok=True)
    file_path = folder / stored_name
    file_path.write_bytes(file_bytes)

    item = Evidence(
        incident_id=incident.id,
        user_id=actor.id,
        kind=kind,
        original_name=original_name,
        content_type=(content_type or "application/octet-stream")[:120],
        size_bytes=len(file_bytes),
        file_path=str(file_path.relative_to(settings.resolved_upload_dir())).replace("\\", "/"),
        sha256_client=sha_client,
        sha256_server=sha_server,
        hmac_signature=sign_evidence_hash(chain_hash),
        previous_hash=previous_hash,
        chain_hash=chain_hash,
        captured_at=captured_at,
        description=description,
        consent_confirmed=True,
    )
    db.add(item)
    db.flush()
    db.refresh(item)
    return item


def relative_path(item: Evidence) -> str:
    """Path as stored: relative to the upload directory, forward slashes."""
    return item.file_path


def _absolute_path(item: Evidence) -> Path:
    return get_settings().resolved_upload_dir() / item.file_path


def verify_incident_evidence(db: Session, incident_id: int) -> dict:
    items = (
        db.query(Evidence)
        .filter(Evidence.incident_id == incident_id)
        .order_by(Evidence.id.asc())
        .all()
    )
    report_items = []
    expected_prev = GENESIS
    for item in items:
        issues: list[str] = []
        checks = {
            "chain_link": True,
            "file_hash": True,
            "client_hash_matches": True,
            "chain_hash": True,
            "signature": True,
            "file_readable": True,
        }
        if item.previous_hash != expected_prev:
            checks["chain_link"] = False
            issues.append("chain_link_broken")

        path = _absolute_path(item)
        file_hash = None
        try:
            file_hash = sha256_hex(path.read_bytes())
        except OSError:
            checks["file_readable"] = False
            issues.append("file_missing_or_unreadable")

        if file_hash is not None and file_hash != item.sha256_server:
            checks["file_hash"] = False
            issues.append("file_modified")

        if item.sha256_client != item.sha256_server:
            checks["client_hash_matches"] = False
            issues.append("client_server_hash_mismatch")

        recomputed_chain = compute_chain_hash(
            item.previous_hash, item.sha256_server, iso(item.captured_at) or "", item.sha256_client
        )
        if recomputed_chain != item.chain_hash:
            checks["chain_hash"] = False
            issues.append("chain_hash_mismatch")

        if sign_evidence_hash(item.chain_hash) != item.hmac_signature:
            checks["signature"] = False
            issues.append("signature_invalid")

        expected_prev = item.chain_hash
        report_items.append(
            {
                "evidence_id": item.id,
                "filename": item.original_name,
                "kind": item.kind,
                "captured_at": iso(item.captured_at),
                "ok": len(issues) == 0,
                "checks": checks,
                "issues": issues,
            }
        )

    return {
        "incident_id": incident_id,
        "valid": all(i["ok"] for i in report_items),
        "chain_length": len(report_items),
        "checked_at": iso(utcnow()),
        "items": report_items,
    }


def simulate_tamper(db: Session, item: Evidence, actor: User) -> dict:
    """Demo-only: alter a stored file so the verifier can show detection."""
    path = _absolute_path(item)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Stored evidence file not found")
    with path.open("ab") as fh:
        fh.write(b"\n[TAMPERED-BY-DEMO-TOOL]")
    audit.log(
        db,
        actor.id,
        "evidence.tamper_simulated",
        "evidence",
        item.id,
        {"incident_id": item.incident_id, "note": "Demo tool appended bytes to the stored file"},
    )
    db.commit()
    return {"evidence_id": item.id, "incident_id": item.incident_id, "message": "Stored evidence file was modified for the demo. Run integrity check to see detection."}


def read_upload(upload: UploadFile) -> bytes:
    data = upload.file.read()
    if len(data) > get_settings().max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Evidence exceeds {get_settings().max_upload_mb} MB limit")
    return data

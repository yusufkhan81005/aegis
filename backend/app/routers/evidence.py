from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import get_current_user
from ..models import Evidence, Incident, User, iso, utcnow
from ..services import audit
from ..services import evidence as evidence_service
from ..services.evidence import _absolute_path
from ..services.serializers import evidence_public
from .incidents import get_readable_incident

router = APIRouter(tags=["evidence"])


def _owner_only(db: Session, incident: Incident, user: User, action: str) -> None:
    if incident.user_id != user.id:
        audit.log(db, user.id, "access.denied", "incident", incident.id, {"reason": f"only the owner can {action}", "actor_role": user.role})
        db.commit()
        raise HTTPException(status_code=403, detail=f"Only the incident owner can {action}")


def _parse_captured_at(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=422, detail="captured_at must be an ISO-8601 timestamp")
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
    return parsed


@router.post("/incidents/{incident_id}/evidence", status_code=status.HTTP_201_CREATED)
async def add_evidence(
    incident_id: int,
    kind: str = Form("file"),
    description: str | None = Form(None),
    captured_at: str | None = Form(None),
    client_sha256: str | None = Form(None),
    consent_confirmed: bool = Form(False),
    file: UploadFile | None = File(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    incident = db.get(Incident, incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    _owner_only(db, incident, user, "add evidence")

    kind = (kind or "file").strip().lower()
    if kind == "note":
        if not description or not description.strip():
            raise HTTPException(status_code=422, detail="A description is required for a text note")
        file_bytes = description.strip().encode("utf-8")
        original_name = "note.txt"
        content_type = "text/plain"
    else:
        if file is None:
            raise HTTPException(status_code=422, detail="A file is required for this evidence kind")
        file_bytes = await file.read()
        original_name = file.filename or "evidence.bin"
        content_type = file.content_type or "application/octet-stream"

    item = evidence_service.add_evidence(
        db,
        incident,
        user,
        kind=kind,
        description=(description.strip() if description and description.strip() else None),
        captured_at=_parse_captured_at(captured_at),
        consent_confirmed=consent_confirmed,
        file_bytes=file_bytes,
        original_name=original_name,
        content_type=content_type,
        client_sha256=client_sha256,
    )
    audit.log(
        db,
        user.id,
        "evidence.added",
        "evidence",
        item.id,
        {"incident_id": incident.id, "kind": kind, "sha256_server": item.sha256_server, "size_bytes": item.size_bytes},
    )
    db.commit()
    db.refresh(item)
    return {"evidence": evidence_public(item)}


@router.get("/incidents/{incident_id}/evidence")
def list_evidence(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    incident = get_readable_incident(incident_id, user, db)
    items = (
        db.query(Evidence)
        .filter(Evidence.incident_id == incident.id)
        .order_by(Evidence.id.asc())
        .all()
    )
    return {
        "evidence": [evidence_public(i) for i in items],
        "integrity": evidence_service.verify_incident_evidence(db, incident.id),
    }


@router.get("/incidents/{incident_id}/evidence/verify")
def verify_evidence(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    incident = get_readable_incident(incident_id, user, db)
    result = evidence_service.verify_incident_evidence(db, incident.id)
    failed = [i["evidence_id"] for i in result["items"] if not i["ok"]]
    audit.log(
        db,
        user.id,
        "evidence.verified",
        "incident",
        incident.id,
        {"valid": result["valid"], "chain_length": result["chain_length"], "failed_ids": failed},
    )
    db.commit()
    return result


@router.get("/evidence/{evidence_id}/download")
def download_evidence(evidence_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = db.get(Evidence, evidence_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Evidence not found")
    incident = get_readable_incident(item.incident_id, user, db)
    path = _absolute_path(item)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Stored evidence file is missing")
    audit.log(db, user.id, "evidence.viewed", "evidence", item.id, {"incident_id": incident.id, "viewer_role": user.role})
    db.commit()
    return FileResponse(path, media_type=item.content_type or "application/octet-stream", filename=item.original_name)


@router.post("/incidents/{incident_id}/evidence/{evidence_id}/tamper-demo")
def tamper_demo(incident_id: int, evidence_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Demo-only tool: simulates an attacker altering a stored evidence file."""
    if not get_settings().demo_mode:
        raise HTTPException(status_code=404, detail="Not available")
    incident = db.get(Incident, incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    if user.id != incident.user_id and user.role != "admin":
        audit.log(db, user.id, "access.denied", "incident", incident.id, {"reason": "only owner or admin can run tamper demo", "actor_role": user.role})
        db.commit()
        raise HTTPException(status_code=403, detail="Only the incident owner or demo admin can run the tamper simulation")
    item = db.get(Evidence, evidence_id)
    if item is None or item.incident_id != incident.id:
        raise HTTPException(status_code=404, detail="Evidence not found for this incident")
    return evidence_service.simulate_tamper(db, item, user)


@router.delete("/incidents/{incident_id}/evidence")
def delete_evidence(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Retention choice: the owner may erase all evidence for an incident."""
    incident = db.get(Incident, incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    _owner_only(db, incident, user, "delete evidence")
    items = db.query(Evidence).filter(Evidence.incident_id == incident.id).all()
    removed_files = 0
    for item in items:
        path = _absolute_path(item)
        try:
            if path.exists():
                path.unlink()
                removed_files += 1
        except OSError:
            pass
        db.delete(item)
    audit.log(
        db,
        user.id,
        "evidence.deleted",
        "incident",
        incident.id,
        {"records_deleted": len(items), "files_deleted": removed_files, "reason": "owner retention request"},
    )
    db.commit()
    return {"deleted_records": len(items), "deleted_files": removed_files, "incident_id": incident.id}


@router.get("/incidents/{incident_id}/evidence/export-check")
def evidence_snapshot(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Small metadata snapshot useful for the report (no file bytes)."""
    incident = get_readable_incident(incident_id, user, db)
    items = db.query(Evidence).filter(Evidence.incident_id == incident.id).order_by(Evidence.id.asc()).all()
    return {
        "incident_id": incident.id,
        "generated_at": iso(utcnow()),
        "hashes": [
            {
                "evidence_id": i.id,
                "sha256_server": i.sha256_server,
                "chain_hash": i.chain_hash,
                "previous_hash": i.previous_hash,
            }
            for i in items
        ],
    }

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import get_current_user
from ..models import Alert, AuditLog, Evidence, GuardianLink, Incident, Journey, User, iso, utcnow
from ..schemas import IncidentTrigger, ResolveRequest
from ..services import audit, risk
from ..services.evidence import verify_incident_evidence
from ..services.serializers import alert_public, evidence_public, incident_public

router = APIRouter(tags=["incidents"])

DISCLAIMER = (
    "This chronology is a user-controlled record for authorized review. It is not a legal determination, "
    "does not identify any person, and does not guarantee admissibility in any proceeding."
)


def _get_incident(db: Session, incident_id: int) -> Incident:
    incident = db.get(Incident, incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident


def _deny(db: Session, actor: User, incident_id: int | None, reason: str) -> None:
    audit.log(db, actor.id, "access.denied", "incident", incident_id, {"reason": reason, "actor_role": actor.role})
    db.commit()
    raise HTTPException(status_code=403, detail="You do not have permission to access this incident")


def _has_alert(db: Session, incident_id: int, user_id: int) -> bool:
    return (
        db.query(Alert.id)
        .filter(Alert.incident_id == incident_id, Alert.recipient_id == user_id)
        .first()
        is not None
    )


def _readable(db: Session, incident: Incident, viewer: User) -> bool:
    if viewer.id == incident.user_id:
        return True
    return _has_alert(db, incident.id, viewer.id)


def get_readable_incident(incident_id: int, viewer: User, db: Session) -> Incident:
    incident = _get_incident(db, incident_id)
    if not _readable(db, incident, viewer):
        _deny(db, viewer, incident_id, "not owner or authorized recipient")
    return incident


@router.post("/incidents/trigger", status_code=status.HTTP_201_CREATED)
def trigger_incident(
    payload: IncidentTrigger,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Open an incident with a safety countdown. No alert is sent until the countdown ends."""
    if user.role != "user":
        raise HTTPException(status_code=403, detail="Only a safety user account can trigger an incident")

    if payload.client_event_id:
        existing = db.query(Incident).filter(Incident.client_event_id == payload.client_event_id).first()
        if existing is not None:
            if existing.user_id != user.id:
                raise HTTPException(status_code=409, detail="This event id was already used")
            response.status_code = status.HTTP_200_OK
            return {"incident": incident_public(existing, user), "created": False}

    if payload.journey_id is not None:
        journey = db.get(Journey, payload.journey_id)
        if journey is None or journey.user_id != user.id:
            raise HTTPException(status_code=404, detail="Journey not found")
        if journey.status != "active":
            raise HTTPException(status_code=409, detail="Journey is not active")

    settings = get_settings()
    grace = payload.grace_seconds if payload.grace_seconds is not None else settings.default_grace_seconds
    signals = payload.signals.model_dump()
    assessment = risk.assess(signals)
    now = utcnow()
    incident = Incident(
        user_id=user.id,
        journey_id=payload.journey_id,
        trigger_type=payload.trigger_type,
        status="grace",
        grace_seconds=grace,
        expires_at=now + timedelta(seconds=grace),
        risk_score=assessment["score"],
        risk_level=assessment["level"],
        risk_factors=assessment["factors"],
        risk_summary=assessment["summary"],
        signals=signals,
        location_lat=payload.location_lat,
        location_lng=payload.location_lng,
        client_event_id=payload.client_event_id or None,
        created_at=now,
        updated_at=now,
    )
    db.add(incident)
    db.flush()
    audit.log(
        db,
        user.id,
        "incident.triggered",
        "incident",
        incident.id,
        {"trigger_type": incident.trigger_type, "risk_level": incident.risk_level, "grace_seconds": grace},
    )
    db.commit()
    db.refresh(incident)
    response.headers["Location"] = f"/api/incidents/{incident.id}"
    return {"incident": incident_public(incident, user), "created": True}


@router.post("/incidents/{incident_id}/activate")
def activate_incident(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """End the safety countdown and send alerts. Idempotent: repeating it never duplicates alerts."""
    incident = _get_incident(db, incident_id)
    if incident.user_id != user.id:
        _deny(db, user, incident_id, "only the incident owner can activate")

    if incident.status in ("active", "resolved"):
        db.expire(incident, ["alerts"])
        return {"incident": incident_public(incident, user), "created_alerts": 0}
    if incident.status == "cancelled":
        raise HTTPException(status_code=409, detail="This incident was cancelled by the user")

    now = utcnow()
    if now < incident.expires_at:
        remaining = round((incident.expires_at - now).total_seconds(), 1)
        raise HTTPException(
            status_code=409,
            detail=f"Safety countdown is still running ({remaining}s left). Wait for it to finish or cancel instead.",
        )

    incident.status = "active"
    incident.activated_at = now
    incident.updated_at = now

    existing_recipients = {a.recipient_id for a in incident.alerts}
    links = (
        db.query(GuardianLink)
        .filter(GuardianLink.user_id == user.id, GuardianLink.active == True)  # noqa: E712
        .order_by(GuardianLink.id.asc())
        .all()
    )
    created_alerts = 0
    for link in links:
        if link.guardian_id in existing_recipients:
            continue
        db.add(
            Alert(
                incident_id=incident.id,
                recipient_id=link.guardian_id,
                status="sent",
                sent_at=now,
                created_at=now,
            )
        )
        created_alerts += 1

    audit.log(
        db,
        user.id,
        "incident.activated",
        "incident",
        incident.id,
        {"alerts_created": created_alerts, "authorized_recipients": len(links)},
    )
    db.commit()
    db.expire(incident, ["alerts"])
    db.refresh(incident)
    return {"incident": incident_public(incident, user), "created_alerts": created_alerts}


@router.post("/incidents/{incident_id}/cancel")
def cancel_incident(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """False-alarm cancellation. Only possible before alerts have been sent."""
    incident = _get_incident(db, incident_id)
    if incident.user_id != user.id:
        _deny(db, user, incident_id, "only the incident owner can cancel")

    if incident.status == "cancelled":
        return {"incident": incident_public(incident, user)}
    if incident.status != "grace":
        raise HTTPException(
            status_code=409,
            detail="Alerts were already sent. Ask the owner or an authorized recipient to resolve the incident.",
        )

    now = utcnow()
    incident.status = "cancelled"
    incident.cancelled_at = now
    incident.updated_at = now
    audit.log(db, user.id, "incident.cancelled", "incident", incident.id, {"false_alarm": True})
    db.commit()
    db.refresh(incident)
    return {"incident": incident_public(incident, user)}


@router.post("/incidents/{incident_id}/resolve")
def resolve_incident(
    incident_id: int,
    payload: ResolveRequest | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    incident = _get_incident(db, incident_id)
    allowed = user.id == incident.user_id or _has_alert(db, incident.id, user.id)
    if not allowed:
        _deny(db, user, incident_id, "not owner or authorized recipient")

    if incident.status == "resolved":
        return {"incident": incident_public(incident, user)}
    if incident.status == "cancelled":
        raise HTTPException(status_code=409, detail="Cancelled incidents cannot be resolved")
    if incident.status == "grace":
        raise HTTPException(status_code=409, detail="Incident is still in its safety countdown; wait for activation or cancel it")

    now = utcnow()
    incident.status = "resolved"
    incident.resolved_at = now
    incident.resolution_note = (payload.note.strip() if payload and payload.note else None) or None
    incident.updated_at = now
    audit.log(db, user.id, "incident.resolved", "incident", incident.id, {"note": incident.resolution_note or ""})
    db.commit()
    db.refresh(incident)
    return {"incident": incident_public(incident, user)}


@router.post("/alerts/{alert_id}/ack")
def acknowledge_alert(alert_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    if alert.recipient_id != user.id:
        _deny(db, user, alert.incident_id, "only the assigned recipient can acknowledge this alert")

    now = utcnow()
    if alert.status != "delivered":
        alert.status = "delivered"
        alert.delivered_at = now
    incident = alert.incident
    if incident.acknowledged_at is None:
        incident.acknowledged_at = now
    audit.log(db, user.id, "alert.delivered", "incident", incident.id, {"alert_id": alert.id})
    db.commit()
    db.refresh(alert)
    db.expire(incident, ["alerts"])
    return {"alert": alert_public(alert), "incident": incident_public(incident, user)}


@router.get("/incidents")
def list_incidents(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role == "user":
        query = db.query(Incident).filter(Incident.user_id == user.id)
    elif user.role == "guardian":
        query = (
            db.query(Incident)
            .join(Alert, Alert.incident_id == Incident.id)
            .filter(Alert.recipient_id == user.id)
            .distinct()
        )
    else:
        query = db.query(Incident)
    rows = query.order_by(Incident.id.desc()).limit(100).all()
    now = utcnow()
    return {"incidents": [incident_public(i, user, now=now) for i in rows]}


@router.get("/incidents/{incident_id}")
def get_incident(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    incident = get_readable_incident(incident_id, user, db)
    return {"incident": incident_public(incident, user)}


@router.get("/incidents/{incident_id}/report")
def incident_report(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """User-controlled chronology for authorized review. Not a legal determination."""
    incident = get_readable_incident(incident_id, user, db)
    alerts = sorted(incident.alerts, key=lambda a: a.id)
    evidence_items = (
        db.query(Evidence).filter(Evidence.incident_id == incident.id).order_by(Evidence.id.asc()).all()
    )
    verification = verify_incident_evidence(db, incident.id)

    events: list[dict] = [
        {
            "at": iso(incident.created_at),
            "type": "triggered",
            "label": f"Incident opened ({incident.trigger_type}). {incident.grace_seconds}s safety countdown started; no alert sent yet.",
        }
    ]
    if incident.cancelled_at is not None:
        events.append({"at": iso(incident.cancelled_at), "type": "cancelled", "label": "User cancelled during the safety countdown (false alarm). No alert was sent."})
    if incident.activated_at is not None:
        events.append({"at": iso(incident.activated_at), "type": "activated", "label": "Safety countdown ended. Minimal alert was sent to explicitly authorized recipients."})
    for alert in alerts:
        recipient_name = alert.recipient.name if alert.recipient else f"Recipient {alert.recipient_id}"
        events.append({"at": iso(alert.sent_at), "type": "alert_sent", "label": f"Alert sent to authorized recipient {recipient_name}."})
        if alert.delivered_at is not None:
            events.append({"at": iso(alert.delivered_at), "type": "alert_delivered", "label": f"{recipient_name} acknowledged delivery of the alert."})
    for item in evidence_items:
        events.append(
            {
                "at": iso(item.captured_at),
                "type": "evidence_added",
                "label": f"Evidence added: {item.kind} '{item.original_name}' (consent confirmed).",
            }
        )
    if incident.resolved_at is not None:
        note = f" Note: {incident.resolution_note}" if incident.resolution_note else ""
        events.append({"at": iso(incident.resolved_at), "type": "resolved", "label": f"Incident resolved.{note}"})
    events.sort(
        key=lambda e: (
            e["at"] or "",
            {"triggered": 0, "evidence_added": 1, "activated": 2, "alert_sent": 3, "alert_delivered": 4, "resolved": 5, "cancelled": 6}.get(e["type"], 7),
        )
    )

    evidence_ids = [e.id for e in evidence_items]
    audit_query = db.query(AuditLog)
    if evidence_ids:
        from sqlalchemy import and_, or_

        audit_query = audit_query.filter(
            or_(
                and_(AuditLog.entity_type == "incident", AuditLog.entity_id == incident.id),
                and_(AuditLog.entity_type == "evidence", AuditLog.entity_id.in_(evidence_ids)),
            )
        )
    else:
        audit_query = audit_query.filter(AuditLog.entity_type == "incident", AuditLog.entity_id == incident.id)
    audit_rows = audit_query.order_by(AuditLog.id.asc()).limit(200).all()

    audit.log(db, user.id, "report.viewed", "incident", incident.id, {"viewer_role": user.role})
    db.commit()

    return {
        "generated_at": iso(utcnow()),
        "incident": incident_public(incident, user),
        "chronology": events,
        "alerts": [alert_public(a) for a in alerts],
        "evidence": [evidence_public(e) for e in evidence_items],
        "integrity": verification,
        "audit_trail": [audit.serialize(a) for a in audit_rows],
        "disclaimer": DISCLAIMER,
    }

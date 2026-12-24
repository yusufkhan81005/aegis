"""JSON shapes returned by the API (kept explicit so nothing leaks by accident)."""
from datetime import timedelta

from ..models import Alert, Evidence, Incident, Journey, User, iso, utcnow


def user_public(user: User) -> dict:
    return {"id": user.id, "email": user.email, "name": user.name, "role": user.role}


def journey_public(journey: Journey, now=None) -> dict:
    now = now or utcnow()
    due = journey.last_checkin_at + timedelta(seconds=journey.checkin_interval_seconds)
    active = journey.status == "active"
    seconds_until_due = (due - now).total_seconds() if active else None
    data = {
        "id": journey.id,
        "user_id": journey.user_id,
        "name": journey.name,
        "status": journey.status,
        "planned_route": journey.planned_route or [],
        "checkin_interval_seconds": journey.checkin_interval_seconds,
        "started_at": iso(journey.started_at),
        "last_checkin_at": iso(journey.last_checkin_at),
        "ended_at": iso(journey.ended_at),
        "next_checkin_due_at": iso(due) if active else None,
        "seconds_until_due": round(seconds_until_due, 1) if seconds_until_due is not None else None,
        "checkin_overdue": bool(active and seconds_until_due is not None and seconds_until_due < 0),
        "overdue_seconds": round(max(0.0, -seconds_until_due), 1) if active and seconds_until_due is not None else 0.0,
    }
    return data


def alert_public(alert: Alert) -> dict:
    recipient = alert.recipient
    return {
        "id": alert.id,
        "incident_id": alert.incident_id,
        "recipient_id": alert.recipient_id,
        "recipient_name": recipient.name if recipient else None,
        "status": alert.status,
        "sent_at": iso(alert.sent_at),
        "delivered_at": iso(alert.delivered_at),
        "created_at": iso(alert.created_at),
    }


def evidence_public(item: Evidence) -> dict:
    return {
        "id": item.id,
        "incident_id": item.incident_id,
        "kind": item.kind,
        "original_name": item.original_name,
        "description": item.description,
        "content_type": item.content_type,
        "size_bytes": item.size_bytes,
        "sha256_client": item.sha256_client,
        "sha256_server": item.sha256_server,
        "previous_hash": item.previous_hash,
        "chain_hash": item.chain_hash,
        "captured_at": iso(item.captured_at),
        "consent_confirmed": item.consent_confirmed,
        "created_at": iso(item.created_at),
    }


def incident_public(incident: Incident, viewer: User, evidence_count: int | None = None, now=None) -> dict:
    now = now or utcnow()
    is_owner = incident.user_id == viewer.id
    alerts = sorted(incident.alerts, key=lambda a: a.id)
    is_recipient = any(a.recipient_id == viewer.id for a in alerts)
    grace_remaining = 0.0
    if incident.status == "grace":
        grace_remaining = max(0.0, (incident.expires_at - now).total_seconds())
    return {
        "id": incident.id,
        "user_id": incident.user_id,
        "user_name": incident.user.name if incident.user else None,
        "journey_id": incident.journey_id,
        "trigger_type": incident.trigger_type,
        "status": incident.status,
        "grace_seconds": incident.grace_seconds,
        "expires_at": iso(incident.expires_at),
        "grace_remaining_seconds": round(grace_remaining, 1),
        "activated_at": iso(incident.activated_at),
        "cancelled_at": iso(incident.cancelled_at),
        "resolved_at": iso(incident.resolved_at),
        "acknowledged_at": iso(incident.acknowledged_at),
        "resolution_note": incident.resolution_note,
        "risk_score": incident.risk_score,
        "risk_level": incident.risk_level,
        "risk_factors": incident.risk_factors,
        "risk_summary": incident.risk_summary,
        "signals": incident.signals,
        "location_lat": incident.location_lat,
        "location_lng": incident.location_lng,
        "created_at": iso(incident.created_at),
        "updated_at": iso(incident.updated_at),
        "alerts": [alert_public(a) for a in alerts],
        "evidence_count": evidence_count if evidence_count is not None else len(incident.evidence),
        "viewer": {"id": viewer.id, "role": viewer.role, "is_owner": is_owner, "is_recipient": is_recipient},
    }

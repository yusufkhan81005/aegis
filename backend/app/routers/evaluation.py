import json
from collections import Counter
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..ml.evaluate import load_evaluation
from ..ml.train import BACKEND_DIR
from ..models import Alert, AuditLog, Evidence, Incident, iso

router = APIRouter(prefix="/evaluation", tags=["evaluation"])

TEST_RESULTS_PATH = BACKEND_DIR / "data" / "test_results.json"


@router.get("/summary")
def evaluation_summary(db: Session = Depends(get_db), user=Depends(get_current_user)):
    """Aggregate, non-sensitive metrics for the evaluation dashboard."""
    evaluation = load_evaluation()

    incidents = db.query(Incident).all()
    status_counts = Counter(i.status for i in incidents)
    alerts = db.query(Alert).all()
    delivered = sum(1 for a in alerts if a.status == "delivered")

    def audit_count(action: str) -> int:
        return db.query(AuditLog).filter(AuditLog.action == action).count()

    verifications = db.query(AuditLog).filter(AuditLog.action == "evidence.verified").all()
    verified_ok = sum(1 for v in verifications if (v.detail or {}).get("valid") is True)
    verified_fail = sum(1 for v in verifications if (v.detail or {}).get("valid") is False)

    test_results = None
    if TEST_RESULTS_PATH.exists():
        try:
            test_results = json.loads(TEST_RESULTS_PATH.read_text(encoding="utf-8"))
        except (ValueError, OSError):
            test_results = None

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "model_evaluation": evaluation,
        "system_metrics": {
            "incidents_total": len(incidents),
            "incidents_by_status": dict(status_counts),
            "alerts_total": len(alerts),
            "alerts_delivered": delivered,
            "evidence_items_total": db.query(Evidence).count(),
            "integrity_checks_recorded": len(verifications),
            "integrity_checks_passed": verified_ok,
            "integrity_checks_failed_as_expected": verified_fail,
            "tamper_simulations": audit_count("evidence.tamper_simulated"),
            "access_denials_logged": audit_count("access.denied"),
            "false_alarms_cancelled": status_counts.get("cancelled", 0),
            "last_incident_at": iso(incidents[-1].created_at) if incidents else None,
        },
        "automated_tests": test_results,
    }

from fastapi import APIRouter, Depends

from ..deps import get_current_user
from ..schemas import Signals
from ..services import risk

router = APIRouter(prefix="/risk", tags=["risk"])


@router.post("/preview")
def preview_risk(payload: Signals, user=Depends(get_current_user)):
    """Preview the contextual risk score for signals that are not stored or shared."""
    signals = payload.model_dump()
    return {
        "assessment": risk.assess(signals),
        "signals": signals,
        "stored": False,
        "note": "Preview only. Nothing is saved or sent to anyone.",
    }

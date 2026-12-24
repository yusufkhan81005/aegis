from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import Journey, User, utcnow
from ..schemas import JourneyCreate
from ..services import audit
from ..services.serializers import journey_public

router = APIRouter(prefix="/journeys", tags=["journeys"])


def get_owned_journey(db: Session, journey_id: int, user: User) -> Journey:
    journey = db.get(Journey, journey_id)
    if journey is None:
        raise HTTPException(status_code=404, detail="Journey not found")
    if journey.user_id != user.id:
        audit.log(db, user.id, "access.denied", "journey", journey_id, {"reason": "not journey owner"})
        db.commit()
        raise HTTPException(status_code=403, detail="You can only access your own journeys")
    return journey


@router.post("", status_code=status.HTTP_201_CREATED)
def create_journey(payload: JourneyCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role != "user":
        raise HTTPException(status_code=403, detail="Only a safety user account can start a journey")
    now = utcnow()
    journey = Journey(
        user_id=user.id,
        name=payload.name.strip(),
        planned_route=payload.planned_route,
        checkin_interval_seconds=payload.checkin_interval_seconds,
        started_at=now,
        last_checkin_at=now,
    )
    db.add(journey)
    db.flush()
    audit.log(db, user.id, "journey.started", "journey", journey.id, {"name": journey.name})
    db.commit()
    db.refresh(journey)
    return journey_public(journey, now)


@router.get("")
def list_journeys(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    now = utcnow()
    rows = (
        db.query(Journey)
        .filter(Journey.user_id == user.id)
        .order_by(Journey.status.asc(), Journey.id.desc())
        .limit(30)
        .all()
    )
    return [journey_public(j, now) for j in rows]


@router.get("/{journey_id}")
def get_journey(journey_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return journey_public(get_owned_journey(db, journey_id, user))


@router.post("/{journey_id}/checkin")
def checkin(journey_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    journey = get_owned_journey(db, journey_id, user)
    if journey.status != "active":
        raise HTTPException(status_code=409, detail="Journey has already ended")
    now = utcnow()
    journey.last_checkin_at = now
    audit.log(db, user.id, "journey.checkin", "journey", journey.id)
    db.commit()
    db.refresh(journey)
    return journey_public(journey, now)


@router.post("/{journey_id}/end")
def end_journey(journey_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    journey = get_owned_journey(db, journey_id, user)
    if journey.status != "completed":
        journey.status = "completed"
        journey.ended_at = utcnow()
        audit.log(db, user.id, "journey.ended", "journey", journey.id)
        db.commit()
        db.refresh(journey)
    return journey_public(journey)

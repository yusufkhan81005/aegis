from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import get_current_user
from ..models import User
from ..schemas import LoginRequest
from ..security import create_access_token, verify_password
from ..services import audit
from ..services.serializers import user_public

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        audit.log(db, user.id if user else None, "auth.login_failed", "user", user.id if user else None, {"email": email})
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect email or password")
    audit.log(db, user.id, "auth.login", "user", user.id)
    db.commit()
    return {
        "access_token": create_access_token(user.id, user.role),
        "token_type": "bearer",
        "user": user_public(user),
    }


@router.get("/me")
def me(user: User = Depends(get_current_user)):
    return user_public(user)


@router.get("/demo-accounts")
def demo_accounts(db: Session = Depends(get_db)):
    """Only available when DEMO_MODE=true. Lists fictional seeded accounts for one-click login."""
    settings = get_settings()
    if not settings.demo_mode:
        raise HTTPException(status_code=404, detail="Not available")
    users = db.query(User).order_by(User.id.asc()).limit(12).all()
    return {"accounts": [user_public(u) for u in users], "note": "Fictional demo accounts only."}

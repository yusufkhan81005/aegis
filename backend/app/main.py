from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .database import SessionLocal, init_db
from .routers import auth, evaluation, evidence, incidents, journeys, risk
from .seed import ensure_demo_data

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if settings.demo_mode and settings.seed_on_startup:
        db = SessionLocal()
        try:
            ensure_demo_data(db)
        finally:
            db.close()
    try:
        from .services import risk

        risk.get_model()
    except Exception as exc:  # pragma: no cover - model loads lazily if this fails
        print(f"Risk model warm-up skipped: {exc}")
    yield


app = FastAPI(
    title=settings.app_name,
    description="Aegis - privacy-preserving personal safety, contextual risk and evidence integrity (hackathon prototype).",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

api = APIRouter(prefix="/api")


@api.get("/health")
def health():
    return {"status": "ok", "service": settings.app_name, "demo_mode": settings.demo_mode}


api.include_router(auth.router)
api.include_router(journeys.router)
api.include_router(incidents.router)
api.include_router(evidence.router)
api.include_router(risk.router)
api.include_router(evaluation.router)
app.include_router(api)

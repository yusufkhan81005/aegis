from typing import Literal

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    email: str
    password: str


class JourneyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    planned_route: list[list[float]] = Field(default_factory=list)
    checkin_interval_seconds: int = Field(default=300, ge=10, le=86400)


class Signals(BaseModel):
    manual_trigger: bool = False
    overdue_minutes: float = Field(default=0, ge=0, le=1440)
    missed_checkins: int = Field(default=0, ge=0, le=50)
    inactivity_minutes: float = Field(default=0, ge=0, le=1440)
    route_deviation_meters: float = Field(default=0, ge=0, le=100000)
    night: bool = False


class IncidentTrigger(BaseModel):
    journey_id: int | None = None
    trigger_type: Literal["manual_discreet", "manual_open", "auto_checkin", "route_anomaly"] = "manual_discreet"
    client_event_id: str | None = Field(default=None, max_length=80)
    grace_seconds: int | None = Field(default=None, ge=0, le=120)
    location_lat: float | None = Field(default=None, ge=-90, le=90)
    location_lng: float | None = Field(default=None, ge=-180, le=180)
    signals: Signals = Field(default_factory=Signals)


class ResolveRequest(BaseModel):
    note: str | None = Field(default=None, max_length=500)

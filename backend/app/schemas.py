from datetime import datetime

from pydantic import BaseModel, Field


class ScriptUpdateCron(BaseModel):
    cron: str = Field(min_length=5, max_length=100)


class ScriptToggleRequest(BaseModel):
    is_paused: bool


class ScriptMonitorTargetsUpdate(BaseModel):
    targets: list[str] = Field(min_length=1)


class ScriptLogResponse(BaseModel):
    id: int
    level: str
    run_type: str
    message: str
    created_at: datetime

    model_config = {"from_attributes": True}


class ScriptResponse(BaseModel):
    id: int
    name: str
    filename: str
    description: str
    monitor_targets: list[str] = Field(default_factory=list)
    cron: str
    is_paused: bool
    last_run_at: datetime | None
    last_status: str | None
    last_exit_code: int | None
    recent_logs: list[ScriptLogResponse] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class MessageResponse(BaseModel):
    message: str

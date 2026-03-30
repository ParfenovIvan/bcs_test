from contextlib import asynccontextmanager
import json

from apscheduler.triggers.cron import CronTrigger
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import desc, inspect, select, text
from .config import settings
from .db import Base, SessionLocal, engine
from .models import Script, ScriptLog
from .schemas import (
    MessageResponse,
    ScriptLogResponse,
    ScriptMonitorTargetsUpdate,
    ScriptResponse,
    ScriptToggleRequest,
    ScriptUpdateCron,
)
from .scheduler import scheduler_service


DEFAULT_MONITOR_TARGETS = [
    "https://www.google.com",
    "https://www.python.org",
    "https://stackoverflow.com",
]

DEFAULT_SSL_TARGETS = [
    "google.com",
    "python.org",
    "stackoverflow.com",
]


DEFAULT_SCRIPTS = [
    {
        "name": "Availability Monitor",
        "filename": "availability_monitor.py",
        "description": "Every run checks three domains and writes their HTTP status codes to the log.",
        "monitor_targets": json.dumps(DEFAULT_MONITOR_TARGETS),
        "cron": "*/1 * * * *",
    },
    {
        "name": "System Snapshot",
        "filename": "system_snapshot.py",
        "description": "Collects CPU, memory and disk usage metrics from the server.",
        "monitor_targets": None,
        "cron": "*/2 * * * *",
    },
    {
        "name": "SSL Expiry Check",
        "filename": "ssl_expiry_check.py",
        "description": "Checks SSL certificate expiration dates for several domains.",
        "monitor_targets": json.dumps(DEFAULT_SSL_TARGETS),
        "cron": "*/10 * * * *",
    },
]


def ensure_schema() -> None:
    inspector = inspect(engine)
    script_columns = {column["name"] for column in inspector.get_columns("scripts")}
    if "monitor_targets" not in script_columns:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE scripts ADD COLUMN monitor_targets TEXT"))


def parse_monitor_targets(raw: str | None) -> list[str]:
    if not raw:
        return []

    try:
        value = json.loads(raw)
    except json.JSONDecodeError:
        return []

    if not isinstance(value, list):
        return []

    return [str(item).strip() for item in value if str(item).strip()]


def seed_scripts() -> None:
    with SessionLocal() as session:
        scripts = session.execute(select(Script)).scalars().all()

        for script in scripts:
            if script.filename == "file_heartbeat.py":
                script.name = "SSL Expiry Check"
                script.filename = "ssl_expiry_check.py"
                script.description = "Checks SSL certificate expiration dates for several domains."
                if script.cron == "*/5 * * * *":
                    script.cron = "*/10 * * * *"
            if script.filename == "availability_monitor.py" and not script.monitor_targets:
                script.monitor_targets = json.dumps(DEFAULT_MONITOR_TARGETS)
            if script.filename == "ssl_expiry_check.py" and not script.monitor_targets:
                script.monitor_targets = json.dumps(DEFAULT_SSL_TARGETS)

        session.commit()

        existing = {script.filename for script in session.execute(select(Script)).scalars().all()}
        for item in DEFAULT_SCRIPTS:
            if item["filename"] in existing:
                continue
            session.add(Script(**item))
        session.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    ensure_schema()
    seed_scripts()
    scheduler_service.start()
    try:
        yield
    finally:
        scheduler_service.shutdown()


app = FastAPI(title="Script Control Service", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/scripts", response_model=list[ScriptResponse])
def list_scripts() -> list[ScriptResponse]:
    with SessionLocal() as session:
        scripts = (
            session.execute(
                select(Script)
                .order_by(Script.id.asc())
            )
            .scalars()
            .all()
        )

        result: list[ScriptResponse] = []
        for script in scripts:
            recent_logs = (
                session.execute(
                    select(ScriptLog)
                    .where(ScriptLog.script_id == script.id)
                    .order_by(desc(ScriptLog.created_at))
                    .limit(10)
                )
                .scalars()
                .all()
            )
            result.append(
                ScriptResponse(
                    id=script.id,
                    name=script.name,
                    filename=script.filename,
                    description=script.description,
                    monitor_targets=parse_monitor_targets(script.monitor_targets),
                    cron=script.cron,
                    is_paused=script.is_paused,
                    last_run_at=script.last_run_at,
                    last_status=script.last_status,
                    last_exit_code=script.last_exit_code,
                    recent_logs=[ScriptLogResponse.model_validate(log) for log in recent_logs],
                )
            )
        return result


@app.get("/api/scripts/{script_id}/logs", response_model=list[ScriptLogResponse])
def get_script_logs(script_id: int, limit: int = 30) -> list[ScriptLogResponse]:
    with SessionLocal() as session:
        script = session.get(Script, script_id)
        if script is None:
            raise HTTPException(status_code=404, detail="Script not found")

        logs = (
            session.execute(
                select(ScriptLog)
                .where(ScriptLog.script_id == script_id)
                .order_by(desc(ScriptLog.created_at))
                .limit(min(max(limit, 1), 100))
            )
            .scalars()
            .all()
        )
        return [ScriptLogResponse.model_validate(log) for log in logs]


@app.patch("/api/scripts/{script_id}/cron", response_model=ScriptResponse)
def update_script_cron(script_id: int, payload: ScriptUpdateCron) -> ScriptResponse:
    try:
        CronTrigger.from_crontab(payload.cron, timezone=settings.app_timezone)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid cron expression: {exc}") from exc

    with SessionLocal() as session:
        script = session.get(Script, script_id)
        if script is None:
            raise HTTPException(status_code=404, detail="Script not found")

        script.cron = payload.cron
        session.commit()
        session.refresh(script)
        scheduler_service.reload_jobs()
        return ScriptResponse(
            id=script.id,
            name=script.name,
            filename=script.filename,
            description=script.description,
            monitor_targets=parse_monitor_targets(script.monitor_targets),
            cron=script.cron,
            is_paused=script.is_paused,
            last_run_at=script.last_run_at,
            last_status=script.last_status,
            last_exit_code=script.last_exit_code,
            recent_logs=[],
        )


@app.post("/api/scripts/{script_id}/toggle", response_model=ScriptResponse)
def toggle_script(script_id: int, payload: ScriptToggleRequest) -> ScriptResponse:
    with SessionLocal() as session:
        script = session.get(Script, script_id)
        if script is None:
            raise HTTPException(status_code=404, detail="Script not found")

        script.is_paused = payload.is_paused
        session.commit()
        session.refresh(script)
        scheduler_service.reload_jobs()
        return ScriptResponse(
            id=script.id,
            name=script.name,
            filename=script.filename,
            description=script.description,
            monitor_targets=parse_monitor_targets(script.monitor_targets),
            cron=script.cron,
            is_paused=script.is_paused,
            last_run_at=script.last_run_at,
            last_status=script.last_status,
            last_exit_code=script.last_exit_code,
            recent_logs=[],
        )


@app.post("/api/scripts/{script_id}/run", response_model=MessageResponse)
def run_script_now(script_id: int) -> MessageResponse:
    with SessionLocal() as session:
        script = session.get(Script, script_id)
        if script is None:
            raise HTTPException(status_code=404, detail="Script not found")

    scheduler_service.run_script_async(script_id, run_type="manual")
    return MessageResponse(message="Script execution started")


@app.patch("/api/scripts/{script_id}/targets", response_model=ScriptResponse)
def update_script_targets(script_id: int, payload: ScriptMonitorTargetsUpdate) -> ScriptResponse:
    cleaned = [item.strip() for item in payload.targets if item.strip()]
    if not cleaned:
        raise HTTPException(status_code=400, detail="Targets list must contain at least one site")

    with SessionLocal() as session:
        script = session.get(Script, script_id)
        if script is None:
            raise HTTPException(status_code=404, detail="Script not found")
        if script.filename not in {"availability_monitor.py", "ssl_expiry_check.py"}:
            raise HTTPException(status_code=400, detail="Targets can be updated only for monitor scripts")

        script.monitor_targets = json.dumps(cleaned)
        session.commit()
        session.refresh(script)

        return ScriptResponse(
            id=script.id,
            name=script.name,
            filename=script.filename,
            description=script.description,
            monitor_targets=parse_monitor_targets(script.monitor_targets),
            cron=script.cron,
            is_paused=script.is_paused,
            last_run_at=script.last_run_at,
            last_status=script.last_status,
            last_exit_code=script.last_exit_code,
            recent_logs=[],
        )

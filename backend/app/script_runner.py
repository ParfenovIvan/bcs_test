import subprocess
import sys
from datetime import datetime, timezone
import os
from pathlib import Path

from sqlalchemy.orm import Session

from .models import Script, ScriptLog


SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"


def append_log(session: Session, script_id: int, message: str, level: str = "INFO", run_type: str = "manual") -> None:
    session.add(
        ScriptLog(
            script_id=script_id,
            level=level,
            run_type=run_type,
            message=message,
        )
    )


def run_script(session: Session, script: Script, run_type: str) -> None:
    script_path = SCRIPTS_DIR / script.filename
    if not script_path.exists():
        script.last_run_at = datetime.now(timezone.utc)
        script.last_status = "missing"
        script.last_exit_code = -1
        append_log(session, script.id, f"Script file not found: {script_path}", level="ERROR", run_type=run_type)
        session.commit()
        return

    append_log(session, script.id, f"Starting {script.filename}", run_type=run_type)
    session.commit()

    try:
        env = os.environ.copy()
        if script.monitor_targets:
            env["MONITOR_DOMAINS"] = script.monitor_targets

        completed = subprocess.run(
            [sys.executable, str(script_path)],
            capture_output=True,
            text=True,
            timeout=50,
            check=False,
            env=env,
        )

        stdout = completed.stdout.strip()
        stderr = completed.stderr.strip()

        if stdout:
            for line in stdout.splitlines():
                append_log(session, script.id, line[:4000], level="INFO", run_type=run_type)

        if stderr:
            for line in stderr.splitlines():
                append_log(session, script.id, line[:4000], level="ERROR", run_type=run_type)

        script.last_run_at = datetime.now(timezone.utc)
        script.last_exit_code = completed.returncode
        script.last_status = "success" if completed.returncode == 0 else "failed"
        append_log(
            session,
            script.id,
            f"Finished with exit code {completed.returncode}",
            level="INFO" if completed.returncode == 0 else "ERROR",
            run_type=run_type,
        )
    except subprocess.TimeoutExpired:
        script.last_run_at = datetime.now(timezone.utc)
        script.last_exit_code = 124
        script.last_status = "timeout"
        append_log(session, script.id, "Script timed out after 50 seconds", level="ERROR", run_type=run_type)

    session.commit()

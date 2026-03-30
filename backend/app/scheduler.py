import threading

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy import select

from .config import settings
from .db import SessionLocal
from .models import Script
from .script_runner import run_script


class SchedulerService:
    def __init__(self) -> None:
        self.scheduler = BackgroundScheduler(timezone=settings.app_timezone)

    def start(self) -> None:
        if not self.scheduler.running:
            self.scheduler.start()
        self.reload_jobs()

    def shutdown(self) -> None:
        if self.scheduler.running:
            self.scheduler.shutdown(wait=False)

    def reload_jobs(self) -> None:
        self.scheduler.remove_all_jobs()

        with SessionLocal() as session:
            scripts = session.execute(select(Script)).scalars().all()
            for script in scripts:
                if script.is_paused:
                    continue
                self.scheduler.add_job(
                    self._execute_scheduled_script,
                    trigger=CronTrigger.from_crontab(script.cron, timezone=settings.app_timezone),
                    id=f"script-{script.id}",
                    replace_existing=True,
                    max_instances=1,
                    args=[script.id],
                )

    def run_script_async(self, script_id: int, run_type: str = "manual") -> None:
        thread = threading.Thread(target=self._execute_script_in_thread, args=(script_id, run_type), daemon=True)
        thread.start()

    def _execute_scheduled_script(self, script_id: int) -> None:
        self._execute_script_in_thread(script_id, "scheduled")

    @staticmethod
    def _execute_script_in_thread(script_id: int, run_type: str) -> None:
        with SessionLocal() as session:
            script = session.get(Script, script_id)
            if script is None or (run_type == "scheduled" and script.is_paused):
                return
            run_script(session, script, run_type)


scheduler_service = SchedulerService()

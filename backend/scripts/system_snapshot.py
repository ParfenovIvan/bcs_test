from datetime import datetime, timezone

import psutil


def main() -> None:
    now = datetime.now(timezone.utc).isoformat()
    cpu = psutil.cpu_percent(interval=1)
    memory = psutil.virtual_memory()
    disk = psutil.disk_usage("/")

    print(f"[{now}] System snapshot collected")
    print(f"CPU usage: {cpu}%")
    print(f"Memory usage: {memory.percent}% ({memory.used // (1024 ** 2)} MB used)")
    print(f"Disk usage: {disk.percent}% ({disk.used // (1024 ** 3)} GB used)")


if __name__ == "__main__":
    main()

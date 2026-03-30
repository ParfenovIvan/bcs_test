from datetime import datetime, timezone
from pathlib import Path


def main() -> None:
    now = datetime.now(timezone.utc).isoformat()
    root = Path("/app")
    py_files = sorted(root.rglob("*.py"))

    print(f"[{now}] File heartbeat created")
    print(f"Python files found: {len(py_files)}")
    for path in py_files[:5]:
        print(f"Tracked file: {path.relative_to(root)}")


if __name__ == "__main__":
    main()

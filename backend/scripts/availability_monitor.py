import json
import os
from datetime import datetime, timezone

import requests


DEFAULT_DOMAINS = [
    "https://www.google.com",
    "https://www.python.org",
    "https://stackoverflow.com",
]


def load_domains() -> list[str]:
    raw = os.getenv("MONITOR_DOMAINS", "").strip()
    if not raw:
        return DEFAULT_DOMAINS

    try:
        domains = json.loads(raw)
    except json.JSONDecodeError:
        return DEFAULT_DOMAINS

    if not isinstance(domains, list):
        return DEFAULT_DOMAINS

    cleaned = [str(domain).strip() for domain in domains if str(domain).strip()]
    return cleaned or DEFAULT_DOMAINS


def main() -> None:
    started_at = datetime.now(timezone.utc).isoformat()
    domains = load_domains()
    print(f"[{started_at}] Availability monitor started")

    for domain in domains:
        try:
            response = requests.get(domain, timeout=10)
            print(f"{domain} -> {response.status_code}")
        except requests.RequestException as exc:
            print(f"{domain} -> ERROR: {exc}")

    print("Availability monitor finished")


if __name__ == "__main__":
    main()

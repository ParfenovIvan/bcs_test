import json
import os
import socket
import ssl
from datetime import UTC, datetime


DEFAULT_DOMAINS = [
    "google.com",
    "python.org",
    "stackoverflow.com",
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


def get_certificate_expiry(domain: str) -> datetime:
    context = ssl.create_default_context()
    with socket.create_connection((domain, 443), timeout=10) as sock:
        with context.wrap_socket(sock, server_hostname=domain) as secure_sock:
            certificate = secure_sock.getpeercert()

    expires_at = certificate["notAfter"]
    return datetime.strptime(expires_at, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=UTC)


def main() -> None:
    now = datetime.now(UTC)
    domains = load_domains()
    print(f"[{now.isoformat()}] SSL expiry check started")

    for domain in domains:
        try:
            expires_at = get_certificate_expiry(domain)
            remaining_days = (expires_at - now).days
            print(f"{domain} -> certificate valid until {expires_at.isoformat()} ({remaining_days} days left)")
        except Exception as exc:
            print(f"{domain} -> ERROR: {exc}")

    print("SSL expiry check finished")


if __name__ == "__main__":
    main()

"""One Windows-user setting for all RGHS backend profiles."""
import json
import os
import re
from pathlib import Path
from urllib.parse import quote

FILE = Path(os.getenv("RGHS_DATA", Path(__file__).resolve().parent / "data")).resolve() / "proxy.dpapi"


def proxy_url(host, port, username="", password=""):
    if not re.fullmatch(r"[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*", host):
        raise ValueError("Enter a hostname or IPv4 address without a scheme or port.")
    if not re.fullmatch(r"[0-9]{1,5}", str(port)) or not 1 <= int(port) <= 65535:
        raise ValueError("Enter a port from 1 to 65535.")
    if ":" in username or (password and not username):
        raise ValueError("Provide a username without a colon.")
    auth = f"{quote(username, safe='')}:{quote(password, safe='')}@" if username else ""
    return f"http://{auth}{host}:{int(port)}"


def load():
    try:
        raw = FILE.read_bytes()
    except FileNotFoundError:
        return None
    import win32crypt
    settings = json.loads(win32crypt.CryptUnprotectData(raw, None, None, None, 1)[1])
    proxy_url(**settings)
    return settings


def save(settings):
    if settings is None:
        FILE.unlink(missing_ok=True)
        return
    proxy_url(**settings)
    import win32crypt
    encrypted = win32crypt.CryptProtectData(json.dumps(settings).encode(), "RGHS proxy", None, None, None, 1)
    FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = FILE.with_suffix(".tmp")
    tmp.write_bytes(encrypted)
    tmp.replace(FILE)


def chatgpt_proxies():
    """Scope the saved proxy to individual OpenAI HTTPS requests."""
    settings = load()
    return {"https": proxy_url(**settings)} if settings is not None else {}

"""
SkyLink Sentinel — Windows Desktop Application Launcher.

Serves the static Next.js dashboard and FastAPI backend over a single local
port and opens a native Edge WebView2 window via pywebview.
"""

import argparse
import ctypes
import mimetypes
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path
from typing import Optional

from starlette.responses import FileResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send


def _resource_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(getattr(sys, "_MEIPASS"))
    return Path(__file__).resolve().parent.parent


def _set_windows_app_id() -> None:
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("SkyLink.Sentinel.Desktop.2.0")
    except Exception:
        pass


def _get_windows_special_folder(csidl: int) -> Optional[Path]:
    if sys.platform != "win32":
        return None
    try:
        buf = ctypes.create_unicode_buffer(260)
        res = ctypes.windll.shell32.SHGetFolderPathW(0, csidl, 0, 0, buf)
        if res == 0 and buf.value:
            return Path(buf.value)
    except Exception:
        return None
    return None


def _ensure_windows_shortcuts(data_dir: Path) -> None:
    """Create Desktop and Start Menu shortcuts with the bundled app icon on first launch."""
    if sys.platform != "win32" or not getattr(sys, "frozen", False):
        return
    exe_path = str(Path(sys.executable).resolve())
    marker = data_dir / "shortcut_target.txt"
    try:
        recorded = marker.read_text(encoding="utf-8").strip() if marker.is_file() else ""
    except Exception:
        recorded = ""

    desktop_dir = _get_windows_special_folder(0x0010)  # CSIDL_DESKTOPDIRECTORY
    programs_dir = _get_windows_special_folder(0x0002)  # CSIDL_PROGRAMS
    targets = []
    if desktop_dir and desktop_dir.is_dir():
        targets.append(desktop_dir / "SkyLink Sentinel.lnk")
    if programs_dir and programs_dir.is_dir():
        targets.append(programs_dir / "SkyLink Sentinel.lnk")
    if not targets:
        return

    # Respect user deletion if they already ran this exact exe path once
    if recorded == exe_path:
        return

    def _ps_quote(val: str) -> str:
        return val.replace("'", "''")

    lines = ["$ws = New-Object -ComObject WScript.Shell"]
    exe_q = _ps_quote(exe_path)
    dir_q = _ps_quote(str(Path(exe_path).parent))
    for lnk in targets:
        lnk_q = _ps_quote(str(lnk))
        lines.extend(
            [
                f"$sc = $ws.CreateShortcut('{lnk_q}')",
                f"$sc.TargetPath = '{exe_q}'",
                f"$sc.WorkingDirectory = '{dir_q}'",
                f"$sc.IconLocation = '{exe_q},0'",
                "$sc.Description = 'SkyLink Sentinel — Satellite Ground Station Reliability Platform'",
                "$sc.Save()",
            ]
        )
    ps_script = "; ".join(lines)
    try:
        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        subprocess.run(
            ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_script],
            check=False,
            timeout=8,
            creationflags=creation_flags,
        )
        marker.write_text(exe_path, encoding="utf-8")
    except Exception:
        pass


def _find_free_port(preferred: int = 18765) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", preferred))
            return preferred
        except OSError:
            s.bind(("127.0.0.1", 0))
            return int(s.getsockname()[1])


def _resolve_static_file(static_dir: Path, raw_path: str) -> Optional[Path]:
    clean = raw_path.split("?", 1)[0].lstrip("/")
    if not clean:
        candidate = static_dir / "index.html"
        return candidate if candidate.is_file() else None

    # Prevent directory traversal outside static_dir
    base = static_dir.resolve()
    direct = (static_dir / clean).resolve()
    if not str(direct).startswith(str(base)):
        return None

    if direct.is_file():
        return direct
    html_file = (static_dir / f"{clean.rstrip('/')}.html").resolve()
    if str(html_file).startswith(str(base)) and html_file.is_file():
        return html_file
    nested_index = (static_dir / clean / "index.html").resolve()
    if str(nested_index).startswith(str(base)) and nested_index.is_file():
        return nested_index
    return None


class DesktopASGI:
    """Route /api/*, /ws/*, and OpenAPI docs to FastAPI; serve Next.js static export for UI routes."""

    def __init__(self, api_app: ASGIApp, static_dir: Path) -> None:
        self.api_app = api_app
        self.static_dir = static_dir

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        scope_type = scope.get("type")
        path = scope.get("path", "/")

        if scope_type == "websocket" or path.startswith(("/api/", "/docs", "/openapi.json", "/redoc")):
            await self.api_app(scope, receive, send)
            return

        if scope_type == "lifespan":
            await self.api_app(scope, receive, send)
            return

        if scope_type == "http" and scope.get("method", "GET") in ("GET", "HEAD"):
            target = _resolve_static_file(self.static_dir, path)
            if target is not None:
                media_type, _ = mimetypes.guess_type(str(target))
                resp = FileResponse(str(target), media_type=media_type or "application/octet-stream")
                await resp(scope, receive, send)
                return

        if scope_type == "http":
            not_found = self.static_dir / "404.html"
            if not_found.is_file():
                resp = FileResponse(str(not_found), status_code=404, media_type="text/html")
            else:
                resp = Response("Not Found", status_code=404)
            await resp(scope, receive, send)


def _wait_for_server(base_url: str, timeout_sec: float = 20.0) -> bool:
    deadline = time.monotonic() + timeout_sec
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{base_url}/api/auth/status", timeout=1.5) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.25)
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description="SkyLink Sentinel Desktop App")
    parser.add_argument("--port", type=int, default=0, help="Local port to bind (0 = auto)")
    parser.add_argument(
        "--smoke-test",
        action="store_true",
        help="Start server, verify UI + API endpoints return 200, and exit",
    )
    args = parser.parse_args()

    root = _resource_root()
    backend_dir = root / "backend"
    static_dir = root / "frontend" / "out"

    if str(backend_dir) not in sys.path:
        sys.path.insert(0, str(backend_dir))

    data_dir = Path(os.getenv("LOCALAPPDATA") or Path.home()) / "SkyLinkSentinel"
    data_dir.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("DATABASE_URL", f"sqlite:///{(data_dir / 'skylink.db').as_posix()}")

    port = args.port if args.port > 0 else _find_free_port()
    os.environ.setdefault("CORS_ORIGINS", f"http://127.0.0.1:{port},http://localhost:{port}")

    # In PyInstaller --windowed builds on Windows, stdout/stderr are None, which breaks uvicorn's default log formatter.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")

    import uvicorn
    import main as backend_main

    desktop_app = DesktopASGI(backend_main.app, static_dir)
    config = uvicorn.Config(
        desktop_app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
        log_config=None,
    )
    server = uvicorn.Server(config)
    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()

    base_url = f"http://127.0.0.1:{port}"
    if not _wait_for_server(base_url, timeout_sec=25.0):
        print("ERROR: SkyLink Sentinel local server failed to start.", file=sys.stderr)
        return 1

    if args.smoke_test:
        import json

        get_routes = (
            "/",
            "/passes",
            "/fleet",
            "/weather",
            "/hardware",
            "/faults",
            "/history",
            "/reports",
            "/settings",
            "/login",
            "/help",
            "/icon.png",
            "/favicon.ico",
            "/videos/3d-globe.mp4",
            "/api/auth/status",
            "/api/plans",
            "/api/satellites",
            "/api/fleet",
            "/api/reports/sla-scorecard",
            "/api/reports/roi",
            "/api/ai/predictive-maintenance",
            "/api/hardware/sdr-history",
        )
        for route in get_routes:
            with urllib.request.urlopen(f"{base_url}{route}", timeout=5.0) as resp:
                if resp.status != 200:
                    print(f"SMOKE_TEST_FAIL {route} -> {resp.status}", file=sys.stderr)
                    server.should_exit = True
                    return 1

        # Verify POST endpoints (weather ITU-R P.618 + fault diagnosis engine)
        post_checks = [
            (
                "/api/weather/analyze",
                {"rain_mm_h": 25.0, "frequency_ghz": 12.0, "elevation_deg": 40.0, "link_margin_db": 12.0},
            ),
            (
                "/api/diagnosis/run",
                {"target_az": 140.0, "actual_az": 141.0, "actuator_status": "OK", "is_test_injection": True},
            ),
        ]
        for route, body in post_checks:
            req = urllib.request.Request(
                f"{base_url}{route}",
                data=json.dumps(body).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                if resp.status != 200:
                    print(f"SMOKE_TEST_FAIL POST {route} -> {resp.status}", file=sys.stderr)
                    server.should_exit = True
                    return 1

        print(f"SMOKE_TEST_OK {base_url}")
        server.should_exit = True
        server_thread.join(timeout=3.0)
        return 0

    _set_windows_app_id()
    _ensure_windows_shortcuts(data_dir)
    ico_path = root / "desktop" / "skylink.ico"
    try:
        import webview

        webview.create_window(
            "SkyLink Sentinel v2.0 — Ground Station Reliability",
            base_url,
            width=1400,
            height=900,
            min_size=(1024, 680),
        )
        webview.start(icon=str(ico_path) if ico_path.is_file() else None)
    except Exception:
        webbrowser.open(base_url)
        try:
            while server_thread.is_alive():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass
    finally:
        server.should_exit = True
        server_thread.join(timeout=3.0)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

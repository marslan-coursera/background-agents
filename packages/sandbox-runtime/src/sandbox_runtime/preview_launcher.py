"""Config-driven application preview launcher.

Agents can declare previewable apps in ``.openinspect/preview.json``. The
bridge reads that file after a prompt completes, starts the declared dev
servers, and emits preview artifacts for any app with an exposed tunnel URL.
"""

import asyncio
import hashlib
import json
import os
import re
import signal
import time
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx

from .constants import TUNNEL_ENV_FILE_PATH
from .repo_config import RepoEntry

PREVIEW_CONFIG_RELATIVE_PATH = Path(".openinspect/preview.json")
DEFAULT_PREVIEW_TIMEOUT_SECONDS = 45.0
MAX_PREVIEW_APPS = 6


@dataclass(frozen=True)
class PreviewApp:
    name: str
    root: Path
    cwd: Path
    command: str
    port: int
    health_path: str | None = "/"
    env: dict[str, str] = field(default_factory=dict)
    primary: bool = False
    timeout_seconds: float = DEFAULT_PREVIEW_TIMEOUT_SECONDS
    url: str | None = None
    repo_owner: str | None = None
    repo_name: str | None = None

    @property
    def key(self) -> str:
        return f"{self.root}:{self.name}:{self.port}"

    @property
    def fingerprint(self) -> str:
        payload = {
            "cwd": str(self.cwd),
            "command": self.command,
            "port": self.port,
            "healthPath": self.health_path,
            "env": self.env,
            "url": self.url,
        }
        return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


@dataclass
class PreviewProcess:
    process: asyncio.subprocess.Process
    fingerprint: str
    log_path: Path


@dataclass(frozen=True)
class PreviewLaunchResult:
    app: PreviewApp
    ready: bool
    url: str | None
    log_path: Path | None = None
    error: str | None = None


class PreviewConfigError(ValueError):
    """Raised when a preview config is present but invalid."""


def _coerce_str(value: object, default: str = "") -> str:
    return value if isinstance(value, str) else default


def _coerce_env(value: object) -> dict[str, str]:
    if not isinstance(value, dict):
        return {}
    env: dict[str, str] = {}
    for key, raw in value.items():
        if isinstance(key, str) and isinstance(raw, (str, int, float, bool)):
            env[key] = str(raw)
    return env


def _safe_slug(value: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", value.strip()).strip("-")
    return slug[:64] or "app"


def _resolve_child_path(root: Path, value: str) -> Path:
    root_resolved = root.resolve()
    child = (root / (value or ".")).resolve()
    if child != root_resolved and root_resolved not in child.parents:
        raise PreviewConfigError(f"cwd escapes repository root: {value}")
    return child


def _normalize_health_path(value: object) -> str | None:
    if value is None:
        return "/"
    if value is False:
        return None
    if not isinstance(value, str):
        return "/"
    path = value.strip()
    if not path:
        return None
    return path if path.startswith("/") else f"/{path}"


def _parse_timeout(value: object) -> float:
    if isinstance(value, (int, float)) and value > 0:
        return min(float(value), 300.0)
    return DEFAULT_PREVIEW_TIMEOUT_SECONDS


def _parse_app(raw: Mapping[str, Any], *, root: Path, index: int, repo: RepoEntry | None) -> PreviewApp:
    name = _coerce_str(raw.get("name"), f"app-{index + 1}").strip() or f"app-{index + 1}"
    command = _coerce_str(raw.get("command")).strip()
    if not command:
        raise PreviewConfigError(f"preview app {name!r} is missing command")

    port = raw.get("port")
    if not isinstance(port, int) or port < 1 or port > 65535:
        raise PreviewConfigError(f"preview app {name!r} has invalid port")

    cwd = _resolve_child_path(root, _coerce_str(raw.get("cwd"), "."))
    return PreviewApp(
        name=name,
        root=root,
        cwd=cwd,
        command=command,
        port=port,
        health_path=_normalize_health_path(raw.get("healthPath", raw.get("health_path", "/"))),
        env=_coerce_env(raw.get("env")),
        primary=bool(raw.get("primary", index == 0)),
        timeout_seconds=_parse_timeout(raw.get("timeoutSeconds", raw.get("timeout_seconds"))),
        url=_coerce_str(raw.get("url")).strip() or None,
        repo_owner=repo.owner if repo else None,
        repo_name=repo.name if repo else None,
    )


def load_preview_apps(repositories: Iterable[RepoEntry], workspace_path: Path = Path("/workspace")) -> list[PreviewApp]:
    """Load preview app declarations from repo-local preview configs."""
    repo_list = list(repositories)
    roots: list[tuple[Path, RepoEntry | None]] = (
        [(repo.path, repo) for repo in repo_list] if repo_list else [(workspace_path, None)]
    )

    apps: list[PreviewApp] = []
    for root, repo in roots:
        config_path = root / PREVIEW_CONFIG_RELATIVE_PATH
        if not config_path.exists():
            continue
        try:
            raw_config = json.loads(config_path.read_text())
        except (OSError, ValueError) as e:
            raise PreviewConfigError(f"failed to read {config_path}: {e}")
        if not isinstance(raw_config, dict):
            raise PreviewConfigError(f"{config_path} must contain a JSON object")
        if raw_config.get("enabled") is False:
            continue

        raw_apps = raw_config.get("apps")
        if raw_apps is None and "command" in raw_config:
            raw_apps = [raw_config]
        if not isinstance(raw_apps, list):
            raise PreviewConfigError(f"{config_path} must contain an apps array")
        for raw in raw_apps:
            if not isinstance(raw, dict):
                continue
            apps.append(_parse_app(raw, root=root, index=len(apps), repo=repo))
            if len(apps) >= MAX_PREVIEW_APPS:
                return apps
    return apps


def load_tunnel_env(path: Path = Path(TUNNEL_ENV_FILE_PATH)) -> dict[int, str]:
    """Read TUNNEL_<port>=<url> entries from the sandbox tunnel env file."""
    urls: dict[int, str] = {}
    for key, value in os.environ.items():
        if key.startswith("TUNNEL_") and key.removeprefix("TUNNEL_").isdigit():
            urls[int(key.removeprefix("TUNNEL_"))] = value

    try:
        lines = path.read_text().splitlines()
    except OSError:
        return urls

    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key.startswith("TUNNEL_") and key.removeprefix("TUNNEL_").isdigit() and value:
            urls[int(key.removeprefix("TUNNEL_"))] = value
    return urls


class PreviewLauncher:
    """Starts and reuses configured preview processes."""

    def __init__(self, *, workspace_path: Path = Path("/workspace"), log: Any | None = None):
        self.workspace_path = workspace_path
        self.log = log
        self.processes: dict[str, PreviewProcess] = {}

    async def launch(self, repositories: Iterable[RepoEntry]) -> list[PreviewLaunchResult]:
        try:
            apps = load_preview_apps(repositories, self.workspace_path)
        except PreviewConfigError as e:
            return [PreviewLaunchResult(app=self._error_app(), ready=False, url=None, error=str(e))]

        results: list[PreviewLaunchResult] = []
        for app in apps:
            results.append(await self._launch_app(app))
        return results

    async def stop_all(self) -> None:
        for key in list(self.processes):
            await self._stop_process(key)

    async def _launch_app(self, app: PreviewApp) -> PreviewLaunchResult:
        existing = self.processes.get(app.key)
        if existing and existing.fingerprint == app.fingerprint and existing.process.returncode is None:
            ready = await self._wait_until_ready(app)
            return PreviewLaunchResult(
                app=app,
                ready=ready,
                url=self._resolve_url(app),
                log_path=existing.log_path,
                error=None if ready else "preview process is running but health check failed",
            )

        if existing:
            await self._stop_process(app.key)

        log_path = Path("/tmp/openinspect-previews") / f"{_safe_slug(app.name)}-{app.port}.log"
        log_path.parent.mkdir(parents=True, exist_ok=True)
        log_file = log_path.open("ab")
        env = {
            **os.environ,
            **app.env,
            "OPENINSPECT_PREVIEW": "1",
            "PORT": str(app.port),
        }

        try:
            process = await asyncio.create_subprocess_shell(
                app.command,
                cwd=app.cwd,
                env=env,
                stdout=log_file,
                stderr=asyncio.subprocess.STDOUT,
                start_new_session=True,
            )
        except Exception as e:
            log_file.close()
            return PreviewLaunchResult(app=app, ready=False, url=None, log_path=log_path, error=str(e))

        self.processes[app.key] = PreviewProcess(
            process=process,
            fingerprint=app.fingerprint,
            log_path=log_path,
        )
        ready = await self._wait_until_ready(app)
        return PreviewLaunchResult(
            app=app,
            ready=ready,
            url=self._resolve_url(app),
            log_path=log_path,
            error=None if ready else "preview health check timed out",
        )

    async def _stop_process(self, key: str) -> None:
        existing = self.processes.pop(key, None)
        if not existing or existing.process.returncode is not None:
            return
        try:
            os.killpg(existing.process.pid, signal.SIGTERM)
        except Exception:
            existing.process.terminate()
        try:
            await asyncio.wait_for(existing.process.wait(), timeout=5.0)
        except TimeoutError:
            existing.process.kill()
            await existing.process.wait()

    async def _wait_until_ready(self, app: PreviewApp) -> bool:
        deadline = time.monotonic() + app.timeout_seconds
        while time.monotonic() < deadline:
            process = self.processes.get(app.key)
            if process and process.process.returncode is not None:
                return False
            if await self._is_ready(app):
                return True
            await asyncio.sleep(0.25)
        return False

    async def _is_ready(self, app: PreviewApp) -> bool:
        try:
            _reader, writer = await asyncio.open_connection("127.0.0.1", app.port)
            writer.close()
            await writer.wait_closed()
        except OSError:
            return False

        if not app.health_path:
            return True
        try:
            async with httpx.AsyncClient(timeout=2.0, follow_redirects=False) as client:
                response = await client.get(f"http://127.0.0.1:{app.port}{app.health_path}")
            return response.status_code < 500
        except Exception:
            return False

    def _resolve_url(self, app: PreviewApp) -> str | None:
        if app.url:
            return app.url
        return load_tunnel_env().get(app.port)

    def _error_app(self) -> PreviewApp:
        return PreviewApp(
            name="preview",
            root=self.workspace_path,
            cwd=self.workspace_path,
            command="",
            port=1,
            health_path=None,
        )

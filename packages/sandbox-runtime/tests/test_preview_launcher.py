import socket
import sys
from pathlib import Path

import pytest

from sandbox_runtime.preview_launcher import PreviewLauncher, load_preview_apps, load_tunnel_env
from sandbox_runtime.repo_config import RepoEntry


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _write_preview_config(root: Path, content: str) -> None:
    config_dir = root / ".openinspect"
    config_dir.mkdir(parents=True)
    (config_dir / "preview.json").write_text(content)


def _repo(root: Path) -> RepoEntry:
    return RepoEntry(owner="acme", name=root.name, branch="main", path=root)


def test_load_preview_apps_from_repo_config(tmp_path: Path):
    port = _free_port()
    _write_preview_config(
        tmp_path,
        f"""
        {{
          "version": 1,
          "apps": [
            {{
              "name": "frontend",
              "cwd": ".",
              "command": "npm run dev -- --port {port}",
              "port": {port},
              "healthPath": "/auth/login"
            }}
          ]
        }}
        """,
    )

    apps = load_preview_apps([_repo(tmp_path)])

    assert len(apps) == 1
    assert apps[0].name == "frontend"
    assert apps[0].port == port
    assert apps[0].health_path == "/auth/login"
    assert apps[0].cwd == tmp_path.resolve()


def test_load_preview_apps_rejects_cwd_escape(tmp_path: Path):
    _write_preview_config(
        tmp_path,
        """
        {
          "version": 1,
          "apps": [
            {"name": "bad", "cwd": "../outside", "command": "npm run dev", "port": 3000}
          ]
        }
        """,
    )

    with pytest.raises(ValueError, match="cwd escapes"):
        load_preview_apps([_repo(tmp_path)])


def test_load_tunnel_env_reads_env_file(tmp_path: Path):
    env_file = tmp_path / ".tunnels.env"
    env_file.write_text("TUNNEL_3000=https://frontend.example\nTUNNEL_3001='https://api.example'\n")

    urls = load_tunnel_env(env_file)
    assert urls[3000] == "https://frontend.example"
    assert urls[3001] == "https://api.example"


@pytest.mark.asyncio
async def test_launcher_starts_app_and_resolves_tunnel_url(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    port = _free_port()
    monkeypatch.setenv(f"TUNNEL_{port}", f"http://127.0.0.1:{port}")
    _write_preview_config(
        tmp_path,
        f"""
        {{
          "version": 1,
          "apps": [
            {{
              "name": "frontend",
              "cwd": ".",
              "command": "{sys.executable} -m http.server {port} --bind 127.0.0.1",
              "port": {port},
              "healthPath": "/"
            }}
          ]
        }}
        """,
    )
    launcher = PreviewLauncher(workspace_path=tmp_path)

    try:
        results = await launcher.launch([_repo(tmp_path)])

        assert len(results) == 1
        assert results[0].ready is True
        assert results[0].url == f"http://127.0.0.1:{port}"
        assert results[0].log_path is not None
    finally:
        await launcher.stop_all()


@pytest.mark.asyncio
async def test_launcher_reuses_running_process(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    port = _free_port()
    monkeypatch.setenv(f"TUNNEL_{port}", f"http://127.0.0.1:{port}")
    _write_preview_config(
        tmp_path,
        f"""
        {{
          "version": 1,
          "apps": [
            {{
              "name": "frontend",
              "cwd": ".",
              "command": "{sys.executable} -m http.server {port} --bind 127.0.0.1",
              "port": {port},
              "healthPath": "/"
            }}
          ]
        }}
        """,
    )
    launcher = PreviewLauncher(workspace_path=tmp_path)

    try:
        first = await launcher.launch([_repo(tmp_path)])
        pid = next(iter(launcher.processes.values())).process.pid
        second = await launcher.launch([_repo(tmp_path)])

        assert first[0].ready is True
        assert second[0].ready is True
        assert next(iter(launcher.processes.values())).process.pid == pid
    finally:
        await launcher.stop_all()

# OpenSandbox Provider

This branch adds an experimental `opensandbox` sandbox provider for running the existing
Open-Inspect web UI and control plane against an OpenSandbox lifecycle API. The web interface stays
the one in `packages/web`; only the sandbox backend changes.

Use this path when OpenSandbox should own the actual sandbox process or pod, while Open-Inspect
keeps the session dashboard, streaming UI, GitHub integration, code-server links, and task history.

## Status

The control-plane provider is wired and covered by focused unit tests. Terraform/Rancher install
plumbing is still not included here, so set the control-plane environment directly or add matching
Terraform variables before deploying this as a full environment.

## Required Environment

Set these values wherever the control plane runs:

```text
SANDBOX_PROVIDER=opensandbox
OPEN_SANDBOX_API_URL=https://opensandbox.example
OPEN_SANDBOX_API_KEY=...
OPEN_SANDBOX_IMAGE=registry.example/openinspect-runtime:latest
ANTHROPIC_API_KEY=...
```

For Amazon Bedrock models, use the OpenCode provider ID `amazon-bedrock`. OpenCode supports
Bedrock when AWS credentials are present in the sandbox environment.

```text
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
AWS_SESSION_TOKEN=... # when using temporary credentials
AWS_REGION=us-east-1
```

With local AWS SSO or profile credentials, export short-lived env credentials before starting the
control plane, then copy those values into `packages/control-plane/.dev.vars` or add them as
Open-Inspect secrets:

```bash
aws configure export-credentials --profile your-profile --format env
```

The sandbox container does not automatically inherit your host `~/.aws` directory. Passing
`AWS_PROFILE` alone only works if the matching AWS config and credentials files are also made
available inside the sandbox. For local OpenSandbox/Rancher Desktop, exported temporary credentials
are the quickest path.

Optional values:

```text
# Defaults to ["python","-m","sandbox_runtime.entrypoint"].
OPEN_SANDBOX_ENTRYPOINT_JSON='["python","-m","sandbox_runtime.entrypoint"]'

# Defaults to true, returning OpenSandbox server-proxied endpoint URLs.
OPEN_SANDBOX_USE_SERVER_PROXY=true

# Defaults to {"cpu":"2000m","memory":"4Gi"}.
OPEN_SANDBOX_RESOURCE_LIMITS_JSON='{"cpu":"4000m","memory":"8Gi"}'
```

`OPEN_SANDBOX_API_URL` may include or omit `/v1`; the client normalizes it.

## Runtime Image Requirement

For the Open-Inspect web UI to work, the sandbox entrypoint must start
`sandbox_runtime.entrypoint`, which connects back to the control-plane WebSocket and launches the
agent bridge.

The target image should contain:

- Open-Inspect sandbox runtime from `packages/sandbox-runtime`
- the language/toolchain dependencies needed by target repositories
- `code-server` if `codeServerEnabled` sessions should expose an editor

A practical build path is:

1. Start from the existing Open-Inspect sandbox runtime image or the same base used by the Modal,
   Vercel, or OpenComputer runtime builders.
2. Layer in required packages, CLIs, test dependencies, and agent scripts.
3. Keep `python -m sandbox_runtime.entrypoint` as the final process, or wrap it with an entrypoint
   that starts required sidecars before execing the runtime.
4. Push the result to a registry Rancher/OpenSandbox can pull and set it as `OPEN_SANDBOX_IMAGE`.

## Rancher / Kubernetes Notes

Some repo workflows need Docker-in-Docker or equivalent container execution support. In Rancher this
means one of:

- run the OpenSandbox sandbox pod privileged, usually with a writable `/var/lib/docker` volume
- mount a controlled host Docker socket into the sandbox pod
- remove or replace the workflows that need Docker/Testcontainers

Privileged sandboxes raise the isolation bar. Treat them as single-tenant or tightly scoped internal
environments unless the runtime image and OpenSandbox cluster policy are hardened.

## Expected Flow

1. A user starts a session in the `packages/web` UI.
2. The control plane sees `SANDBOX_PROVIDER=opensandbox`.
3. It calls `POST /v1/sandboxes` with `OPEN_SANDBOX_IMAGE`, resource limits, runtime env vars, and
   the Open-Inspect runtime entrypoint.
4. OpenSandbox creates the Rancher/Kubernetes sandbox pod.
5. The sandbox runtime connects back to the control plane and starts the coding agent.
6. The control plane asks `GET /v1/sandboxes/{id}/endpoints/{port}` for code-server and configured
   tunnel ports, then exposes those links in the web UI.

## Verify

From this clone:

```bash
npm ci
npm run build -w @open-inspect/shared
npm test -w @open-inspect/control-plane -- provider-name.test.ts provider-factory.test.ts opensandbox-provider.test.ts
npm run typecheck -w @open-inspect/control-plane
```

The provider tests validate backend selection, OpenSandbox env parsing, sandbox create payloads,
code-server endpoint lookup, tunnel URL generation, and explicit stop behavior.

## Known Gaps

- No Terraform variables have been added for OpenSandbox yet.
- No Rancher manifest is included for deploying OpenSandbox itself.
- A production runtime image still needs to be built and pushed.
- OpenSandbox snapshots/resume are not wired in this provider; sessions are fresh sandboxes with
  explicit stop support.

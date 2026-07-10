import { describe, expect, it, vi } from "vitest";
import { computeHmacHex } from "@open-inspect/shared";
import { OpenSandboxProvider } from "./opensandbox-provider";
import type {
  OpenSandboxCreateSandboxRequest,
  OpenSandboxRestClient,
} from "../opensandbox-rest-client";
import type { CreateSandboxConfig } from "../provider";

function createMockClient(overrides: Partial<OpenSandboxRestClient> = {}): OpenSandboxRestClient {
  return {
    config: {
      apiUrl: "https://opensandbox.test/v1",
      apiKey: "opensandbox-key",
      image: "ghcr.io/acme/openinspect-runtime:latest",
      entrypoint: ["python", "-m", "sandbox_runtime.entrypoint"],
      useServerProxy: true,
      resourceLimits: { cpu: "2000m", memory: "4Gi" },
    },
    createSandbox: vi.fn(async () => ({
      id: "osb-sandbox-1",
      status: { state: "Running" },
    })),
    getEndpoint: vi.fn(async (_sandboxId: string, port: number) => ({
      endpoint: `osb.example/sandboxes/osb-sandbox-1/port/${port}`,
    })),
    deleteSandbox: vi.fn(async () => {}),
    ...overrides,
  } as OpenSandboxRestClient;
}

const longSandboxId =
  "sandbox-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1234567890";

const baseConfig: CreateSandboxConfig = {
  sessionId: "session-1",
  sandboxId: longSandboxId,
  repoOwner: "acme",
  repoName: "repo",
  controlPlaneUrl: "https://control.example",
  sandboxAuthToken: "sandbox-token",
  provider: "anthropic",
  model: "claude-sonnet-4-6",
  branch: "main",
};

describe("OpenSandboxProvider", () => {
  it("reports OpenSandbox capabilities", () => {
    const provider = new OpenSandboxProvider(createMockClient(), {
      codeServerPasswordSecret: "secret",
    });

    expect(provider.name).toBe("opensandbox");
    expect(provider.capabilities).toEqual({
      supportsSnapshots: false,
      supportsRestore: false,
      supportsPersistentResume: false,
      supportsExplicitStop: true,
    });
  });

  it("creates a sandbox with runtime env, resource limits, and tunnel URLs", async () => {
    const client = createMockClient();
    const provider = new OpenSandboxProvider(client, {
      codeServerPasswordSecret: "secret",
      llmEnvVars: {
        ANTHROPIC_API_KEY: "sk-provider",
        AWS_ACCESS_KEY_ID: "aws-key",
        AWS_SECRET_ACCESS_KEY: "aws-secret",
        AWS_SESSION_TOKEN: "aws-session",
        AWS_REGION: "us-east-1",
      },
    });

    const result = await provider.createSandbox({
      ...baseConfig,
      userEnvVars: { CUSTOM_ENV: "custom-value" },
      codeServerEnabled: true,
      sandboxSettings: { codeServerPort: 3000, tunnelPorts: [5173] },
      timeoutSeconds: 3600,
    });

    const expectedPassword = (await computeHmacHex(`code-server:${longSandboxId}`, "secret")).slice(
      0,
      32
    );

    expect(result).toMatchObject({
      sandboxId: longSandboxId,
      providerObjectId: "osb-sandbox-1",
      status: "Running",
      codeServerUrl: "https://osb.example/sandboxes/osb-sandbox-1/port/3000",
      codeServerPassword: expectedPassword,
      tunnelUrls: {
        "5173": "https://osb.example/sandboxes/osb-sandbox-1/port/5173",
      },
    });

    const createCall = vi.mocked(client.createSandbox).mock
      .calls[0][0] as OpenSandboxCreateSandboxRequest;
    expect(createCall).toMatchObject({
      image: { uri: "ghcr.io/acme/openinspect-runtime:latest" },
      entrypoint: ["python", "-m", "sandbox_runtime.entrypoint"],
      timeout: 3600,
      resourceLimits: { cpu: "2000m", memory: "4Gi" },
      metadata: {
        openinspect_framework: "open-inspect",
        openinspect_session_id: "session-1",
        openinspect_expected_sandbox_id: "sandbox-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        openinspect_repo: "acme.repo",
      },
    });
    expect(createCall.env).toMatchObject({
      SANDBOX_ID: longSandboxId,
      CONTROL_PLANE_URL: "https://control.example",
      SANDBOX_AUTH_TOKEN: "sandbox-token",
      REPO_OWNER: "acme",
      REPO_NAME: "repo",
      VCS_HOST: "github.com",
      VCS_CLONE_USERNAME: "x-access-token",
      ANTHROPIC_API_KEY: "sk-provider",
      AWS_ACCESS_KEY_ID: "aws-key",
      AWS_SECRET_ACCESS_KEY: "aws-secret",
      AWS_SESSION_TOKEN: "aws-session",
      AWS_REGION: "us-east-1",
      CUSTOM_ENV: "custom-value",
      CODE_SERVER_PASSWORD: expectedPassword,
      CODE_SERVER_PORT: "3000",
      EXPECTED_TUNNEL_PORTS: "5173",
    });
    expect(JSON.parse(createCall.env!.SESSION_CONFIG)).toMatchObject({
      session_id: "session-1",
      repo_owner: "acme",
      repo_name: "repo",
      provider: "anthropic",
      model: "claude-sonnet-4-6",
      branch: "main",
    });
    expect(client.getEndpoint).toHaveBeenCalledWith("osb-sandbox-1", 3000);
    expect(client.getEndpoint).toHaveBeenCalledWith("osb-sandbox-1", 5173);
  });

  it("stops the provider sandbox explicitly", async () => {
    const client = createMockClient();
    const provider = new OpenSandboxProvider(client, {
      codeServerPasswordSecret: "secret",
    });

    await expect(
      provider.stopSandbox({
        providerObjectId: "osb-sandbox-1",
        sessionId: "session-1",
        reason: "user_requested",
      })
    ).resolves.toEqual({ success: true });
    expect(client.deleteSandbox).toHaveBeenCalledWith("osb-sandbox-1");
  });
});

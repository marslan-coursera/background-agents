import { computeHmacHex, type SandboxSettings } from "@open-inspect/shared";
import { resolveServicePorts, resolveTunnelPorts } from "./port-resolution";
import type { OpenSandboxRestClient, OpenSandboxApiError } from "../opensandbox-rest-client";
import { buildSessionConfig } from "../sandbox-env";
import {
  SandboxProviderError,
  type CreateSandboxConfig,
  type CreateSandboxResult,
  type SandboxProvider,
  type SandboxProviderCapabilities,
  type StopConfig,
  type StopResult,
} from "../provider";

export interface OpenSandboxProviderConfig {
  /** Secret used for deterministic code-server password derivation */
  codeServerPasswordSecret: string;
  /** Optional provider-level LLM env vars. */
  llmEnvVars?: Record<string, string | undefined>;
}

export class OpenSandboxProvider implements SandboxProvider {
  readonly name = "opensandbox";

  readonly capabilities: SandboxProviderCapabilities = {
    supportsSnapshots: false,
    supportsRestore: false,
    supportsPersistentResume: false,
    supportsExplicitStop: true,
  };

  constructor(
    private readonly client: OpenSandboxRestClient,
    private readonly providerConfig: OpenSandboxProviderConfig
  ) {}

  async createSandbox(config: CreateSandboxConfig): Promise<CreateSandboxResult> {
    try {
      const env = await this.buildEnvVars(config);
      const sandbox = await this.client.createSandbox({
        image: { uri: this.client.config.image },
        entrypoint: this.client.config.entrypoint,
        timeout: config.timeoutSeconds,
        env,
        resourceLimits: this.client.config.resourceLimits,
        metadata: {
          openinspect_framework: "open-inspect",
          openinspect_session_id: toMetadataLabelValue(config.sessionId),
          openinspect_expected_sandbox_id: toMetadataLabelValue(config.sandboxId),
          ...(config.repoOwner && config.repoName
            ? { openinspect_repo: toMetadataLabelValue(`${config.repoOwner}.${config.repoName}`) }
            : {}),
        },
      });

      const tunnels = await this.buildTunnelUrls(
        sandbox.id,
        config.sandboxId,
        config.codeServerEnabled,
        config.sandboxSettings
      );

      return {
        sandboxId: config.sandboxId,
        providerObjectId: sandbox.id,
        status: sandbox.status?.state ?? "Running",
        createdAt: Date.now(),
        codeServerUrl: tunnels.codeServerUrl,
        codeServerPassword: tunnels.codeServerPassword,
        tunnelUrls: tunnels.tunnelUrls,
      };
    } catch (error) {
      throw this.classifyError("Failed to create OpenSandbox sandbox", error);
    }
  }

  async stopSandbox(config: StopConfig): Promise<StopResult> {
    try {
      await this.client.deleteSandbox(config.providerObjectId);
      return { success: true };
    } catch (error) {
      throw this.classifyError("Failed to stop OpenSandbox sandbox", error);
    }
  }

  private async buildEnvVars(config: CreateSandboxConfig): Promise<Record<string, string>> {
    const sessionConfig = buildSessionConfig(config);
    const env: Record<string, string> = {
      ...(config.userEnvVars ?? {}),
      ...compactEnv(this.providerConfig.llmEnvVars ?? {}),
      PYTHONUNBUFFERED: "1",
      SANDBOX_ID: config.sandboxId,
      CONTROL_PLANE_URL: config.controlPlaneUrl,
      SANDBOX_AUTH_TOKEN: config.sandboxAuthToken,
      REPO_OWNER: config.repoOwner ?? "",
      REPO_NAME: config.repoName ?? "",
      SESSION_CONFIG: JSON.stringify(sessionConfig),
      VCS_HOST: "github.com",
      VCS_CLONE_USERNAME: "x-access-token",
    };

    const servicePorts = resolveServicePorts(config.sandboxSettings);
    if (config.codeServerEnabled) {
      env.CODE_SERVER_PASSWORD = await this.deriveCodeServerPassword(config.sandboxId);
      env.CODE_SERVER_PORT = String(servicePorts.codeServerPort);
    }
    if (config.agentSlackNotifyEnabled) {
      env.AGENT_SLACK_NOTIFY_ENABLED = "true";
    }

    const tunnelPorts = resolveTunnelPorts(config.sandboxSettings?.tunnelPorts);
    if (tunnelPorts.length > 0) {
      env.EXPECTED_TUNNEL_PORTS = tunnelPorts.join(",");
    }

    return env;
  }

  private async buildTunnelUrls(
    providerSandboxId: string,
    logicalSandboxId: string,
    codeServerEnabled: boolean | undefined,
    sandboxSettings: SandboxSettings | undefined
  ): Promise<{
    codeServerUrl?: string;
    codeServerPassword?: string;
    tunnelUrls?: Record<string, string>;
  }> {
    const servicePorts = resolveServicePorts(sandboxSettings);
    const { codeServerPort } = servicePorts;
    let codeServerUrl: string | undefined;
    let codeServerPassword: string | undefined;

    let tunnelPorts = resolveTunnelPorts(sandboxSettings?.tunnelPorts);
    if (codeServerEnabled) {
      const endpoint = await this.client.getEndpoint(providerSandboxId, codeServerPort);
      codeServerUrl = this.withScheme(endpoint.endpoint);
      codeServerPassword = await this.deriveCodeServerPassword(logicalSandboxId);
      tunnelPorts = tunnelPorts.filter((port) => port !== codeServerPort);
    }

    const tunnelUrls: Record<string, string> = {};
    for (const port of tunnelPorts) {
      const endpoint = await this.client.getEndpoint(providerSandboxId, port);
      tunnelUrls[String(port)] = this.withScheme(endpoint.endpoint);
    }

    return {
      codeServerUrl,
      codeServerPassword,
      tunnelUrls: Object.keys(tunnelUrls).length ? tunnelUrls : undefined,
    };
  }

  private withScheme(endpoint: string): string {
    if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) return endpoint;
    const protocol = new URL(this.client.config.apiUrl).protocol;
    return `${protocol}//${endpoint}`;
  }

  private async deriveCodeServerPassword(sandboxId: string): Promise<string> {
    const digest = await computeHmacHex(
      `code-server:${sandboxId}`,
      this.providerConfig.codeServerPasswordSecret
    );
    return digest.slice(0, 32);
  }

  private classifyError(message: string, error: unknown): SandboxProviderError {
    const status =
      typeof (error as OpenSandboxApiError | undefined)?.status === "number"
        ? (error as OpenSandboxApiError).status
        : undefined;
    const detail =
      error instanceof Error && error.message && error.message !== message
        ? `${message}: ${error.message}`
        : message;
    return SandboxProviderError.fromFetchError(detail, error, status);
  }
}

export function createOpenSandboxProvider(
  client: OpenSandboxRestClient,
  config: OpenSandboxProviderConfig
): OpenSandboxProvider {
  return new OpenSandboxProvider(client, config);
}

function compactEnv(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined)
  );
}

function toMetadataLabelValue(value: string): string {
  const label = value.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 63);
  const trimmed = label.replace(/^[^A-Za-z0-9]+/, "").replace(/[^A-Za-z0-9]+$/, "");
  return trimmed || "unknown";
}

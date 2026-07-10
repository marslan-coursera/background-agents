import { createModalClient } from "./client";
import { createDaytonaRestClient } from "./daytona-rest-client";
import { createOpenComputerRestClient } from "./opencomputer-rest-client";
import { createOpenSandboxRestClient } from "./opensandbox-rest-client";
import { resolveSandboxBackendName, type SandboxBackendName } from "./provider-name";
import type { SandboxProvider } from "./provider";
import { createDaytonaProvider, type DaytonaSandboxProvider } from "./providers/daytona-provider";
import { createModalProvider, type ModalSandboxProvider } from "./providers/modal-provider";
import {
  createOpenComputerProvider,
  type OpenComputerSandboxProvider,
} from "./providers/opencomputer-provider";
import {
  createOpenSandboxProvider,
  type OpenSandboxProvider,
} from "./providers/opensandbox-provider";
import { createVercelSandboxClient } from "./providers/vercel/client";
import { createVercelProvider, type VercelSandboxProvider } from "./providers/vercel/provider";
import { resolveScmProviderFromEnv } from "../source-control";
import type { Env } from "../types";

const DEFAULT_OPEN_SANDBOX_ENTRYPOINT = ["python", "-m", "sandbox_runtime.entrypoint"];
const DEFAULT_OPEN_SANDBOX_RESOURCE_LIMITS = { cpu: "2000m", memory: "4Gi" };

function createModalProviderFromEnv(env: Env): ModalSandboxProvider {
  if (!env.MODAL_API_SECRET || !env.MODAL_WORKSPACE) {
    throw new Error(
      "MODAL_API_SECRET and MODAL_WORKSPACE are required when SANDBOX_PROVIDER=modal"
    );
  }

  const client = createModalClient(
    env.MODAL_API_SECRET,
    env.MODAL_WORKSPACE,
    env.MODAL_ENVIRONMENT_WEB_SUFFIX
  );

  return createModalProvider(client);
}

function createVercelProviderFromEnv(env: Env): VercelSandboxProvider {
  if (!env.VERCEL_TOKEN || !env.VERCEL_PROJECT_ID) {
    throw new Error("VERCEL_TOKEN and VERCEL_PROJECT_ID are required when SANDBOX_PROVIDER=vercel");
  }

  const client = createVercelSandboxClient({
    token: env.VERCEL_TOKEN,
    projectId: env.VERCEL_PROJECT_ID,
    teamId: env.VERCEL_TEAM_ID,
    apiBaseUrl: env.VERCEL_SANDBOX_API_BASE_URL,
  });

  return createVercelProvider(client, {
    scmProvider: resolveScmProviderFromEnv(env.SCM_PROVIDER),
    token: env.VERCEL_TOKEN,
    teamId: env.VERCEL_TEAM_ID,
    apiBaseUrl: env.VERCEL_SANDBOX_API_BASE_URL,
    baseSnapshotId: env.VERCEL_BASE_SNAPSHOT_ID,
    baseSnapshotName: env.VERCEL_BASE_SNAPSHOT_NAME,
    runtime: env.VERCEL_RUNTIME,
    snapshotExpirationMs: parseNumericEnv(
      "VERCEL_SNAPSHOT_EXPIRATION_MS",
      env.VERCEL_SNAPSHOT_EXPIRATION_MS,
      0
    ),
    codeServerPasswordSecret: env.VERCEL_TOKEN,
  });
}

function createOpenComputerProviderFromEnv(env: Env): OpenComputerSandboxProvider {
  if (!env.OPENCOMPUTER_API_URL || !env.OPENCOMPUTER_API_KEY || !env.OPENCOMPUTER_TEMPLATE) {
    throw new Error(
      "OPENCOMPUTER_API_URL, OPENCOMPUTER_API_KEY, and OPENCOMPUTER_TEMPLATE are required when SANDBOX_PROVIDER=opencomputer"
    );
  }

  const client = createOpenComputerRestClient({
    apiUrl: env.OPENCOMPUTER_API_URL,
    apiKey: env.OPENCOMPUTER_API_KEY,
    template: env.OPENCOMPUTER_TEMPLATE,
  });

  return createOpenComputerProvider(client, {
    scmProvider: resolveScmProviderFromEnv(env.SCM_PROVIDER),
    codeServerPasswordSecret: env.OPENCOMPUTER_API_KEY,
    llmEnvVars: {
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
      AWS_ACCESS_KEY_ID: env.AWS_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY: env.AWS_SECRET_ACCESS_KEY,
      AWS_SESSION_TOKEN: env.AWS_SESSION_TOKEN,
      AWS_REGION: env.AWS_REGION,
      AWS_DEFAULT_REGION: env.AWS_DEFAULT_REGION,
      AWS_BEARER_TOKEN_BEDROCK: env.AWS_BEARER_TOKEN_BEDROCK,
    },
  });
}

function createOpenSandboxProviderFromEnv(env: Env): OpenSandboxProvider {
  if (!env.OPEN_SANDBOX_API_URL || !env.OPEN_SANDBOX_IMAGE) {
    throw new Error(
      "OPEN_SANDBOX_API_URL and OPEN_SANDBOX_IMAGE are required when SANDBOX_PROVIDER=opensandbox"
    );
  }

  const client = createOpenSandboxRestClient({
    apiUrl: env.OPEN_SANDBOX_API_URL,
    apiKey: env.OPEN_SANDBOX_API_KEY,
    image: env.OPEN_SANDBOX_IMAGE,
    entrypoint: parseEntrypointEnv(env.OPEN_SANDBOX_ENTRYPOINT_JSON),
    useServerProxy: parseBooleanEnv(
      "OPEN_SANDBOX_USE_SERVER_PROXY",
      env.OPEN_SANDBOX_USE_SERVER_PROXY,
      true
    ),
    resourceLimits: parseResourceLimitsEnv(env.OPEN_SANDBOX_RESOURCE_LIMITS_JSON),
  });

  return createOpenSandboxProvider(client, {
    codeServerPasswordSecret: env.OPEN_SANDBOX_API_KEY ?? env.TOKEN_ENCRYPTION_KEY,
    llmEnvVars: {
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
      AWS_ACCESS_KEY_ID: env.AWS_ACCESS_KEY_ID,
      AWS_SECRET_ACCESS_KEY: env.AWS_SECRET_ACCESS_KEY,
      AWS_SESSION_TOKEN: env.AWS_SESSION_TOKEN,
      AWS_REGION: env.AWS_REGION,
      AWS_DEFAULT_REGION: env.AWS_DEFAULT_REGION,
      AWS_BEARER_TOKEN_BEDROCK: env.AWS_BEARER_TOKEN_BEDROCK,
    },
  });
}

function createDaytonaProviderFromEnv(env: Env): DaytonaSandboxProvider {
  if (!env.DAYTONA_API_URL || !env.DAYTONA_API_KEY || !env.DAYTONA_BASE_SNAPSHOT) {
    throw new Error(
      "DAYTONA_API_URL, DAYTONA_API_KEY, and DAYTONA_BASE_SNAPSHOT are required when SANDBOX_PROVIDER=daytona"
    );
  }

  const client = createDaytonaRestClient({
    apiUrl: env.DAYTONA_API_URL,
    apiKey: env.DAYTONA_API_KEY,
    target: env.DAYTONA_TARGET,
    baseSnapshot: env.DAYTONA_BASE_SNAPSHOT,
    autoStopIntervalMinutes: parseNumericEnv(
      "DAYTONA_AUTO_STOP_INTERVAL_MINUTES",
      env.DAYTONA_AUTO_STOP_INTERVAL_MINUTES,
      120
    ),
    autoArchiveIntervalMinutes: parseNumericEnv(
      "DAYTONA_AUTO_ARCHIVE_INTERVAL_MINUTES",
      env.DAYTONA_AUTO_ARCHIVE_INTERVAL_MINUTES,
      10080
    ),
  });

  return createDaytonaProvider(client, {
    scmProvider: resolveScmProviderFromEnv(env.SCM_PROVIDER),
    gitlabAccessToken: env.GITLAB_ACCESS_TOKEN,
    codeServerPasswordSecret: env.DAYTONA_API_KEY,
  });
}

export function createSandboxProviderFromEnv(env: Env, backend: "daytona"): DaytonaSandboxProvider;
export function createSandboxProviderFromEnv(env: Env, backend: "modal"): ModalSandboxProvider;
export function createSandboxProviderFromEnv(env: Env, backend: "vercel"): VercelSandboxProvider;
export function createSandboxProviderFromEnv(
  env: Env,
  backend: "opencomputer"
): OpenComputerSandboxProvider;
export function createSandboxProviderFromEnv(env: Env, backend: "opensandbox"): OpenSandboxProvider;
export function createSandboxProviderFromEnv(
  env: Env,
  backend?: SandboxBackendName
): SandboxProvider;
export function createSandboxProviderFromEnv(
  env: Env,
  backend: SandboxBackendName = resolveSandboxBackendName(env.SANDBOX_PROVIDER)
): SandboxProvider {
  switch (backend) {
    case "daytona":
      return createDaytonaProviderFromEnv(env);
    case "vercel":
      return createVercelProviderFromEnv(env);
    case "opencomputer":
      return createOpenComputerProviderFromEnv(env);
    case "opensandbox":
      return createOpenSandboxProviderFromEnv(env);
    case "modal":
      return createModalProviderFromEnv(env);
  }
}

function parseNumericEnv(name: string, value: string | undefined, defaultValue: number): number {
  const raw = value?.trim();
  if (!raw) return defaultValue;

  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${name} must be a valid number`);
  }
  return parsed;
}

function parseEntrypointEnv(value: string | undefined): string[] {
  if (!value?.trim()) {
    return [...DEFAULT_OPEN_SANDBOX_ENTRYPOINT];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("OPEN_SANDBOX_ENTRYPOINT_JSON must be a JSON string array");
  }

  if (!Array.isArray(parsed) || parsed.some((entry) => typeof entry !== "string")) {
    throw new Error("OPEN_SANDBOX_ENTRYPOINT_JSON must be a JSON string array");
  }
  if (parsed.length === 0) {
    throw new Error("OPEN_SANDBOX_ENTRYPOINT_JSON must not be empty");
  }
  return parsed;
}

function parseBooleanEnv(name: string, value: string | undefined, defaultValue: boolean): boolean {
  const raw = value?.trim().toLowerCase();
  if (!raw) return defaultValue;
  if (["1", "true", "yes", "on"].includes(raw)) return true;
  if (["0", "false", "no", "off"].includes(raw)) return false;
  throw new Error(`${name} must be a boolean`);
}

function parseResourceLimitsEnv(value: string | undefined): Record<string, string> {
  if (!value?.trim()) {
    return { ...DEFAULT_OPEN_SANDBOX_RESOURCE_LIMITS };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("OPEN_SANDBOX_RESOURCE_LIMITS_JSON must be a JSON object of string values");
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.entries(parsed).some(
      ([key, entry]) => !key || typeof entry !== "string" || !entry.trim()
    )
  ) {
    throw new Error("OPEN_SANDBOX_RESOURCE_LIMITS_JSON must be a JSON object of string values");
  }
  return parsed as Record<string, string>;
}

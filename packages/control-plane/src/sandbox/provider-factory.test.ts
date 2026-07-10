import { describe, expect, it } from "vitest";
import type { Env } from "../types";
import { createSandboxProviderFromEnv } from "./provider-factory";

function createEnv(overrides: Partial<Env>): Env {
  return {
    DB: {} as D1Database,
    SESSION: {} as DurableObjectNamespace,
    MEDIA_BUCKET: {} as R2Bucket,
    TOKEN_ENCRYPTION_KEY: "test-token-key",
    DEPLOYMENT_NAME: "test",
    ...overrides,
  } as Env;
}

describe("createSandboxProviderFromEnv", () => {
  it("rejects malformed Vercel numeric configuration", () => {
    const env = createEnv({
      VERCEL_TOKEN: "vercel-token",
      VERCEL_PROJECT_ID: "project-id",
      VERCEL_SNAPSHOT_EXPIRATION_MS: "10m",
    });

    expect(() => createSandboxProviderFromEnv(env, "vercel")).toThrow(
      "VERCEL_SNAPSHOT_EXPIRATION_MS must be a valid number"
    );
  });

  it("rejects malformed Daytona auto-stop configuration", () => {
    const env = createEnv({
      DAYTONA_API_URL: "https://daytona.test",
      DAYTONA_API_KEY: "daytona-key",
      DAYTONA_BASE_SNAPSHOT: "base",
      DAYTONA_AUTO_STOP_INTERVAL_MINUTES: "abc",
    });

    expect(() => createSandboxProviderFromEnv(env, "daytona")).toThrow(
      "DAYTONA_AUTO_STOP_INTERVAL_MINUTES must be a valid number"
    );
  });

  it("rejects malformed Daytona auto-archive configuration", () => {
    const env = createEnv({
      DAYTONA_API_URL: "https://daytona.test",
      DAYTONA_API_KEY: "daytona-key",
      DAYTONA_BASE_SNAPSHOT: "base",
      DAYTONA_AUTO_STOP_INTERVAL_MINUTES: "30",
      DAYTONA_AUTO_ARCHIVE_INTERVAL_MINUTES: "abc",
    });

    expect(() => createSandboxProviderFromEnv(env, "daytona")).toThrow(
      "DAYTONA_AUTO_ARCHIVE_INTERVAL_MINUTES must be a valid number"
    );
  });

  it("rejects malformed OpenSandbox entrypoint configuration", () => {
    const env = createEnv({
      OPEN_SANDBOX_API_URL: "http://opensandbox.test",
      OPEN_SANDBOX_API_KEY: "opensandbox-key",
      OPEN_SANDBOX_IMAGE: "ghcr.io/acme/openinspect-runtime:latest",
      OPEN_SANDBOX_ENTRYPOINT_JSON: "not-json",
    });

    expect(() => createSandboxProviderFromEnv(env, "opensandbox")).toThrow(
      "OPEN_SANDBOX_ENTRYPOINT_JSON must be a JSON string array"
    );
  });

  it("rejects malformed OpenSandbox resource limits configuration", () => {
    const env = createEnv({
      OPEN_SANDBOX_API_URL: "http://opensandbox.test",
      OPEN_SANDBOX_API_KEY: "opensandbox-key",
      OPEN_SANDBOX_IMAGE: "ghcr.io/acme/openinspect-runtime:latest",
      OPEN_SANDBOX_RESOURCE_LIMITS_JSON: '{"cpu":2}',
    });

    expect(() => createSandboxProviderFromEnv(env, "opensandbox")).toThrow(
      "OPEN_SANDBOX_RESOURCE_LIMITS_JSON must be a JSON object of string values"
    );
  });

  it("creates an OpenSandbox provider from env", () => {
    const provider = createSandboxProviderFromEnv(
      createEnv({
        OPEN_SANDBOX_API_URL: "http://opensandbox.test",
        OPEN_SANDBOX_API_KEY: "opensandbox-key",
        OPEN_SANDBOX_IMAGE: "ghcr.io/acme/openinspect-runtime:latest",
      }),
      "opensandbox"
    );

    expect(provider.name).toBe("opensandbox");
    expect(provider.capabilities.supportsExplicitStop).toBe(true);
  });
});

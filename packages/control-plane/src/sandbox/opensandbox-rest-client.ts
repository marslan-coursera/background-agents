export interface OpenSandboxRestClientConfig {
  apiUrl: string;
  apiKey?: string;
  image: string;
  entrypoint: string[];
  useServerProxy: boolean;
  resourceLimits: Record<string, string>;
}

export interface OpenSandboxCreateSandboxRequest {
  image: { uri: string };
  entrypoint: string[];
  timeout?: number;
  env?: Record<string, string>;
  metadata?: Record<string, string>;
  resourceLimits?: Record<string, string>;
}

export interface OpenSandboxSandboxResponse {
  id: string;
  status?: { state?: string; reason?: string; message?: string };
  createdAt?: string;
}

export interface OpenSandboxEndpointResponse {
  endpoint: string;
  headers?: Record<string, string>;
}

export class OpenSandboxApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown
  ) {
    super(message);
    this.name = "OpenSandboxApiError";
  }
}

export interface OpenSandboxRestClient {
  readonly config: OpenSandboxRestClientConfig;
  createSandbox(request: OpenSandboxCreateSandboxRequest): Promise<OpenSandboxSandboxResponse>;
  getEndpoint(sandboxId: string, port: number): Promise<OpenSandboxEndpointResponse>;
  deleteSandbox(sandboxId: string): Promise<void>;
}

export function createOpenSandboxRestClient(
  config: OpenSandboxRestClientConfig
): OpenSandboxRestClient {
  const apiUrl = normalizeOpenSandboxApiUrl(config.apiUrl);

  async function request(
    path: string,
    init: RequestInit,
    expectedStatus: number
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    if (config.apiKey) {
      headers.set("OPEN-SANDBOX-API-KEY", config.apiKey);
    }
    if (init.body) {
      headers.set("Content-Type", "application/json");
    }

    const response = await fetch(`${apiUrl}${path}`, { ...init, headers });
    if (response.status !== expectedStatus) {
      throw await toApiError(response, `${init.method ?? "GET"} ${path} failed`);
    }
    return response;
  }

  return {
    config: { ...config, apiUrl },

    async createSandbox(body) {
      const response = await request(
        "/sandboxes",
        { method: "POST", body: JSON.stringify(body) },
        202
      );
      return (await response.json()) as OpenSandboxSandboxResponse;
    },

    async getEndpoint(sandboxId, port) {
      const url = new URL(`${apiUrl}/sandboxes/${encodeURIComponent(sandboxId)}/endpoints/${port}`);
      url.searchParams.set("use_server_proxy", String(config.useServerProxy));
      const response = await request(url.pathname + url.search, { method: "GET" }, 200);
      return (await response.json()) as OpenSandboxEndpointResponse;
    },

    async deleteSandbox(sandboxId) {
      await request(`/sandboxes/${encodeURIComponent(sandboxId)}`, { method: "DELETE" }, 204);
    },
  };
}

function normalizeOpenSandboxApiUrl(value: string): string {
  const trimmed = value.replace(/\/+$/, "");
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

async function toApiError(response: Response, fallback: string): Promise<OpenSandboxApiError> {
  const text = await response.text().catch(() => "");
  let details: unknown = text;
  let message = text || fallback;
  try {
    details = text ? JSON.parse(text) : undefined;
    if (details && typeof details === "object") {
      const maybeMessage =
        (details as { message?: unknown; error?: unknown }).message ??
        (details as { message?: unknown; error?: unknown }).error;
      if (maybeMessage) message = String(maybeMessage);
    }
  } catch {
    // Use the plain text body.
  }
  return new OpenSandboxApiError(message, response.status, details);
}

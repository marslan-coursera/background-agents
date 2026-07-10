import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { getToken } from "next-auth/jwt";
import { authOptions } from "@/lib/auth";
import { controlPlaneFetch } from "@/lib/control-plane";
import { listGitHubOAuthRepos } from "@/lib/github-oauth-repos";
import type { EnrichedRepository } from "@open-inspect/shared";

interface ControlPlaneReposResponse {
  repos: EnrichedRepository[];
  cached: boolean;
  cachedAt: string;
}

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Fetch repositories from control plane using GitHub App installation token.
    // This ensures we only show repos the App has access to, not all repos the user can see.
    const response = await controlPlaneFetch("/repos");

    if (response.ok) {
      const data: ControlPlaneReposResponse = await response.json();

      // The control plane returns repos in the format we need
      return NextResponse.json({ repos: data.repos });
    }

    if (response.status < 500) {
      const error = await response.text();
      console.error("Control plane API error:", error);
      return NextResponse.json(
        { error: "Failed to fetch repositories" },
        { status: response.status }
      );
    }

    const jwt = await getToken({ req: request });
    const accessToken = typeof jwt?.accessToken === "string" ? jwt.accessToken : undefined;
    if (!accessToken) {
      const error = await response.text();
      console.error("Control plane API error and no OAuth fallback token:", error);
      return NextResponse.json({ error: "Failed to fetch repositories" }, { status: response.status });
    }

    const repos = await listGitHubOAuthRepos(accessToken);
    return NextResponse.json({ repos });
  } catch (error) {
    console.error("Error fetching repos:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

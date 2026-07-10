import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { getToken } from "next-auth/jwt";
import { authOptions } from "@/lib/auth";
import { controlPlaneFetch } from "@/lib/control-plane";
import { listGitHubOAuthBranches } from "@/lib/github-oauth-repos";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ owner: string; name: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { owner, name } = await params;

  try {
    const response = await controlPlaneFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/branches`
    );
    if (response.ok || response.status < 500) {
      const data = await response.json();
      return NextResponse.json(data, { status: response.status });
    }

    const jwt = await getToken({ req: request });
    const accessToken = typeof jwt?.accessToken === "string" ? jwt.accessToken : undefined;
    if (!accessToken) {
      const data = await response.json();
      return NextResponse.json(data, { status: response.status });
    }

    const branches = await listGitHubOAuthBranches(accessToken, owner, name);
    return NextResponse.json({ branches });
  } catch (error) {
    console.error("Failed to fetch branches:", error);
    return NextResponse.json({ error: "Failed to fetch branches" }, { status: 500 });
  }
}

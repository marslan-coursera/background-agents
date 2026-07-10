import type { InstallationRepository } from "@open-inspect/shared";

const GITHUB_API_BASE = "https://api.github.com";
const PER_PAGE = 100;

interface GitHubOAuthRepo {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  private: boolean;
  archived: boolean;
  default_branch: string;
  language: string | null;
  topics?: string[];
  owner: {
    login: string;
  };
}

interface GitHubBranch {
  name: string;
}

function githubHeaders(accessToken: string): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": process.env.NEXT_PUBLIC_APP_NAME?.trim() || "Open-Inspect",
  };
}

function parseLastPage(linkHeader: string | null): number {
  if (!linkHeader) return 1;
  const last = linkHeader
    .split(",")
    .map((entry) => entry.trim())
    .find((entry) => entry.endsWith('rel="last"'));
  const match = last?.match(/[?&]page=(\d+)/);
  return match ? Number(match[1]) : 1;
}

async function fetchGitHubJson<T>(url: string, accessToken: string): Promise<Response & { json(): Promise<T> }> {
  const response = await fetch(url, { headers: githubHeaders(accessToken) });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub API ${response.status}: ${body.slice(0, 200)}`);
  }
  return response as Response & { json(): Promise<T> };
}

function mapRepo(repo: GitHubOAuthRepo): InstallationRepository {
  return {
    id: repo.id,
    owner: repo.owner.login,
    name: repo.name,
    fullName: repo.full_name,
    description: repo.description,
    private: repo.private,
    archived: repo.archived,
    defaultBranch: repo.default_branch,
    language: repo.language,
    topics: repo.topics,
  };
}

export async function listGitHubOAuthRepos(accessToken: string): Promise<InstallationRepository[]> {
  const firstUrl =
    `${GITHUB_API_BASE}/user/repos?per_page=${PER_PAGE}&page=1` +
    "&sort=full_name&affiliation=owner,collaborator,organization_member";
  const firstResponse = await fetchGitHubJson<GitHubOAuthRepo[]>(firstUrl, accessToken);
  const firstPage = await firstResponse.json();
  const lastPage = parseLastPage(firstResponse.headers.get("link"));

  const pages =
    lastPage <= 1
      ? []
      : await Promise.all(
          Array.from({ length: lastPage - 1 }, async (_, index) => {
            const page = index + 2;
            const response = await fetchGitHubJson<GitHubOAuthRepo[]>(
              `${GITHUB_API_BASE}/user/repos?per_page=${PER_PAGE}&page=${page}` +
                "&sort=full_name&affiliation=owner,collaborator,organization_member",
              accessToken
            );
            return response.json();
          })
        );

  return [firstPage, ...pages]
    .flat()
    .filter((repo) => !repo.archived)
    .map(mapRepo)
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export async function listGitHubOAuthBranches(
  accessToken: string,
  owner: string,
  repo: string
): Promise<GitHubBranch[]> {
  const encodedOwner = encodeURIComponent(owner);
  const encodedRepo = encodeURIComponent(repo);
  const firstUrl = `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/branches?per_page=${PER_PAGE}&page=1`;
  const firstResponse = await fetchGitHubJson<GitHubBranch[]>(firstUrl, accessToken);
  const firstPage = await firstResponse.json();
  const lastPage = parseLastPage(firstResponse.headers.get("link"));

  const pages =
    lastPage <= 1
      ? []
      : await Promise.all(
          Array.from({ length: lastPage - 1 }, async (_, index) => {
            const page = index + 2;
            const response = await fetchGitHubJson<GitHubBranch[]>(
              `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}/branches?per_page=${PER_PAGE}&page=${page}`,
              accessToken
            );
            return response.json();
          })
        );

  return [firstPage, ...pages].flat();
}

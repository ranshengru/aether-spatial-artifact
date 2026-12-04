export class GitHubApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly documentationUrl?: string,
  ) {
    super(message);
    this.name = "GitHubApiError";
  }
}

export interface GitHubRepoSummary {
  full_name: string;
  description: string | null;
  private: boolean;
  html_url: string;
  default_branch: string;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  updated_at: string;
  topics?: string[];
}

export interface GitHubContentEntry {
  name: string;
  path: string;
  type: "file" | "dir" | "symlink" | "submodule";
  size: number;
  sha: string;
  html_url: string;
}

export interface GitHubFileContent extends GitHubContentEntry {
  encoding?: string;
  content?: string;
  decoded_content?: string;
}

export interface GitHubBranch {
  name: string;
  protected: boolean;
  commit: {
    sha: string;
    url: string;
  };
}

export interface GitHubCommit {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author: {
      name: string;
      email: string;
      date: string;
    } | null;
  };
  author: {
    login: string;
  } | null;
}

export interface GitHubCodeSearchItem {
  name: string;
  path: string;
  sha: string;
  html_url: string;
  repository: {
    full_name: string;
    description: string | null;
    private: boolean;
  };
  text_matches?: Array<{
    fragment: string;
    property: string;
  }>;
}

function encodeRepoPath(filePath: string): string {
  const cleaned = filePath.replace(/^\/+|\/+$/g, "");
  if (!cleaned) return "";
  return cleaned.split("/").map(encodeURIComponent).join("/");
}

export class GitHubClient {
  private readonly token?: string;
  private readonly apiBaseUrl: string;

  constructor(token?: string, apiBaseUrl?: string) {
    this.token =
      token?.trim() ||
      process.env.GITHUB_TOKEN?.trim() ||
      process.env.GITHUB_PERSONAL_ACCESS_TOKEN?.trim() ||
      undefined;
    this.apiBaseUrl = (
      apiBaseUrl?.trim() ||
      process.env.GITHUB_API_URL?.trim() ||
      "https://api.github.com"
    ).replace(/\/+$/, "");
  }

  hasToken(): boolean {
    return Boolean(this.token);
  }

  private async request<T>(
    endpoint: string,
    options: {
      method?: string;
      query?: Record<string, string | number | undefined>;
      body?: unknown;
      accept?: string;
      requireAuth?: boolean;
    } = {},
  ): Promise<T> {
    if (options.requireAuth && !this.token) {
      throw new GitHubApiError(
        "此操作需要 GitHub Token。请在环境变量或 Antigravity 的 mcp_config.json 中配置 GITHUB_TOKEN。",
        401,
      );
    }

    const url = new URL(`${this.apiBaseUrl}${endpoint}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers: Record<string, string> = {
      Accept: options.accept ?? "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "github-mcp-server/1.0.0",
    };

    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (!response.ok) {
      let detail = response.statusText;
      let docUrl: string | undefined;
      try {
        const errJson = (await response.json()) as {
          message?: string;
          documentation_url?: string;
          errors?: Array<{ message?: string; field?: string; code?: string }>;
        };
        if (errJson.message) {
          detail = errJson.message;
        }
        if (errJson.errors?.length) {
          const extras = errJson.errors
            .map((e) => e.message || `${e.field ?? ""} ${e.code ?? ""}`.trim())
            .filter(Boolean)
            .join("; ");
          if (extras) detail += ` (${extras})`;
        }
        docUrl = errJson.documentation_url;
      } catch {
        // Ignore JSON parse failures on non-JSON error responses
      }

      if (response.status === 401) {
        detail += " — 请检查 GITHUB_TOKEN 是否有效或已过期。";
      } else if (
        response.status === 403 &&
        response.headers.get("x-ratelimit-remaining") === "0"
      ) {
        const resetEpoch = Number(response.headers.get("x-ratelimit-reset") ?? "0");
        const resetTime = resetEpoch
          ? new Date(resetEpoch * 1000).toISOString()
          : "稍后";
        detail += ` — GitHub API 速率限制已耗尽（重置时间：${resetTime}）。${
          this.token ? "" : "配置 GITHUB_TOKEN 可大幅提高限额。"
        }`;
      }

      throw new GitHubApiError(
        `GitHub API 请求失败 (${response.status}): ${detail}`,
        response.status,
        docUrl,
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }

  async getAuthenticatedUser(): Promise<{
    login: string;
    name: string | null;
    email: string | null;
    html_url: string;
    public_repos: number;
    total_private_repos?: number;
  }> {
    return this.request("/user", { requireAuth: true });
  }

  async listRepositories(params: {
    username?: string;
    org?: string;
    sort?: "created" | "updated" | "pushed" | "full_name";
    direction?: "asc" | "desc";
    per_page?: number;
    page?: number;
  }): Promise<GitHubRepoSummary[]> {
    const query = {
      sort: params.sort ?? "updated",
      direction: params.direction ?? "desc",
      per_page: params.per_page ?? 20,
      page: params.page ?? 1,
    };

    if (params.org) {
      return this.request<GitHubRepoSummary[]>(
        `/orgs/${encodeURIComponent(params.org)}/repos`,
        { query },
      );
    }
    if (params.username) {
      return this.request<GitHubRepoSummary[]>(
        `/users/${encodeURIComponent(params.username)}/repos`,
        { query },
      );
    }
    return this.request<GitHubRepoSummary[]>("/user/repos", {
      query,
      requireAuth: true,
    });
  }

  async getRepository(owner: string, repo: string): Promise<GitHubRepoSummary> {
    return this.request<GitHubRepoSummary>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    );
  }

  async searchRepositories(params: {
    query: string;
    sort?: "stars" | "forks" | "help-wanted-issues" | "updated";
    order?: "asc" | "desc";
    per_page?: number;
    page?: number;
  }): Promise<{ total_count: number; items: GitHubRepoSummary[] }> {
    return this.request("/search/repositories", {
      query: {
        q: params.query,
        sort: params.sort,
        order: params.order ?? "desc",
        per_page: params.per_page ?? 15,
        page: params.page ?? 1,
      },
    });
  }

  async getContents(
    owner: string,
    repo: string,
    path = "",
    ref?: string,
  ): Promise<GitHubContentEntry[] | GitHubFileContent> {
    const encodedPath = encodeRepoPath(path);
    const endpoint = encodedPath
      ? `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`
      : `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents`;

    const result = await this.request<GitHubContentEntry[] | GitHubFileContent>(
      endpoint,
      { query: { ref } },
    );

    if (!Array.isArray(result) && result.type === "file" && result.content) {
      if (result.encoding === "base64") {
        result.decoded_content = Buffer.from(
          result.content.replace(/\n/g, ""),
          "base64",
        ).toString("utf-8");
      }
    }

    return result;
  }

  async createOrUpdateFile(params: {
    owner: string;
    repo: string;
    path: string;
    content: string;
    message: string;
    branch?: string;
    sha?: string;
  }): Promise<{
    content: { name: string; path: string; sha: string; html_url: string };
    commit: { sha: string; html_url: string; message: string };
  }> {
    const encodedPath = encodeRepoPath(params.path);
    if (!encodedPath) {
      throw new GitHubApiError("文件路径 path 不能为空。", 400);
    }

    let fileSha = params.sha;
    if (!fileSha) {
      try {
        const existing = await this.getContents(
          params.owner,
          params.repo,
          params.path,
          params.branch,
        );
        if (!Array.isArray(existing) && existing.sha) {
          fileSha = existing.sha;
        }
      } catch (err) {
        if (!(err instanceof GitHubApiError && err.status === 404)) {
          throw err;
        }
      }
    }

    return this.request(
      `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/contents/${encodedPath}`,
      {
        method: "PUT",
        requireAuth: true,
        body: {
          message: params.message,
          content: Buffer.from(params.content, "utf-8").toString("base64"),
          branch: params.branch,
          sha: fileSha,
        },
      },
    );
  }

  async searchCode(params: {
    query: string;
    repo?: string;
    language?: string;
    path?: string;
    per_page?: number;
    page?: number;
  }): Promise<{ total_count: number; items: GitHubCodeSearchItem[] }> {
    const qualifiers: string[] = [params.query.trim()];
    if (params.repo) qualifiers.push(`repo:${params.repo.trim()}`);
    if (params.language) qualifiers.push(`language:${params.language.trim()}`);
    if (params.path) qualifiers.push(`path:${params.path.trim()}`);

    return this.request("/search/code", {
      query: {
        q: qualifiers.join(" "),
        per_page: params.per_page ?? 15,
        page: params.page ?? 1,
      },
      accept: "application/vnd.github.text-match+json",
      requireAuth: true,
    });
  }

  async listBranches(
    owner: string,
    repo: string,
    perPage = 30,
    page = 1,
  ): Promise<GitHubBranch[]> {
    return this.request<GitHubBranch[]>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`,
      { query: { per_page: perPage, page } },
    );
  }

  async listCommits(params: {
    owner: string;
    repo: string;
    sha?: string;
    path?: string;
    per_page?: number;
    page?: number;
  }): Promise<GitHubCommit[]> {
    return this.request<GitHubCommit[]>(
      `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/commits`,
      {
        query: {
          sha: params.sha,
          path: params.path,
          per_page: params.per_page ?? 15,
          page: params.page ?? 1,
        },
      },
    );
  }
}

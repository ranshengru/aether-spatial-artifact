#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { GitHubApiError, GitHubClient } from "./github.js";

const github = new GitHubClient();

const server = new McpServer({
  name: "github-mcp",
  version: "1.0.0",
});

function formatError(err: unknown): {
  content: Array<{ type: "text"; text: string }>;
  isError: true;
} {
  if (err instanceof GitHubApiError) {
    return {
      content: [{ type: "text", text: err.message }],
      isError: true,
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    content: [{ type: "text", text: `执行失败: ${message}` }],
    isError: true,
  };
}

function formatJson(data: unknown): {
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

server.tool(
  "github_whoami",
  "获取当前 GITHUB_TOKEN 对应的 GitHub 认证用户信息，用于验证连接状态。",
  {},
  async () => {
    try {
      const user = await github.getAuthenticatedUser();
      return formatJson({
        login: user.login,
        name: user.name,
        email: user.email,
        html_url: user.html_url,
        public_repos: user.public_repos,
        total_private_repos: user.total_private_repos,
      });
    } catch (err) {
      return formatError(err);
    }
  },
);

server.tool(
  "github_list_repos",
  "列出 GitHub 仓库。不传 username/org 时列出当前认证用户的仓库（需 GITHUB_TOKEN）；传入 username 或 org 时列出对应用户/组织的公开仓库。",
  {
    username: z.string().optional().describe("GitHub 用户名（可选）"),
    org: z.string().optional().describe("GitHub 组织名（可选）"),
    sort: z
      .enum(["created", "updated", "pushed", "full_name"])
      .optional()
      .describe("排序方式，默认 updated"),
    direction: z.enum(["asc", "desc"]).optional().describe("排序方向，默认 desc"),
    per_page: z.number().int().min(1).max(100).optional().describe("每页数量，默认 20"),
    page: z.number().int().min(1).optional().describe("页码，默认 1"),
  },
  async (args) => {
    try {
      const repos = await github.listRepositories(args);
      return formatJson(
        repos.map((r) => ({
          full_name: r.full_name,
          description: r.description,
          private: r.private,
          language: r.language,
          stars: r.stargazers_count,
          default_branch: r.default_branch,
          updated_at: r.updated_at,
          html_url: r.html_url,
        })),
      );
    } catch (err) {
      return formatError(err);
    }
  },
);

server.tool(
  "github_get_repo",
  "获取指定 GitHub 仓库的详细信息（描述、默认分支、Star/Fork 数、主题标签等）。",
  {
    owner: z.string().min(1).describe("仓库所有者（用户名或组织名）"),
    repo: z.string().min(1).describe("仓库名称"),
  },
  async ({ owner, repo }) => {
    try {
      const data = await github.getRepository(owner, repo);
      return formatJson({
        full_name: data.full_name,
        description: data.description,
        private: data.private,
        default_branch: data.default_branch,
        language: data.language,
        stars: data.stargazers_count,
        forks: data.forks_count,
        open_issues: data.open_issues_count,
        topics: data.topics ?? [],
        updated_at: data.updated_at,
        html_url: data.html_url,
      });
    } catch (err) {
      return formatError(err);
    }
  },
);

server.tool(
  "github_search_repos",
  "按关键词搜索 GitHub 仓库（支持标准 GitHub 搜索语法，如 'mcp language:typescript'）。",
  {
    query: z.string().min(1).describe("搜索关键词或查询语句"),
    sort: z
      .enum(["stars", "forks", "help-wanted-issues", "updated"])
      .optional()
      .describe("排序字段"),
    order: z.enum(["asc", "desc"]).optional().describe("排序方向，默认 desc"),
    per_page: z.number().int().min(1).max(50).optional().describe("每页数量，默认 15"),
    page: z.number().int().min(1).optional().describe("页码，默认 1"),
  },
  async (args) => {
    try {
      const res = await github.searchRepositories(args);
      return formatJson({
        total_count: res.total_count,
        items: res.items.map((r) => ({
          full_name: r.full_name,
          description: r.description,
          language: r.language,
          stars: r.stargazers_count,
          default_branch: r.default_branch,
          html_url: r.html_url,
        })),
      });
    } catch (err) {
      return formatError(err);
    }
  },
);

server.tool(
  "github_get_contents",
  "读取仓库中的目录列表或单个文件内容（自动解码 UTF-8 文本并返回文件 sha）。",
  {
    owner: z.string().min(1).describe("仓库所有者"),
    repo: z.string().min(1).describe("仓库名称"),
    path: z
      .string()
      .optional()
      .describe("文件或目录路径，留空表示仓库根目录"),
    ref: z
      .string()
      .optional()
      .describe("分支名、Tag 或 Commit SHA（可选，默认使用仓库默认分支）"),
  },
  async ({ owner, repo, path, ref }) => {
    try {
      const result = await github.getContents(owner, repo, path ?? "", ref);
      if (Array.isArray(result)) {
        return formatJson({
          type: "directory",
          path: path ?? "",
          entries: result.map((item) => ({
            name: item.name,
            path: item.path,
            type: item.type,
            size: item.size,
            sha: item.sha,
          })),
        });
      }

      return formatJson({
        type: result.type,
        name: result.name,
        path: result.path,
        size: result.size,
        sha: result.sha,
        html_url: result.html_url,
        content: result.decoded_content ?? result.content ?? "",
      });
    } catch (err) {
      return formatError(err);
    }
  },
);

server.tool(
  "github_create_or_update_file",
  "在指定仓库中创建或更新单个文件并提交 Commit（需要具备写权限的 GITHUB_TOKEN）。更新已有文件时如未传 sha 会自动获取。",
  {
    owner: z.string().min(1).describe("仓库所有者"),
    repo: z.string().min(1).describe("仓库名称"),
    path: z.string().min(1).describe("目标文件路径，例如 'README.md' 或 'src/app.ts'"),
    content: z.string().describe("完整的 UTF-8 文本文件内容"),
    message: z.string().min(1).describe("Commit 提交说明"),
    branch: z.string().optional().describe("目标分支（可选，默认仓库默认分支）"),
    sha: z
      .string()
      .optional()
      .describe("更新已有文件时的 Blob SHA（可选，留空会自动探测）"),
  },
  async (args) => {
    try {
      const res = await github.createOrUpdateFile(args);
      return formatJson({
        path: res.content.path,
        sha: res.content.sha,
        file_url: res.content.html_url,
        commit_sha: res.commit.sha,
        commit_url: res.commit.html_url,
        commit_message: res.commit.message,
      });
    } catch (err) {
      return formatError(err);
    }
  },
);

server.tool(
  "github_search_code",
  "在 GitHub 上搜索代码片段（需要 GITHUB_TOKEN）。支持按仓库、语言、路径过滤，并返回匹配的代码上下文。",
  {
    query: z.string().min(1).describe("要搜索的代码关键词"),
    repo: z
      .string()
      .optional()
      .describe("限定仓库，格式为 'owner/repo'（可选）"),
    language: z.string().optional().describe("限定编程语言，例如 'typescript'（可选）"),
    path: z.string().optional().describe("限定文件路径前缀，例如 'src/'（可选）"),
    per_page: z.number().int().min(1).max(50).optional().describe("每页数量，默认 15"),
    page: z.number().int().min(1).optional().describe("页码，默认 1"),
  },
  async (args) => {
    try {
      const res = await github.searchCode(args);
      return formatJson({
        total_count: res.total_count,
        items: res.items.map((item) => ({
          repository: item.repository.full_name,
          path: item.path,
          html_url: item.html_url,
          matches: (item.text_matches ?? []).map((m) => m.fragment),
        })),
      });
    } catch (err) {
      return formatError(err);
    }
  },
);

server.tool(
  "github_list_branches",
  "列出指定 GitHub 仓库的分支列表。",
  {
    owner: z.string().min(1).describe("仓库所有者"),
    repo: z.string().min(1).describe("仓库名称"),
    per_page: z.number().int().min(1).max(100).optional().describe("每页数量，默认 30"),
    page: z.number().int().min(1).optional().describe("页码，默认 1"),
  },
  async ({ owner, repo, per_page, page }) => {
    try {
      const branches = await github.listBranches(owner, repo, per_page, page);
      return formatJson(
        branches.map((b) => ({
          name: b.name,
          protected: b.protected,
          commit_sha: b.commit.sha,
        })),
      );
    } catch (err) {
      return formatError(err);
    }
  },
);

server.tool(
  "github_list_commits",
  "查看指定 GitHub 仓库的最近提交记录（可按分支或文件路径过滤）。",
  {
    owner: z.string().min(1).describe("仓库所有者"),
    repo: z.string().min(1).describe("仓库名称"),
    sha: z.string().optional().describe("分支名或起始 Commit SHA（可选）"),
    path: z.string().optional().describe("仅查看影响该路径的提交（可选）"),
    per_page: z.number().int().min(1).max(50).optional().describe("每页数量，默认 15"),
    page: z.number().int().min(1).optional().describe("页码，默认 1"),
  },
  async (args) => {
    try {
      const commits = await github.listCommits(args);
      return formatJson(
        commits.map((c) => ({
          sha: c.sha,
          message: c.commit.message,
          author: c.author?.login ?? c.commit.author?.name ?? "unknown",
          date: c.commit.author?.date ?? null,
          html_url: c.html_url,
        })),
      );
    } catch (err) {
      return formatError(err);
    }
  },
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    `[github-mcp] Server running on stdio (token configured: ${github.hasToken()})`,
  );
}

main().catch((err) => {
  console.error("[github-mcp] Fatal error:", err);
  process.exit(1);
});

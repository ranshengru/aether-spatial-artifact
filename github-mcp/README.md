# GitHub MCP Server

基于 TypeScript 与官方 `@modelcontextprotocol/sdk` 实现的轻量级 GitHub MCP Server（Stdio 传输），支持在 Antigravity 或其他 MCP 客户端中连接 GitHub 仓库与代码。

## 已提供的工具

| 工具名 | 功能 | 是否需要 Token |
| :--- | :--- | :--- |
| `github_whoami` | 获取当前认证用户信息，验证连接 | 是 |
| `github_list_repos` | 列出个人、指定用户或组织的仓库 | 个人仓库需要 |
| `github_get_repo` | 获取指定仓库详细信息 | 私有仓库需要 |
| `github_search_repos` | 按关键词搜索仓库 | 可选（有 Token 限额更高） |
| `github_get_contents` | 读取目录列表或单个文件内容 | 私有仓库需要 |
| `github_create_or_update_file` | 创建或更新仓库文件并提交 Commit | 是 |
| `github_search_code` | 搜索代码片段（支持按仓库/语言/路径过滤） | 是 |
| `github_list_branches` | 列出仓库分支 | 私有仓库需要 |
| `github_list_commits` | 查看最近提交记录 | 私有仓库需要 |

## 构建

```bash
npm install
npm run build
```

## 获取并配置 GitHub Token

1. 打开 [GitHub Personal Access Tokens](https://github.com/settings/tokens?type=beta)（Fine-grained token）或 [Classic Tokens](https://github.com/settings/tokens)。
2. 生成 Token（如需读写私有仓库或提交代码，请授予对应仓库的 `Contents: Read and write` 权限；Classic Token 勾选 `repo`）。
3. 打开 Antigravity 全局配置文件 `~/.gemini/config/mcp_config.json`，将 `GITHUB_TOKEN` 替换为你的真实 Token：

```json
{
  "mcpServers": {
    "github-mcp": {
      "command": "node",
      "args": ["e:/trae_project/github-mcp/dist/index.js"],
      "env": {
        "GITHUB_TOKEN": "ghp_your_token_here"
      }
    }
  }
}
```

保存后在 Antigravity 的 **Additional Options (...) > MCP Servers** 中刷新或重启会话即可生效。

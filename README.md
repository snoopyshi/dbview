# DBView

个人用的 MySQL / MariaDB 桌面查询客户端（Tauri 2 + React + TypeScript）。

**v1 / v1.1 / v1.2 / v1.3 / v1.4 已完成。** 说明见 [`docs/v1/features.md`](docs/v1/features.md)、[`docs/v1.1/features.md`](docs/v1.1/features.md)、[`docs/v1.2/features.md`](docs/v1.2/features.md)、[`docs/v1.3/features.md`](docs/v1.3/features.md)、[`docs/v1.4/features.md`](docs/v1.4/features.md)。

## 开发

```bash
pnpm install
pnpm tauri dev
```

仅前端：`pnpm dev`。生产构建：`pnpm tauri build`。

## 检查

- 前端类型检查与打包：`pnpm build`（`tsc && vite build`）
- 单元测试：`pnpm test`（有则跑）

## 说明

- 连接密码存在应用数据目录的 `passwords.json`，不进 `connections.json`，也不在 UI 明文展示。
- 编辑器字体和字号存在同一目录的 `settings.json`。
- 查询历史在 `query-history.json`，SQL 标签工作区在 `workspace.json`；这两份文件都不含密码。
- 本机 MCP 地址为 `http://127.0.0.1:17830/mcp`，令牌在应用数据目录的 `mcp-token`。窗口「视图 → 本机 MCP…」可查看、复制，并可开关 MCP；开关状态写在 `settings.json`。
- Agent 协作约定见 [`AGENTS.md`](AGENTS.md)。

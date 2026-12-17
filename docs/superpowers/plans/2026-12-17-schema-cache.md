# 对象树磁盘缓存 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** 打开连接时优先读取本地 schema 缓存，并提供 Refresh 强制重拉。

**Architecture:** `list_schema` 先读 `schema-cache/{connectionId}.json`；未命中或损坏再全量查询并落盘。`refresh_schema` 始终重拉并覆盖缓存。

**Tech Stack:** 现有 Tauri 命令、serde_json、React。

## Global Constraints

- 依据 `docs/superpowers/specs/2026-12-17-schema-cache-design.md`
- 缓存文件不含密码
- 不提交 git，除非用户要求

### Task 1: 缓存读写

- Create `src-tauri/src/schema_cache.rs`
- 测试：写入后读回；损坏文件视为未命中；删除不存在文件成功

### Task 2: 命令与失效

- Modify `commands.rs`、`lib.rs`、`models.rs`
- `list_schema` / `refresh_schema`
- 删除连接、编辑关键字段时删缓存

### Task 3: 前端 Refresh

- Modify `api.ts`、`App.tsx`、`Sidebar.tsx`、`workspace.css`
- Refresh 失败保留旧树
- `pnpm build` + `cargo test`

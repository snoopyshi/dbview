# 连接心跳与自动重连 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** 已打开会话每 30 秒 `SELECT 1`；失败后自动重连一次；前端根据事件保持或清除连接状态。

**Architecture:** Rust 持有唯一会话和心跳任务。忙则跳过本轮。重连期间命令等待，不把中间态报成未连接。SQL 不自动重放。

**Tech Stack:** 现有 Tauri 命令与事件、mysql_async 查询、React。

## Global Constraints

- 依据 `docs/superpowers/specs/2026-12-17-connection-heartbeat-design.md`
- 默认同隔 30 秒；验证可用 `DBVIEW_HEARTBEAT_SECS` 临时改短
- 不提交 git，除非用户要求

### Task 1: 后端心跳与重连

- Modify: `src-tauri/src/mysql.rs`、`commands.rs`、`models.rs`、`lib.rs`
- `Session::ping` 执行 `SELECT 1`
- 会话槽位：`Empty` / `Live` / `Reconnecting`
- `connect` 成功后启动心跳；`disconnect` / 删除当前连接时停止
- ping 失败或命令发现断线：用原连接 id + 本机保存的密码重连一次
- 成功发 `session-restored`；失败发 `session-lost`
- 命令因断线失败且重连成功时，返回「连接已恢复，请重新执行」，不重放 SQL

### Task 2: 前端事件

- Modify: `src/App.tsx`、`src/api.ts`、`src/types.ts`
- 监听 `session-restored` / `session-lost`
- 仅处理当前连接 id；主动断开后忽略过期失败事件
- 重连成功保持已连接；失败则清会话界面并提示重新打开连接

### Task 3: 验证

- `cargo test` + `pnpm build`
- 尽量在桌面窗口验证空闲后仍可查询；能杀会话时再验证自动重连

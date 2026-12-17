# 执行 SQL 与结果展示 Implementation Plan

> **For agentic workers:** Implement task-by-task. Do not commit unless the user asks.

**Goal:** 在已打开会话上执行 SQL，并在结果区展示真实结果。

**Architecture:** 前端按选区或全文拆分语句，逐条调用 `execute_sql`；后端一次执行一条，失败即停。

**Tech Stack:** 现有 Tauri 命令、mysql_async、React。

## Global Constraints

- 依据 `docs/superpowers/specs/2026-12-17-sql-execution-design.md`
- 不做危险语句确认、语法高亮
- 不提交 git，除非用户要求

### Task 1: 后端执行

- Modify `models.rs`、`mysql.rs`、`commands.rs`、`lib.rs`
- 新增 `execute_sql`
- 结果集最多 1000 行；`NULL` / 二进制按规格转字符串
- 测试：值格式化；有库时跑 live SELECT / 错误 SQL

### Task 2: 前端拆分与结果区

- Create `src/sql/splitSql.ts`
- Modify `api.ts`、`types.ts`、`SqlConsole.tsx`、`ResultsPanel.tsx`、`App.tsx`、`workspace.css`
- 选区优先；多语句顺序执行；失败保留已成功结果
- 单击单元格复制

### Task 3: 验证

- `cargo test` + `pnpm build`
- `pnpm tauri dev` 下做 SELECT / 多语句 / 错误 / 截断 / 复制

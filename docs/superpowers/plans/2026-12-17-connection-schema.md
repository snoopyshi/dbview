# 连接与对象树 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 mock 连接和对象树换成真实 MySQL/MariaDB 连接、本机保存、系统钥匙串密码，以及连上后的真实库表树。

**Architecture:** React 通过 `invoke` 调 Tauri 命令。Rust 把连接元数据写入应用数据目录的 `connections.json`，密码写入系统钥匙串，进程内只保留一个 MySQL 会话。`list_schema` 一次返回当前会话可见的库、表/视图和列。

**Tech Stack:** Tauri 2、React 19、`mysql_async`、`keyring`、`tokio`、`serde`。

## Global Constraints

- 依据 `docs/superpowers/specs/2026-12-17-connection-schema-design.md` 与 `docs/v1/features.md`。
- `connections.json` 不得出现密码字段。
- 钥匙串服务名：`com.lumingshi.dbview`；账户名：连接 `id`。
- 同一时间只保持一个数据库会话。
- 本切片不接真实 SQL 执行；点击执行提示「SQL 执行尚未接入」。
- 启动读取已保存连接，不自动连库。
- 非 Tauri 环境提示需在桌面窗口中使用。
- 不提交 git，除非用户明确要求。

## File Structure

- Create: `src-tauri/src/models.rs` — 前后端共用的连接/schema 数据结构
- Create: `src-tauri/src/store.rs` — `connections.json` 读写
- Create: `src-tauri/src/secrets.rs` — 钥匙串读写
- Create: `src-tauri/src/mysql.rs` — 测连、会话、schema 查询
- Create: `src-tauri/src/commands.rs` — Tauri 命令与 `AppState`
- Modify: `src-tauri/src/lib.rs` — 注册模块、状态和命令
- Modify: `src-tauri/Cargo.toml` — 新增依赖
- Create: `src/types.ts` — 前端类型
- Create: `src/api.ts` — `invoke` 封装
- Modify: `src/App.tsx`、`src/components/Sidebar.tsx`、`src/components/ConnectionDialog.tsx`、`src/styles/workspace.css`
- Keep: `src/mock/data.ts` 仅保留 SQL 占位常量（若仍被引用）；连接/树不再走 mock

---

### Task 1: 连接存储（JSON，无密码）

**Files:**
- Create: `src-tauri/src/models.rs`
- Create: `src-tauri/src/store.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: `src-tauri/src/store.rs` 内 `#[cfg(test)]`

**Interfaces:**
- Produces:
  - `ConnectionRecord { id, name, host, port, database, username, ssl }`
  - `load_connections(path) -> Result<Vec<ConnectionRecord>, String>`
  - `save_connections(path, records) -> Result<(), String>`
  - JSON 序列化结果不含 `password`

- [ ] **Step 1: 写失败测试** — 保存后再读回；写出的 JSON 字符串不含 `password`
- [ ] **Step 2: `cargo test --manifest-path src-tauri/Cargo.toml store::`** 确认失败
- [ ] **Step 3: 实现 models + store**
- [ ] **Step 4: 再跑测试，确认通过**

---

### Task 2: 钥匙串封装

**Files:**
- Create: `src-tauri/src/secrets.rs`

**Interfaces:**
- Produces:
  - `KEYRING_SERVICE = "com.lumingshi.dbview"`
  - `set_password(id, password)`
  - `get_password(id)`
  - `delete_password(id)` — 条目不存在视为成功

- [ ] **Step 1: 实现 keyring 封装；单元测试用内存 fake，不在 CI 里弹系统钥匙串**
- [ ] **Step 2: `save_connection` 路径保证：密码只进 secrets，不进 JSON**

---

### Task 3: MySQL 会话与 schema

**Files:**
- Create: `src-tauri/src/mysql.rs`
- Modify: `src-tauri/Cargo.toml`

**Interfaces:**
- Produces:
  - `test_connection(params) -> Result<(), String>`
  - `Session::connect(record, password) -> Result<Session, String>`
  - `Session::list_schema() -> Result<Vec<SchemaDatabase>, String>`
  - `format_mysql_error` 尽量带错误码和原文
  - `SchemaDatabase { name, tables: [{ name, kind, columns: [{ name, data_type, nullable, primary_key }] }] }`

查询：

```sql
SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME;
SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME;
SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION;
```

- [ ] **Step 1: 加入 `mysql_async`（含 rustls）、`tokio`**
- [ ] **Step 2: 实现 test/connect/list_schema**
- [ ] **Step 3: `cargo check --manifest-path src-tauri/Cargo.toml`**

---

### Task 4: Tauri 命令

**Files:**
- Create: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs`

**Interfaces:**
- `AppState { store_path, session: Mutex<Option<LiveSession>> }`
- Commands: `list_connections`, `save_connection`, `delete_connection`, `test_connection`, `connect`, `disconnect`, `list_schema`
- `save_connection` 入参含可选 `id` 与 `password`；`id` 空则新建；编辑时密码空则保留原密码
- `connect` 先断开旧会话再连
- `delete_connection` 若删的是当前会话则先断开

- [ ] **Step 1: 注册命令，去掉脚手架 `greet`**
- [ ] **Step 2: `cargo check`**

---

### Task 5: 前端接线

**Files:**
- Create: `src/types.ts`, `src/api.ts`
- Modify: `src/App.tsx`, `src/components/Sidebar.tsx`, `src/components/ConnectionDialog.tsx`, `src/styles/workspace.css`

**Interfaces:**
- `src/api.ts` 导出与命令同名的 async 函数
- Sidebar：编辑/删除入口；树按数据库→表→列渲染；列 meta 为 `类型 · NULL|NOT NULL · PK?`
- ConnectionDialog：支持新建/编辑；编辑时密码可空；测试走 `test_connection`

- [ ] **Step 1: 启动 `list_connections`，失败显示读取错误**
- [ ] **Step 2: 连接/断开/切库后刷新 `list_schema`**
- [ ] **Step 3: 执行 SQL 显示「SQL 执行尚未接入」**
- [ ] **Step 4: `pnpm build`**

---

### Task 6: 验证

- [ ] **Step 1: `cargo test --manifest-path src-tauri/Cargo.toml`**
- [ ] **Step 2: `pnpm build`**
- [ ] **Step 3: 若本机 MySQL 可启动，用临时实例验证测连、保存、对象树；否则在完成说明里写明未做真库点击验证**

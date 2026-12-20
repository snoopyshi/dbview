# DBView v1.4 功能

**状态：已实现（shipped-ready）**

v1.4 在已启动的 DBView 上提供本机 MCP，让 Cursor 等 Agent 使用已保存连接执行 SQL。窗口不必先打开数据库会话。

## 范围

- DBView 可在本机提供 HTTP MCP，只监听 `127.0.0.1`，请求必须带本机令牌。默认开启；可在「本机 MCP」中关闭，选择会保存到下次启动。
- Agent 指定已保存连接。MCP 按连接维护独立会话，不复用、不打断窗口当前会话。
- 工具：`list_connections`、`list_schema`、`execute_sql`。
- MCP 调用不改当前 Tab、结果区，也不写入查询历史。
- `execute_sql` 允许只读语句、`INSERT`、带 `WHERE` 的 `UPDATE`。

## 工具

- `list_connections`：返回已保存连接的 id、名称、主机、端口、默认数据库、用户名、SSL。不含密码。
- `list_schema`：传入连接 id，返回库、表、视图、列、索引。字段与窗口对象树一致。
- `execute_sql`：传入连接 id 和 SQL。查询返回列、行、截断标记、耗时；写入返回影响行数、耗时和服务器消息。失败返回错误信息。结果最多 1000 行，并标明是否截断。

## 会话

- 同一连接的后续 MCP 调用复用已打开会话。
- 窗口断开或切换连接，不影响 MCP 会话。
- MCP 会话断开后，下次调用再重连；不改窗口状态。
- 应用退出时关闭全部 MCP 会话。

## 执行规则

允许：

- `SELECT`、`SHOW`、`DESCRIBE`、`DESC`、`EXPLAIN`
- `WITH ... SELECT`
- `INSERT`
- 带 `WHERE` 的 `UPDATE`

拒绝：

- 没有 `WHERE` 的 `UPDATE`
- `DELETE`、`REPLACE`、`CREATE`、`ALTER`、`DROP`、`TRUNCATE`、`GRANT`、`LOAD` 及其他未列入允许范围的语句

多条语句时，只要有一条不被允许，整次调用失败，一条都不执行。

## 本机接入

- 固定端口 `17830`，地址为 `http://127.0.0.1:17830/mcp`。
- 令牌保存在应用数据目录的 `mcp-token`，不写入 `connections.json`，不出现在连接表单。
- 窗口提供查看或复制 MCP 地址和令牌的入口，并可开关 MCP。
- 关闭后立即停止监听并断开 MCP 会话；地址和令牌仍可查看或复制。
- 无令牌或令牌错误时拒绝调用。应用未启动或 MCP 已关闭时该地址不可用。

## 明确不做

- stdio 转发进程
- 应用未启动时由 MCP 直连数据库
- `DELETE`、DDL 和其他未允许语句
- 把 Agent 查询同步到工作台或历史
- PostgreSQL、SSH

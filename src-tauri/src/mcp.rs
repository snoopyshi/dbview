use crate::mcp_token::{bearer_token, tokens_match};
use crate::models::{ConnectionRecord, SchemaDatabase, SqlStatementResult};
use crate::mysql::{self, Session};
use crate::secrets::{FileSecretStore, SecretStore};
use crate::sql_allow::ensure_mcp_sql_allowed;
use crate::sql_split::split_sql;
use crate::store::load_connections;
use axum::extract::Request;
use axum::http::{header, StatusCode};
use axum::middleware::{self, Next};
use axum::response::Response;
use axum::Router;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{
    CallToolResult, ContentBlock, ProtocolVersion, ServerCapabilities, ServerConfig,
};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{schemars, tool, tool_handler, tool_router, ErrorData as McpError, ServerHandler};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::Mutex;

pub const MCP_HOST: &str = "127.0.0.1";
pub const MCP_PORT: u16 = 17830;
pub const MCP_PATH: &str = "/mcp";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpInfo {
    pub url: String,
    pub token: String,
    pub enabled: bool,
    pub listening: bool,
    pub error: Option<String>,
}

pub struct McpRuntime {
    pub store_path: PathBuf,
    pub secrets: FileSecretStore,
    pub token: String,
    sessions: Mutex<HashMap<String, Arc<Mutex<Session>>>>,
    status: std::sync::Mutex<McpStatus>,
    shutdown_tx: std::sync::Mutex<Option<tokio::sync::oneshot::Sender<()>>>,
}

#[derive(Clone)]
struct McpStatus {
    enabled: bool,
    listening: bool,
    error: Option<String>,
}

impl McpRuntime {
    pub fn new(store_path: PathBuf, secrets_path: PathBuf, token: String) -> Self {
        Self {
            store_path,
            secrets: FileSecretStore::new(secrets_path),
            token,
            sessions: Mutex::new(HashMap::new()),
            status: std::sync::Mutex::new(McpStatus {
                enabled: true,
                listening: false,
                error: None,
            }),
            shutdown_tx: std::sync::Mutex::new(None),
        }
    }

    pub fn info(&self) -> McpInfo {
        let status = self.status.lock().unwrap_or_else(|err| err.into_inner());
        McpInfo {
            url: format!("http://{MCP_HOST}:{MCP_PORT}{MCP_PATH}"),
            token: self.token.clone(),
            enabled: status.enabled,
            listening: status.listening,
            error: status.error.clone(),
        }
    }

    pub fn set_enabled(&self, enabled: bool) {
        let mut status = self.status.lock().unwrap_or_else(|err| err.into_inner());
        status.enabled = enabled;
        if !enabled {
            status.error = None;
        }
    }

    fn set_status(&self, listening: bool, error: Option<String>) {
        let mut status = self.status.lock().unwrap_or_else(|err| err.into_inner());
        status.listening = listening;
        status.error = error;
    }

    fn take_shutdown(&self) -> Option<tokio::sync::oneshot::Sender<()>> {
        self.shutdown_tx
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .take()
    }

    fn store_shutdown(&self, tx: tokio::sync::oneshot::Sender<()>) {
        *self
            .shutdown_tx
            .lock()
            .unwrap_or_else(|err| err.into_inner()) = Some(tx);
    }

    pub async fn drop_session(&self, connection_id: &str) {
        let session = {
            let mut sessions = self.sessions.lock().await;
            sessions.remove(connection_id)
        };
        if let Some(session) = session {
            if let Ok(mutex) = Arc::try_unwrap(session) {
                let _ = mutex.into_inner().disconnect().await;
            }
        }
    }

    async fn connection_record(&self, connection_id: &str) -> Result<ConnectionRecord, String> {
        load_connections(&self.store_path)?
            .into_iter()
            .find(|item| item.id == connection_id)
            .ok_or_else(|| "连接不存在".to_string())
    }

    async fn session_for(&self, connection_id: &str) -> Result<Arc<Mutex<Session>>, String> {
        {
            let sessions = self.sessions.lock().await;
            if let Some(session) = sessions.get(connection_id) {
                return Ok(session.clone());
            }
        }

        let record = self.connection_record(connection_id).await?;
        let password = self.secrets.get_password(&record.id)?;
        let session = Session::connect(&record, &password).await?;
        let mut sessions = self.sessions.lock().await;
        if let Some(existing) = sessions.get(connection_id) {
            let _ = session.disconnect().await;
            return Ok(existing.clone());
        }
        let session = Arc::new(Mutex::new(session));
        sessions.insert(connection_id.to_string(), session.clone());
        Ok(session)
    }

    async fn reconnect(&self, connection_id: &str) -> Result<Arc<Mutex<Session>>, String> {
        self.drop_session(connection_id).await;
        self.session_for(connection_id).await
    }

    pub async fn list_connections(&self) -> Result<Vec<ConnectionRecord>, String> {
        load_connections(&self.store_path)
    }

    pub async fn list_schema(&self, connection_id: &str) -> Result<Vec<SchemaDatabase>, String> {
        match self.list_schema_once(connection_id).await {
            Ok(schema) => Ok(schema),
            Err(err) if mysql::is_connection_lost(&err) => {
                self.reconnect(connection_id).await?;
                self.list_schema_once(connection_id).await
            }
            Err(err) => Err(err),
        }
    }

    async fn list_schema_once(&self, connection_id: &str) -> Result<Vec<SchemaDatabase>, String> {
        let session = self.session_for(connection_id).await?;
        let mut guard = session.lock().await;
        guard.list_schema().await
    }

    pub async fn execute_sql(
        &self,
        connection_id: &str,
        sql: &str,
    ) -> Result<Vec<SqlStatementResult>, String> {
        let statements = split_sql(sql);
        ensure_mcp_sql_allowed(&statements)?;
        match self.execute_statements(connection_id, &statements).await {
            Ok(results) => Ok(results),
            Err(err) if mysql::is_connection_lost(&err) => {
                self.reconnect(connection_id).await?;
                self.execute_statements(connection_id, &statements).await
            }
            Err(err) => Err(err),
        }
    }

    async fn execute_statements(
        &self,
        connection_id: &str,
        statements: &[String],
    ) -> Result<Vec<SqlStatementResult>, String> {
        let session = self.session_for(connection_id).await?;
        let mut guard = session.lock().await;
        let mut results = Vec::new();
        for statement in statements {
            results.extend(guard.execute_sql(statement).await?);
        }
        Ok(results)
    }

    pub async fn stop(&self) {
        if let Some(tx) = self.take_shutdown() {
            let _ = tx.send(());
        }
        for _ in 0..40 {
            let listening = self.info().listening;
            let still_running = self
                .shutdown_tx
                .lock()
                .unwrap_or_else(|err| err.into_inner())
                .is_some();
            if !listening && !still_running {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
        self.drop_all_sessions().await;
        self.set_status(false, None);
    }

    pub async fn start(self: &Arc<Self>) {
        if self.info().listening {
            return;
        }
        spawn(self.clone());
        for _ in 0..40 {
            let info = self.info();
            if info.listening || info.error.is_some() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
    }

    async fn drop_all_sessions(&self) {
        let sessions = {
            let mut guard = self.sessions.lock().await;
            guard.drain().map(|(_, session)| session).collect::<Vec<_>>()
        };
        for session in sessions {
            if let Ok(mutex) = Arc::try_unwrap(session) {
                let _ = mutex.into_inner().disconnect().await;
            }
        }
    }

    pub async fn shutdown(&self) {
        self.stop().await;
    }
}

#[derive(Clone)]
#[allow(dead_code)]
struct DbViewMcp {
    runtime: Arc<McpRuntime>,
    tool_router: ToolRouter<Self>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct ConnectionIdArgs {
    /// Saved DBView connection id
    connection_id: String,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct ExecuteSqlArgs {
    /// Saved DBView connection id
    connection_id: String,
    /// One or more SQL statements
    sql: String,
}

#[tool_router]
impl DbViewMcp {
    fn new(runtime: Arc<McpRuntime>) -> Self {
        Self {
            runtime,
            tool_router: Self::tool_router(),
        }
    }

    #[tool(description = "List saved DBView connections without passwords")]
    async fn list_connections(&self) -> Result<CallToolResult, McpError> {
        match self.runtime.list_connections().await {
            Ok(connections) => json_result(&connections),
            Err(err) => Ok(error_result(err)),
        }
    }

    #[tool(description = "List databases, tables, views, columns, and indexes for a saved connection")]
    async fn list_schema(
        &self,
        Parameters(args): Parameters<ConnectionIdArgs>,
    ) -> Result<CallToolResult, McpError> {
        match self.runtime.list_schema(&args.connection_id).await {
            Ok(schema) => json_result(&schema),
            Err(err) => Ok(error_result(err)),
        }
    }

    #[tool(description = "Execute allowed SQL on a saved connection: read queries, INSERT, and UPDATE with WHERE")]
    async fn execute_sql(
        &self,
        Parameters(args): Parameters<ExecuteSqlArgs>,
    ) -> Result<CallToolResult, McpError> {
        match self
            .runtime
            .execute_sql(&args.connection_id, &args.sql)
            .await
        {
            Ok(results) => json_result(&results),
            Err(err) => Ok(error_result(err)),
        }
    }
}

#[tool_handler]
impl ServerHandler for DbViewMcp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(rmcp::model::Implementation::from_build_env())
            .with_protocol_version(ProtocolVersion::V_2024_11_05)
            .with_instructions(
                "DBView local MCP. Use list_connections, list_schema, and execute_sql. Passwords are never returned.".to_string(),
            )
    }
}

fn json_result<T: Serialize>(value: &T) -> Result<CallToolResult, McpError> {
    let text = serde_json::to_string_pretty(value)
        .map_err(|err| McpError::internal_error(err.to_string(), None))?;
    Ok(CallToolResult::success(vec![ContentBlock::text(text)]))
}

fn error_result(message: String) -> CallToolResult {
    CallToolResult::error(vec![ContentBlock::text(message)])
}

#[derive(Clone)]
struct AuthState {
    token: String,
}

async fn require_token(
    axum::extract::State(auth): axum::extract::State<AuthState>,
    request: Request,
    next: Next,
) -> Result<Response, StatusCode> {
    let header = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok());
    match bearer_token(header) {
        Some(token) if tokens_match(&auth.token, token) => Ok(next.run(request).await),
        _ => Err(StatusCode::UNAUTHORIZED),
    }
}

pub async fn serve(runtime: Arc<McpRuntime>) -> Result<(), String> {
    let addr: SocketAddr = format!("{MCP_HOST}:{MCP_PORT}")
        .parse()
        .map_err(|e| format!("MCP 地址无效: {e}"))?;
    serve_on(runtime, addr).await
}

pub async fn serve_on(runtime: Arc<McpRuntime>, addr: SocketAddr) -> Result<(), String> {
    if !addr.ip().is_loopback() {
        return Err("MCP 只能监听本机回环地址".into());
    }

    let factory_runtime = runtime.clone();
    let service = StreamableHttpService::new(
        move || Ok(DbViewMcp::new(factory_runtime.clone())),
        LocalSessionManager::default().into(),
        StreamableHttpServerConfig::default(),
    );

    let auth = AuthState {
        token: runtime.token.clone(),
    };
    let router = Router::new()
        .route_service(MCP_PATH, service)
        .layer(middleware::from_fn_with_state(auth, require_token));

    let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel();
    runtime.store_shutdown(shutdown_tx);

    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(listener) => listener,
        Err(err) => {
            let _ = runtime.take_shutdown();
            return Err(format!("无法启动 MCP 服务: {err}"));
        }
    };
    runtime.set_status(true, None);
    let serve_result = axum::serve(listener, router)
        .with_graceful_shutdown(async move {
            let _ = shutdown_rx.await;
        })
        .await
        .map_err(|e| format!("MCP 服务已停止: {e}"));
    let _ = runtime.take_shutdown();
    runtime.set_status(false, None);
    serve_result
}

pub fn spawn(runtime: Arc<McpRuntime>) {
    if runtime.info().listening {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if let Err(err) = serve(runtime.clone()).await {
            runtime.set_status(false, Some(err));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp_token::load_or_create_token;
    use crate::models::ConnectionRecord;
    use crate::secrets::SecretStore;
    use crate::store::save_connections;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    fn temp_dir(prefix: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "{prefix}-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    async fn http_post(
        addr: SocketAddr,
        auth: Option<&str>,
        session: Option<&str>,
        body: &str,
    ) -> (u16, String) {
        let mut stream = tokio::net::TcpStream::connect(addr).await.expect("connect");
        let mut request = format!(
            "POST {MCP_PATH} HTTP/1.1\r\nHost: {MCP_HOST}\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nConnection: close\r\nContent-Length: {}\r\n",
            body.len()
        );
        if let Some(token) = auth {
            request.push_str(&format!("Authorization: Bearer {token}\r\n"));
        }
        if let Some(session) = session {
            request.push_str(&format!("mcp-session-id: {session}\r\n"));
        }
        request.push_str("\r\n");
        request.push_str(body);
        stream
            .write_all(request.as_bytes())
            .await
            .expect("write request");
        let mut buf = Vec::new();
        let _ = tokio::time::timeout(
            std::time::Duration::from_secs(2),
            stream.read_to_end(&mut buf),
        )
        .await;
        let text = String::from_utf8_lossy(&buf).into_owned();
        let status = text
            .split_whitespace()
            .nth(1)
            .and_then(|value| value.parse().ok())
            .unwrap_or(0);
        (status, text)
    }

    fn header_value(response: &str, name: &str) -> Option<String> {
        response.lines().find_map(|line| {
            let (key, value) = line.split_once(':')?;
            if key.eq_ignore_ascii_case(name) {
                Some(value.trim().to_string())
            } else {
                None
            }
        })
    }

    async fn start_server(runtime: Arc<McpRuntime>) -> SocketAddr {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);
        tokio::spawn(async move {
            let _ = serve_on(runtime, addr).await;
        });
        let mut last_err = None;
        for _ in 0..20 {
            match tokio::net::TcpStream::connect(addr).await {
                Ok(_) => {
                    last_err = None;
                    break;
                }
                Err(err) => {
                    last_err = Some(err);
                    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                }
            }
        }
        if let Some(err) = last_err {
            panic!("server did not start: {err}");
        }
        addr
    }

    #[tokio::test]
    async fn rejects_missing_and_wrong_tokens() {
        let dir = temp_dir("dbview-mcp-http");
        let token = load_or_create_token(&dir.join("mcp-token")).unwrap();
        let runtime = Arc::new(McpRuntime::new(
            dir.join("connections.json"),
            dir.join("passwords.json"),
            token.clone(),
        ));
        let addr = start_server(runtime).await;
        let body = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"0"}}}"#;

        let (missing, _) = http_post(addr, None, None, body).await;
        let (wrong, _) = http_post(addr, Some("nope"), None, body).await;
        let (ok, response) = http_post(addr, Some(&token), None, body).await;
        assert_eq!(missing, 401);
        assert_eq!(wrong, 401);
        assert_eq!(ok, 200, "{response}");
        assert!(
            response.contains("protocolVersion") || response.contains("serverInfo"),
            "{response}"
        );
        assert!(!response.contains("passwords.json"));
        assert!(!response.contains(&token));
    }

    #[tokio::test]
    async fn list_connections_omits_passwords() {
        let dir = temp_dir("dbview-mcp-list");
        let store_path = dir.join("connections.json");
        let secrets_path = dir.join("passwords.json");
        save_connections(
            &store_path,
            &[ConnectionRecord {
                id: "conn-1".into(),
                name: "local".into(),
                host: "127.0.0.1".into(),
                port: 3306,
                database: "app".into(),
                username: "app".into(),
                ssl: false,
            }],
        )
        .unwrap();
        let secrets = FileSecretStore::new(secrets_path.clone());
        secrets.set_password("conn-1", "super-secret-password").unwrap();

        let runtime = McpRuntime::new(store_path, secrets_path, "token".into());
        let connections = runtime.list_connections().await.unwrap();
        let json = serde_json::to_string(&connections).unwrap();
        assert_eq!(connections.len(), 1);
        assert_eq!(connections[0].id, "conn-1");
        assert!(!json.contains("super-secret-password"));
        assert!(!json.to_lowercase().contains("password"));
    }

    #[tokio::test]
    async fn execute_sql_rejects_disallowed_statements_before_connect() {
        let dir = temp_dir("dbview-mcp-sql");
        let runtime = McpRuntime::new(
            dir.join("connections.json"),
            dir.join("passwords.json"),
            "token".into(),
        );
        for sql in [
            "DELETE FROM t WHERE id = 1",
            "UPDATE t SET name = 'a'",
            "DROP TABLE t",
            "SELECT 1; DELETE FROM t",
        ] {
            let err = runtime.execute_sql("missing", sql).await.unwrap_err();
            assert!(
                err.contains("拒绝") || err.contains("不允许") || err.contains("WHERE"),
                "{sql}: {err}"
            );
            assert!(!err.contains("连接不存在"), "{sql}: {err}");
        }
    }

    #[tokio::test]
    async fn authenticated_client_can_list_connections() {
        let dir = temp_dir("dbview-mcp-tools");
        let store_path = dir.join("connections.json");
        let secrets_path = dir.join("passwords.json");
        save_connections(
            &store_path,
            &[ConnectionRecord {
                id: "conn-1".into(),
                name: "local".into(),
                host: "127.0.0.1".into(),
                port: 3306,
                database: "app".into(),
                username: "app".into(),
                ssl: false,
            }],
        )
        .unwrap();
        FileSecretStore::new(secrets_path.clone())
            .set_password("conn-1", "super-secret-password")
            .unwrap();
        let token = load_or_create_token(&dir.join("mcp-token")).unwrap();
        let runtime = Arc::new(McpRuntime::new(store_path, secrets_path, token.clone()));
        let addr = start_server(runtime).await;

        let initialize = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"0"}}}"#;
        let (ok, response) = http_post(addr, Some(&token), None, initialize).await;
        assert_eq!(ok, 200, "{response}");
        let session = header_value(&response, "mcp-session-id");

        let initialized = r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#;
        let _ = http_post(addr, Some(&token), session.as_deref(), initialized).await;

        let list_tools = r#"{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}"#;
        let (tools_status, tools_body) =
            http_post(addr, Some(&token), session.as_deref(), list_tools).await;
        assert_eq!(tools_status, 200, "{tools_body}");
        assert!(tools_body.contains("list_connections"), "{tools_body}");
        assert!(tools_body.contains("list_schema"), "{tools_body}");
        assert!(tools_body.contains("execute_sql"), "{tools_body}");

        let call = r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_connections","arguments":{}}}"#;
        let (call_status, call_body) = http_post(addr, Some(&token), session.as_deref(), call).await;
        assert_eq!(call_status, 200, "{call_body}");
        assert!(call_body.contains("conn-1"), "{call_body}");
        assert!(!call_body.contains("super-secret-password"), "{call_body}");
        assert!(!call_body.to_lowercase().contains("password"), "{call_body}");

        let reject = r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"execute_sql","arguments":{"connection_id":"conn-1","sql":"DELETE FROM t WHERE id = 1"}}}"#;
        let (reject_status, reject_body) =
            http_post(addr, Some(&token), session.as_deref(), reject).await;
        assert_eq!(reject_status, 200, "{reject_body}");
        assert!(
            reject_body.contains("不允许") || reject_body.contains("DELETE"),
            "{reject_body}"
        );
        assert!(!reject_body.contains("super-secret-password"), "{reject_body}");
    }

    #[tokio::test]
    async fn info_reports_mcp_enabled_by_default() {
        let dir = temp_dir("dbview-mcp-enabled-default");
        let runtime = McpRuntime::new(
            dir.join("connections.json"),
            dir.join("passwords.json"),
            "token".into(),
        );
        let info = runtime.info();
        assert!(info.enabled);
        assert_eq!(info.token, "token");
        assert!(info.url.contains("/mcp"));
    }

    #[tokio::test]
    async fn stopping_mcp_releases_the_port_and_keeps_copyable_config() {
        let dir = temp_dir("dbview-mcp-stop");
        let token = load_or_create_token(&dir.join("mcp-token")).unwrap();
        let runtime = Arc::new(McpRuntime::new(
            dir.join("connections.json"),
            dir.join("passwords.json"),
            token.clone(),
        ));
        let addr = start_server(runtime.clone()).await;
        let body = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"0"}}}"#;
        let (ok, _) = http_post(addr, Some(&token), None, body).await;
        assert_eq!(ok, 200);

        runtime.stop().await;
        let info = runtime.info();
        assert!(!info.listening);
        assert_eq!(info.token, token);
        assert!(info.url.contains("/mcp"));

        let connect = tokio::net::TcpStream::connect(addr).await;
        assert!(connect.is_err(), "MCP port should be closed after stop");
    }

    #[tokio::test]
    async fn mcp_can_listen_again_after_stop() {
        let dir = temp_dir("dbview-mcp-restart");
        let token = load_or_create_token(&dir.join("mcp-token")).unwrap();
        let runtime = Arc::new(McpRuntime::new(
            dir.join("connections.json"),
            dir.join("passwords.json"),
            token.clone(),
        ));

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        drop(listener);

        let first = runtime.clone();
        tokio::spawn(async move {
            let _ = serve_on(first, addr).await;
        });
        wait_until_listening(addr).await;
        runtime.stop().await;

        let second = runtime.clone();
        tokio::spawn(async move {
            let _ = serve_on(second, addr).await;
        });
        wait_until_listening(addr).await;

        let body = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"0"}}}"#;
        let (ok, response) = http_post(addr, Some(&token), None, body).await;
        assert_eq!(ok, 200, "{response}");
        runtime.stop().await;
    }

    async fn wait_until_listening(addr: SocketAddr) {
        let mut last_err = None;
        for _ in 0..20 {
            match tokio::net::TcpStream::connect(addr).await {
                Ok(_) => return,
                Err(err) => {
                    last_err = Some(err);
                    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                }
            }
        }
        panic!("server did not start: {:?}", last_err);
    }
}

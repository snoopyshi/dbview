use crate::fonts::{self, SystemFont};
use crate::models::{
    ConnectionRecord, SaveConnectionInput, SchemaDatabase, SessionLostEvent, SessionRestoredEvent,
    SqlStatementResult, TestConnectionInput,
};
use crate::mysql::{self, Session};
use crate::query_history::{
    self, QueryHistoryEntry, delete_connection_history, list_connection_history, load_history,
    record_entry, save_history,
};
use crate::schema_cache::{
    LoadedSchemaCache, delete_schema_cache, load_schema_cache, save_schema_cache,
};
use crate::secrets::{FileSecretStore, SecretStore};
use crate::settings::{self, AppSettings};
use crate::store::{load_connections, save_connections};
use crate::workspace::{self, WorkspaceFile};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{Mutex, MutexGuard, Notify};

const DEFAULT_HEARTBEAT_SECS: u64 = 30;
const SESSION_RESTORED_EVENT: &str = "session-restored";
const SESSION_LOST_EVENT: &str = "session-lost";
const RESTORED_RETRY_MESSAGE: &str = "连接已恢复，请重新执行";

pub struct LiveSession {
    pub connection_id: String,
    pub session: Session,
}

pub enum SessionSlot {
    Empty,
    Live(LiveSession),
    Reconnecting { connection_id: String },
}

#[derive(Clone)]
pub struct InFlightQuery {
    pub connection_id: String,
    pub mysql_id: u32,
}

pub struct AppState {
    pub store_path: PathBuf,
    pub settings_path: PathBuf,
    pub history_path: PathBuf,
    pub workspace_path: PathBuf,
    pub cache_dir: PathBuf,
    pub secrets: FileSecretStore,
    pub mcp: std::sync::Arc<crate::mcp::McpRuntime>,
    pub live: Mutex<SessionSlot>,
    pub inflight: std::sync::Mutex<Option<InFlightQuery>>,
    pub session_changed: Notify,
    pub epoch: AtomicU64,
    pub app: AppHandle,
    pub system_fonts: std::sync::Mutex<Option<Vec<SystemFont>>>,
}

impl AppState {
    pub fn from_app(app: &AppHandle) -> Result<Self, String> {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("无法解析应用数据目录: {e}"))?;
        let token = crate::mcp_token::load_or_create_token(&dir.join("mcp-token"))?;
        Ok(Self {
            store_path: dir.join("connections.json"),
            settings_path: dir.join("settings.json"),
            history_path: dir.join("query-history.json"),
            workspace_path: dir.join("workspace.json"),
            cache_dir: dir.join("schema-cache"),
            secrets: FileSecretStore::new(dir.join("passwords.json")),
            mcp: std::sync::Arc::new(crate::mcp::McpRuntime::new(
                dir.join("connections.json"),
                dir.join("passwords.json"),
                token,
            )),
            live: Mutex::new(SessionSlot::Empty),
            inflight: std::sync::Mutex::new(None),
            session_changed: Notify::new(),
            epoch: AtomicU64::new(0),
            app: app.clone(),
            system_fonts: std::sync::Mutex::new(None),
        })
    }
}

fn new_id() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("conn-{millis}")
}

fn heartbeat_interval() -> Duration {
    std::env::var("DBVIEW_HEARTBEAT_SECS")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|secs| *secs > 0)
        .map(Duration::from_secs)
        .unwrap_or(Duration::from_secs(DEFAULT_HEARTBEAT_SECS))
}

fn inflight_lock(state: &AppState) -> std::sync::MutexGuard<'_, Option<InFlightQuery>> {
    state.inflight.lock().unwrap_or_else(|err| err.into_inner())
}

fn set_inflight(state: &AppState, value: Option<InFlightQuery>) {
    *inflight_lock(state) = value;
}

fn current_inflight(state: &AppState) -> Option<InFlightQuery> {
    inflight_lock(state).clone()
}

fn current_epoch(state: &AppState) -> u64 {
    state.epoch.load(Ordering::SeqCst)
}

fn bump_epoch(state: &AppState) -> u64 {
    let next = state.epoch.fetch_add(1, Ordering::SeqCst) + 1;
    state.session_changed.notify_waiters();
    next
}

async fn take_live_session(state: &AppState) -> Option<LiveSession> {
    let mut guard = state.live.lock().await;
    match std::mem::replace(&mut *guard, SessionSlot::Empty) {
        SessionSlot::Live(live) => Some(live),
        SessionSlot::Empty | SessionSlot::Reconnecting { .. } => None,
    }
}

async fn disconnect_live(state: &AppState) -> Result<(), String> {
    bump_epoch(state);
    if let Some(live) = take_live_session(state).await {
        live.session.disconnect().await?;
    }
    state.session_changed.notify_waiters();
    Ok(())
}

async fn lock_live<'a>(state: &'a AppState) -> Result<MutexGuard<'a, SessionSlot>, String> {
    loop {
        let notified = state.session_changed.notified();
        let guard = state.live.lock().await;
        match &*guard {
            SessionSlot::Live(_) => return Ok(guard),
            SessionSlot::Empty => return Err("当前没有打开的连接".into()),
            SessionSlot::Reconnecting { .. } => {
                drop(guard);
                notified.await;
            }
        }
    }
}

async fn current_connection_id(state: &AppState) -> Result<String, String> {
    let guard = lock_live(state).await?;
    match &*guard {
        SessionSlot::Live(live) => Ok(live.connection_id.clone()),
        SessionSlot::Empty | SessionSlot::Reconnecting { .. } => Err("当前没有打开的连接".into()),
    }
}

fn emit_restored(app: &AppHandle, connection_id: &str) {
    let _ = app.emit(
        SESSION_RESTORED_EVENT,
        SessionRestoredEvent {
            connection_id: connection_id.to_string(),
        },
    );
}

fn emit_lost(app: &AppHandle, connection_id: &str, message: String) {
    let _ = app.emit(
        SESSION_LOST_EVENT,
        SessionLostEvent {
            connection_id: connection_id.to_string(),
            message,
        },
    );
}

async fn open_saved_session(state: &AppState, connection_id: &str) -> Result<LiveSession, String> {
    let records = load_connections(&state.store_path)?;
    let record = records
        .into_iter()
        .find(|item| item.id == connection_id)
        .ok_or_else(|| "连接不存在".to_string())?;
    let password = state.secrets.get_password(&record.id)?;
    let session = Session::connect(&record, &password).await?;
    Ok(LiveSession {
        connection_id: record.id,
        session,
    })
}

async fn finish_reconnect(
    state: &AppState,
    epoch: u64,
    connection_id: &str,
    opened: Result<LiveSession, String>,
) -> Result<(), String> {
    let mut guard = state.live.lock().await;
    let still_reconnecting = matches!(
        &*guard,
        SessionSlot::Reconnecting { connection_id: current } if current == connection_id
    );
    if current_epoch(state) != epoch || !still_reconnecting {
        drop(guard);
        if let Ok(live) = opened {
            let _ = live.session.disconnect().await;
        }
        state.session_changed.notify_waiters();
        return Err("当前没有打开的连接".into());
    }

    match opened {
        Ok(live) => {
            *guard = SessionSlot::Live(live);
            drop(guard);
            state.session_changed.notify_waiters();
            emit_restored(&state.app, connection_id);
            Ok(())
        }
        Err(err) => {
            *guard = SessionSlot::Empty;
            drop(guard);
            bump_epoch(state);
            emit_lost(&state.app, connection_id, err.clone());
            Err(err)
        }
    }
}

async fn reconnect_once(state: &AppState, epoch: u64, connection_id: &str) -> Result<(), String> {
    if current_epoch(state) != epoch {
        return Err("当前没有打开的连接".into());
    }
    let opened = open_saved_session(state, connection_id).await;
    finish_reconnect(state, epoch, connection_id, opened).await
}

async fn recover_lost_session(state: &AppState, connection_id: String, original: String) -> String {
    let epoch = current_epoch(state);
    {
        let mut guard = state.live.lock().await;
        match &*guard {
            SessionSlot::Reconnecting {
                connection_id: current,
            } if current == &connection_id => {}
            SessionSlot::Live(live) if live.connection_id == connection_id => {
                *guard = SessionSlot::Reconnecting {
                    connection_id: connection_id.clone(),
                };
            }
            _ => return original,
        }
    }
    state.session_changed.notify_waiters();
    match reconnect_once(state, epoch, &connection_id).await {
        Ok(()) => RESTORED_RETRY_MESSAGE.into(),
        Err(_) => original,
    }
}

fn spawn_heartbeat(app: AppHandle, connection_id: String, epoch: u64) {
    tauri::async_runtime::spawn(async move {
        let interval = heartbeat_interval();
        loop {
            tokio::time::sleep(interval).await;
            let state = app.state::<AppState>();
            if current_epoch(&state) != epoch {
                break;
            }

            let ping_result = {
                let mut guard = match state.live.try_lock() {
                    Ok(guard) => guard,
                    Err(_) => continue,
                };
                match &mut *guard {
                    SessionSlot::Live(live)
                        if live.connection_id == connection_id
                            && current_epoch(&state) == epoch =>
                    {
                        live.session.ping().await
                    }
                    SessionSlot::Live(_) | SessionSlot::Empty => break,
                    SessionSlot::Reconnecting { .. } => continue,
                }
            };

            if ping_result.is_ok() {
                continue;
            }
            if current_epoch(&state) != epoch {
                break;
            }

            {
                let mut guard = state.live.lock().await;
                match &*guard {
                    SessionSlot::Live(live)
                        if live.connection_id == connection_id
                            && current_epoch(&state) == epoch =>
                    {
                        *guard = SessionSlot::Reconnecting {
                            connection_id: connection_id.clone(),
                        };
                    }
                    SessionSlot::Reconnecting {
                        connection_id: current,
                    } if current == &connection_id => {}
                    _ => break,
                }
            }
            state.session_changed.notify_waiters();

            if reconnect_once(&state, epoch, &connection_id).await.is_err() {
                break;
            }
        }
    });
}

#[tauri::command]
pub fn list_connections(state: State<AppState>) -> Result<Vec<ConnectionRecord>, String> {
    load_connections(&state.store_path)
}

#[tauri::command]
pub fn save_connection(
    state: State<AppState>,
    input: SaveConnectionInput,
) -> Result<ConnectionRecord, String> {
    let mut records = load_connections(&state.store_path)?;
    let id = input
        .id
        .clone()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(new_id);

    let password = input.password.clone().unwrap_or_default();
    if records.iter().any(|item| item.id == id) {
        if !password.is_empty() {
            state.secrets.set_password(&id, &password)?;
        }
    } else if password.is_empty() {
        return Err("新建连接需要填写密码".into());
    } else {
        state.secrets.set_password(&id, &password)?;
    }

    let record = ConnectionRecord {
        id: id.clone(),
        name: input.name,
        host: input.host,
        port: input.port,
        database: input.database,
        username: input.username,
        ssl: input.ssl,
    };

    if let Some(existing) = records.iter_mut().find(|item| item.id == id) {
        let identity_changed = existing.host != record.host
            || existing.port != record.port
            || existing.username != record.username
            || existing.database != record.database
            || existing.ssl != record.ssl;
        *existing = record.clone();
        if identity_changed {
            delete_schema_cache(&state.cache_dir, &id)?;
        }
        if identity_changed {
            tauri::async_runtime::spawn({
                let mcp = state.mcp.clone();
                let id = id.clone();
                async move {
                    mcp.drop_session(&id).await;
                }
            });
        }
    } else {
        records.push(record.clone());
    }
    save_connections(&state.store_path, &records)?;
    Ok(record)
}

#[tauri::command]
pub async fn delete_connection(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let should_disconnect = {
        let guard = state.live.lock().await;
        match &*guard {
            SessionSlot::Live(live) => live.connection_id == id,
            SessionSlot::Reconnecting { connection_id } => connection_id == &id,
            SessionSlot::Empty => false,
        }
    };
    if should_disconnect {
        disconnect_live(&state).await?;
    }

    let mut records = load_connections(&state.store_path)?;
    records.retain(|item| item.id != id);
    save_connections(&state.store_path, &records)?;
    // 连接记录已删除后，缓存必须清掉；本地密码删除失败不能挡住这一步。
    delete_schema_cache(&state.cache_dir, &id)?;
    state.mcp.drop_session(&id).await;
    let mut history = load_history(&state.history_path)?;
    delete_connection_history(&mut history, &id);
    save_history(&state.history_path, &history)?;
    state.secrets.delete_password(&id)?;
    Ok(())
}

#[tauri::command]
pub async fn test_connection(
    state: State<'_, AppState>,
    input: TestConnectionInput,
) -> Result<(), String> {
    let mut input = input;
    if input.password.is_empty() {
        let id = input
            .id
            .clone()
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| "请填写密码".to_string())?;
        input.password = state.secrets.get_password(&id)?;
    }
    mysql::test_connection(&input).await
}

#[tauri::command]
pub async fn connect(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ConnectionRecord, String> {
    disconnect_live(&state).await?;
    let connect_epoch = current_epoch(&state);
    let records = load_connections(&state.store_path)?;
    let record = records
        .into_iter()
        .find(|item| item.id == id)
        .ok_or_else(|| "连接不存在".to_string())?;
    let password = state.secrets.get_password(&record.id)?;
    let session = Session::connect(&record, &password).await?;
    if current_epoch(&state) != connect_epoch {
        let _ = session.disconnect().await;
        return Err("连接已取消".into());
    }
    let epoch = current_epoch(&state);
    {
        let mut guard = state.live.lock().await;
        *guard = SessionSlot::Live(LiveSession {
            connection_id: record.id.clone(),
            session,
        });
    }
    state.session_changed.notify_waiters();
    spawn_heartbeat(app, record.id.clone(), epoch);
    Ok(record)
}

#[tauri::command]
pub async fn disconnect(state: State<'_, AppState>) -> Result<(), String> {
    disconnect_live(&state).await
}

async fn fetch_and_store_schema(state: &AppState) -> Result<Vec<SchemaDatabase>, String> {
    let connection_id;
    let databases = {
        let mut guard = lock_live(state).await?;
        let live = match &mut *guard {
            SessionSlot::Live(live) => live,
            SessionSlot::Empty | SessionSlot::Reconnecting { .. } => {
                return Err("当前没有打开的连接".into());
            }
        };
        connection_id = live.connection_id.clone();
        match live.session.list_schema().await {
            Ok(databases) => databases,
            Err(err) => {
                if mysql::is_connection_lost(&err) {
                    *guard = SessionSlot::Reconnecting {
                        connection_id: connection_id.clone(),
                    };
                    drop(guard);
                    state.session_changed.notify_waiters();
                    let message = recover_lost_session(state, connection_id, err).await;
                    return Err(message);
                }
                return Err(err);
            }
        }
    };
    save_schema_cache(&state.cache_dir, &connection_id, &databases)?;
    Ok(databases)
}

/// 列出当前数据库模式：优先读本地缓存，未命中再全量拉取。
#[tauri::command]
pub async fn list_schema(state: State<'_, AppState>) -> Result<Vec<SchemaDatabase>, String> {
    let connection_id = current_connection_id(&state).await?;

    match load_schema_cache(&state.cache_dir, &connection_id)? {
        Some(LoadedSchemaCache::Fresh(databases)) => Ok(databases),
        Some(LoadedSchemaCache::Stale(stale)) => match fetch_and_store_schema(&state).await {
            Ok(databases) => Ok(databases),
            Err(_) => Ok(stale),
        },
        None => fetch_and_store_schema(&state).await,
    }
}

/// 读取编辑器字体等本机设置。文件缺失或损坏时返回默认值。
#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    settings::load_settings(&state.settings_path)
}

/// 读取本机 MCP 地址、令牌、开关和监听状态。
#[tauri::command]
pub fn get_mcp_info(state: State<'_, AppState>) -> crate::mcp::McpInfo {
    state.mcp.info()
}

/// 打开或关闭本机 MCP，并记住这次选择。
#[tauri::command]
pub async fn set_mcp_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<crate::mcp::McpInfo, String> {
    settings::save_mcp_enabled(&state.settings_path, enabled)?;
    state.mcp.set_enabled(enabled);
    if enabled {
        state.mcp.start().await;
    } else {
        state.mcp.stop().await;
    }
    Ok(state.mcp.info())
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    settings::save_editor_font(
        &state.settings_path,
        &settings.editor_font_family,
        settings.editor_font_size,
    )
}

/// 列出本机已安装字体。等宽字体排在前面。结果在进程内缓存。
#[tauri::command]
pub async fn list_system_fonts(state: State<'_, AppState>) -> Result<Vec<SystemFont>, String> {
    if let Some(cached) = state
        .system_fonts
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .clone()
    {
        return Ok(cached);
    }
    let fonts = tokio::task::spawn_blocking(fonts::enumerate_system_fonts)
        .await
        .map_err(|err| format!("枚举系统字体失败: {err}"))?;
    *state
        .system_fonts
        .lock()
        .unwrap_or_else(|err| err.into_inner()) = Some(fonts.clone());
    Ok(fonts)
}

/// 忽略缓存，重新拉取并覆盖本地 schema。
#[tauri::command]
pub async fn refresh_schema(state: State<'_, AppState>) -> Result<Vec<SchemaDatabase>, String> {
    fetch_and_store_schema(&state).await
}

/// 在当前会话执行一条 SQL。开始时读取 CONNECTION_ID()，供取消使用。
#[tauri::command]
pub async fn execute_sql(
    state: State<'_, AppState>,
    sql: String,
) -> Result<Vec<SqlStatementResult>, String> {
    if sql.trim().is_empty() {
        return Err("SQL 不能为空".into());
    }
    let connection_id;
    let result = {
        let mut guard = lock_live(&state).await?;
        let live = match &mut *guard {
            SessionSlot::Live(live) => live,
            SessionSlot::Empty | SessionSlot::Reconnecting { .. } => {
                return Err("当前没有打开的连接".into());
            }
        };
        connection_id = live.connection_id.clone();
        match live.session.connection_id().await {
            Ok(mysql_id) => {
                set_inflight(
                    &state,
                    Some(InFlightQuery {
                        connection_id: connection_id.clone(),
                        mysql_id,
                    }),
                );
                let executed = live.session.execute_sql(&sql).await;
                set_inflight(&state, None);
                match executed {
                    Ok(results) => Ok(results),
                    Err(err) => {
                        if mysql::is_connection_lost(&err) {
                            *guard = SessionSlot::Reconnecting {
                                connection_id: connection_id.clone(),
                            };
                        }
                        Err(err)
                    }
                }
            }
            Err(err) => {
                if mysql::is_connection_lost(&err) {
                    *guard = SessionSlot::Reconnecting {
                        connection_id: connection_id.clone(),
                    };
                }
                Err(err)
            }
        }
    };
    match result {
        Ok(results) => Ok(results),
        Err(err) => finish_execute_error(&state, connection_id, err).await,
    }
}

async fn finish_execute_error(
    state: &AppState,
    connection_id: String,
    err: String,
) -> Result<Vec<SqlStatementResult>, String> {
    if mysql::is_query_cancelled(&err) {
        return Err(err);
    }
    if mysql::is_connection_lost(&err) {
        state.session_changed.notify_waiters();
        let message = recover_lost_session(state, connection_id, err).await;
        Err(message)
    } else {
        Err(err)
    }
}

/// 用另一条短连接对当前正在执行的语句发送 KILL QUERY。没有进行中的查询时为空操作。
#[tauri::command]
pub async fn cancel_query(state: State<'_, AppState>) -> Result<(), String> {
    let Some(inflight) = current_inflight(&state) else {
        return Ok(());
    };
    let records = load_connections(&state.store_path)?;
    let record = records
        .into_iter()
        .find(|item| item.id == inflight.connection_id)
        .ok_or_else(|| "连接不存在".to_string())?;
    let password = state.secrets.get_password(&record.id)?;
    mysql::kill_query(&record, &password, inflight.mysql_id).await
}

#[tauri::command]
pub fn list_query_history(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<Vec<QueryHistoryEntry>, String> {
    let history = load_history(&state.history_path)?;
    Ok(list_connection_history(&history, &connection_id).to_vec())
}

#[tauri::command]
pub fn record_query_history(
    state: State<'_, AppState>,
    connection_id: String,
    sql: String,
    explain: bool,
    success: bool,
) -> Result<Vec<QueryHistoryEntry>, String> {
    if connection_id.trim().is_empty() || sql.trim().is_empty() {
        return list_query_history(state, connection_id);
    }
    let mut history = load_history(&state.history_path)?;
    record_entry(
        &mut history,
        QueryHistoryEntry {
            connection_id: connection_id.clone(),
            sql,
            explain,
            timestamp: query_history::now_timestamp(),
            success,
        },
    );
    save_history(&state.history_path, &history)?;
    Ok(list_connection_history(&history, &connection_id).to_vec())
}

#[tauri::command]
pub fn get_workspace(state: State<'_, AppState>) -> Result<Option<WorkspaceFile>, String> {
    workspace::load_workspace(&state.workspace_path)
}

#[tauri::command]
pub fn save_workspace(
    state: State<'_, AppState>,
    workspace: WorkspaceFile,
) -> Result<WorkspaceFile, String> {
    workspace::save_workspace(&state.workspace_path, &workspace)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_heartbeat_interval_is_thirty_seconds() {
        if std::env::var("DBVIEW_HEARTBEAT_SECS").is_ok() {
            return;
        }
        assert_eq!(heartbeat_interval(), Duration::from_secs(30));
    }
}

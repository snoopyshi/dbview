use crate::models::{
    ConnectionRecord, SaveConnectionInput, SchemaDatabase, TestConnectionInput,
};
use crate::mysql::{self, Session};
use crate::schema_cache::{delete_schema_cache, load_schema_cache, save_schema_cache};
use crate::secrets::{KeyringStore, SecretStore};
use crate::store::{load_connections, save_connections};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
use tokio::sync::Mutex;

pub struct LiveSession {
    pub connection_id: String,
    pub session: Session,
}

pub struct AppState {
    pub store_path: PathBuf,
    pub cache_dir: PathBuf,
    pub secrets: KeyringStore,
    pub live: Mutex<Option<LiveSession>>,
}

impl AppState {
    pub fn from_app(app: &AppHandle) -> Result<Self, String> {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("无法解析应用数据目录: {e}"))?;
        Ok(Self {
            store_path: dir.join("connections.json"),
            cache_dir: dir.join("schema-cache"),
            secrets: KeyringStore,
            live: Mutex::new(None),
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

async fn disconnect_live(state: &AppState) -> Result<(), String> {
    let previous = {
        let mut guard = state.live.lock().await;
        guard.take()
    };
    if let Some(live) = previous {
        live.session.disconnect().await?;
    }
    Ok(())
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
        guard
            .as_ref()
            .is_some_and(|live| live.connection_id == id)
    };
    if should_disconnect {
        disconnect_live(&state).await?;
    }

    let mut records = load_connections(&state.store_path)?;
    records.retain(|item| item.id != id);
    save_connections(&state.store_path, &records)?;
    // 连接记录已删除后，缓存必须清掉；钥匙串失败不能挡住这一步。
    delete_schema_cache(&state.cache_dir, &id)?;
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
pub async fn connect(state: State<'_, AppState>, id: String) -> Result<ConnectionRecord, String> {
    disconnect_live(&state).await?;
    let records = load_connections(&state.store_path)?;
    let record = records
        .into_iter()
        .find(|item| item.id == id)
        .ok_or_else(|| "连接不存在".to_string())?;
    let password = state.secrets.get_password(&record.id)?;
    let session = Session::connect(&record, &password).await?;
    let mut guard = state.live.lock().await;
    *guard = Some(LiveSession {
        connection_id: record.id.clone(),
        session,
    });
    Ok(record)
}

#[tauri::command]
pub async fn disconnect(state: State<'_, AppState>) -> Result<(), String> {
    disconnect_live(&state).await
}


async fn fetch_and_store_schema(state: &AppState) -> Result<Vec<SchemaDatabase>, String> {
    let (connection_id, databases) = {
        let mut guard = state.live.lock().await;
        let live = guard
            .as_mut()
            .ok_or_else(|| "当前没有打开的连接".to_string())?;
        let databases = live.session.list_schema().await?;
        (live.connection_id.clone(), databases)
    };
    save_schema_cache(&state.cache_dir, &connection_id, &databases)?;
    Ok(databases)
}

/// 列出当前数据库模式：优先读本地缓存，未命中再全量拉取。
#[tauri::command]
pub async fn list_schema(state: State<'_, AppState>) -> Result<Vec<SchemaDatabase>, String> {
    let connection_id = {
        let guard = state.live.lock().await;
        guard
            .as_ref()
            .map(|live| live.connection_id.clone())
            .ok_or_else(|| "当前没有打开的连接".to_string())?
    };

    if let Some(databases) = load_schema_cache(&state.cache_dir, &connection_id)? {
        return Ok(databases);
    }

    fetch_and_store_schema(&state).await
}

/// 忽略缓存，重新拉取并覆盖本地 schema。
#[tauri::command]
pub async fn refresh_schema(state: State<'_, AppState>) -> Result<Vec<SchemaDatabase>, String> {
    fetch_and_store_schema(&state).await
}

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_HISTORY_PER_CONNECTION: usize = 100;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueryHistoryEntry {
    pub connection_id: String,
    pub sql: String,
    pub explain: bool,
    pub timestamp: String,
    pub success: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueryHistoryFile {
    #[serde(default)]
    pub connections: BTreeMap<String, Vec<QueryHistoryEntry>>,
}

pub fn now_timestamp() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    millis.to_string()
}

pub fn load_history(path: &Path) -> Result<QueryHistoryFile, String> {
    if !path.exists() {
        return Ok(QueryHistoryFile::default());
    }
    let raw = fs::read_to_string(path).map_err(|err| format!("读取查询历史失败: {err}"))?;
    if raw.trim().is_empty() {
        return Ok(QueryHistoryFile::default());
    }
    match serde_json::from_str::<QueryHistoryFile>(&raw) {
        Ok(history) => Ok(history),
        Err(_) => Ok(QueryHistoryFile::default()),
    }
}

pub fn save_history(path: &Path, history: &QueryHistoryFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建应用数据目录: {err}"))?;
    }
    let raw = serde_json::to_string_pretty(history)
        .map_err(|err| format!("序列化查询历史失败: {err}"))?;
    fs::write(path, raw).map_err(|err| format!("保存查询历史失败: {err}"))
}

pub fn list_connection_history<'a>(
    history: &'a QueryHistoryFile,
    connection_id: &str,
) -> &'a [QueryHistoryEntry] {
    history
        .connections
        .get(connection_id)
        .map(Vec::as_slice)
        .unwrap_or(&[])
}

pub fn record_entry(history: &mut QueryHistoryFile, entry: QueryHistoryEntry) {
    let items = history
        .connections
        .entry(entry.connection_id.clone())
        .or_default();
    if let Some(newest) = items.first_mut() {
        if newest.sql == entry.sql && newest.explain == entry.explain {
            newest.timestamp = entry.timestamp;
            return;
        }
    }
    items.insert(0, entry);
    if items.len() > MAX_HISTORY_PER_CONNECTION {
        items.truncate(MAX_HISTORY_PER_CONNECTION);
    }
}

pub fn delete_connection_history(history: &mut QueryHistoryFile, connection_id: &str) {
    history.connections.remove(connection_id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_file() -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("dbview-query-history-{nanos}.json"))
    }

    fn entry(connection_id: &str, sql: &str, explain: bool, timestamp: &str) -> QueryHistoryEntry {
        QueryHistoryEntry {
            connection_id: connection_id.into(),
            sql: sql.into(),
            explain,
            timestamp: timestamp.into(),
            success: true,
        }
    }

    #[test]
    fn consecutive_duplicate_sql_and_explain_only_refresh_timestamp() {
        let mut history = QueryHistoryFile::default();
        record_entry(
            &mut history,
            entry("conn-1", "SELECT 1", false, "2026-12-19T01:00:00Z"),
        );
        record_entry(
            &mut history,
            QueryHistoryEntry {
                success: false,
                ..entry("conn-1", "SELECT 1", false, "2026-12-19T01:00:05Z")
            },
        );
        let items = list_connection_history(&history, "conn-1");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].timestamp, "2026-12-19T01:00:05Z");
        assert_eq!(items[0].sql, "SELECT 1");
        assert!(items[0].success);
    }

    #[test]
    fn same_sql_with_different_explain_flag_is_a_new_entry() {
        let mut history = QueryHistoryFile::default();
        record_entry(
            &mut history,
            entry("conn-1", "SELECT 1", false, "2026-12-19T01:00:00Z"),
        );
        record_entry(
            &mut history,
            entry("conn-1", "SELECT 1", true, "2026-12-19T01:00:01Z"),
        );
        let items = list_connection_history(&history, "conn-1");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].explain, true);
        assert_eq!(items[1].explain, false);
    }

    #[test]
    fn history_is_capped_at_100_newest_first() {
        let mut history = QueryHistoryFile::default();
        for index in 0..101 {
            record_entry(
                &mut history,
                entry(
                    "conn-1",
                    &format!("SELECT {index}"),
                    false,
                    &format!("2026-12-19T01:00:{index:02}Z"),
                ),
            );
        }
        let items = list_connection_history(&history, "conn-1");
        assert_eq!(items.len(), 100);
        assert_eq!(items[0].sql, "SELECT 100");
        assert_eq!(items[99].sql, "SELECT 1");
    }

    #[test]
    fn connections_keep_separate_history_lists() {
        let mut history = QueryHistoryFile::default();
        record_entry(
            &mut history,
            entry("conn-a", "SELECT 1", false, "2026-12-19T01:00:00Z"),
        );
        record_entry(
            &mut history,
            entry("conn-b", "SELECT 2", false, "2026-12-19T01:00:01Z"),
        );
        assert_eq!(
            list_connection_history(&history, "conn-a")[0].sql,
            "SELECT 1"
        );
        assert_eq!(
            list_connection_history(&history, "conn-b")[0].sql,
            "SELECT 2"
        );
        delete_connection_history(&mut history, "conn-a");
        assert!(list_connection_history(&history, "conn-a").is_empty());
        assert_eq!(list_connection_history(&history, "conn-b").len(), 1);
    }

    #[test]
    fn missing_or_corrupt_file_loads_empty_history() {
        let missing = temp_file();
        let loaded = load_history(&missing).unwrap();
        assert!(loaded.connections.is_empty());

        let corrupt = temp_file();
        fs::write(&corrupt, "{nope").unwrap();
        let loaded = load_history(&corrupt).unwrap();
        assert!(loaded.connections.is_empty());
        let _ = fs::remove_file(&corrupt);
    }

    #[test]
    fn saved_history_never_contains_password_fields() {
        let path = temp_file();
        let mut history = QueryHistoryFile::default();
        record_entry(
            &mut history,
            entry("conn-1", "SELECT 1", false, "2026-12-19T01:00:00Z"),
        );
        save_history(&path, &history).unwrap();
        let raw = fs::read_to_string(&path).unwrap();
        assert!(!raw.to_lowercase().contains("password"));
        let loaded = load_history(&path).unwrap();
        assert_eq!(list_connection_history(&loaded, "conn-1").len(), 1);
        let _ = fs::remove_file(&path);
    }
}

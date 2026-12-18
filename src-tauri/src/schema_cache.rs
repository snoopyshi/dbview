use crate::models::{SchemaCacheFile, SchemaDatabase};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// v2 stores index metadata on each table. Older files still parse, but are stale.
pub const SCHEMA_CACHE_VERSION: u32 = 2;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LoadedSchemaCache {
    Fresh(Vec<SchemaDatabase>),
    /// Readable cache from a previous layout. Caller should refresh, then fall back to this.
    Stale(Vec<SchemaDatabase>),
}

pub fn cache_path(cache_dir: &Path, connection_id: &str) -> Result<PathBuf, String> {
    if connection_id.is_empty()
        || !connection_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err("无效的连接 id".into());
    }
    Ok(cache_dir.join(format!("{connection_id}.json")))
}

pub fn load_schema_cache(
    cache_dir: &Path,
    connection_id: &str,
) -> Result<Option<LoadedSchemaCache>, String> {
    let path = cache_path(cache_dir, connection_id)?;
    if !path.exists() {
        return Ok(None);
    }
    let raw = match fs::read_to_string(&path) {
        Ok(raw) => raw,
        Err(_) => return Ok(None),
    };
    match serde_json::from_str::<SchemaCacheFile>(&raw) {
        Ok(file) if file.version >= SCHEMA_CACHE_VERSION => {
            Ok(Some(LoadedSchemaCache::Fresh(file.databases)))
        }
        Ok(file) => Ok(Some(LoadedSchemaCache::Stale(file.databases))),
        Err(_) => Ok(None),
    }
}

pub fn save_schema_cache(
    cache_dir: &Path,
    connection_id: &str,
    databases: &[SchemaDatabase],
) -> Result<(), String> {
    fs::create_dir_all(cache_dir).map_err(|e| format!("无法创建 schema 缓存目录: {e}"))?;
    let path = cache_path(cache_dir, connection_id)?;
    let file = SchemaCacheFile {
        version: SCHEMA_CACHE_VERSION,
        fetched_at: fetched_at_now(),
        databases: databases.to_vec(),
    };
    let raw =
        serde_json::to_string_pretty(&file).map_err(|e| format!("序列化 schema 缓存失败: {e}"))?;
    fs::write(path, raw).map_err(|e| format!("保存 schema 缓存失败: {e}"))
}

pub fn delete_schema_cache(cache_dir: &Path, connection_id: &str) -> Result<(), String> {
    let path = cache_path(cache_dir, connection_id)?;
    if !path.exists() {
        return Ok(());
    }
    fs::remove_file(path).map_err(|e| format!("删除 schema 缓存失败: {e}"))
}

fn fetched_at_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format_unix_utc(secs)
}

fn format_unix_utc(secs: u64) -> String {
    let days = secs / 86400;
    let tod = secs % 86400;
    let hour = tod / 3600;
    let min = (tod % 3600) / 60;
    let sec = tod % 60;
    let (year, month, day) = civil_from_days(days as i64);
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{min:02}:{sec:02}Z")
}

// Howard Hinnant civil_from_days, Unix epoch.
fn civil_from_days(days: i64) -> (i32, u32, u32) {
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    (year as i32, m as u32, d as u32)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{SchemaColumn, SchemaIndex, SchemaTable};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir() -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("dbview-schema-cache-{nanos}"))
    }

    fn sample() -> Vec<SchemaDatabase> {
        vec![SchemaDatabase {
            name: "app".into(),
            tables: vec![SchemaTable {
                name: "users".into(),
                kind: "TABLE".into(),
                columns: vec![SchemaColumn {
                    name: "id".into(),
                    data_type: "int".into(),
                    nullable: false,
                    primary_key: true,
                }],
                indexes: vec![SchemaIndex {
                    name: "PRIMARY".into(),
                    columns: vec!["id".into()],
                    unique: true,
                }],
            }],
        }]
    }

    #[test]
    fn roundtrip_cache() {
        let dir = temp_dir();
        save_schema_cache(&dir, "conn-1", &sample()).unwrap();
        let loaded = load_schema_cache(&dir, "conn-1").unwrap();
        assert_eq!(loaded, Some(LoadedSchemaCache::Fresh(sample())));
        let raw = fs::read_to_string(cache_path(&dir, "conn-1").unwrap()).unwrap();
        assert!(raw.contains("\"version\": 2"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn password_column_can_be_cached() {
        let dir = temp_dir();
        let databases = vec![SchemaDatabase {
            name: "app".into(),
            tables: vec![SchemaTable {
                name: "users".into(),
                kind: "TABLE".into(),
                columns: vec![SchemaColumn {
                    name: "password".into(),
                    data_type: "varchar(64)".into(),
                    nullable: false,
                    primary_key: false,
                }],
                indexes: Vec::new(),
            }],
        }];
        save_schema_cache(&dir, "conn-1", &databases).unwrap();
        let loaded = load_schema_cache(&dir, "conn-1").unwrap();
        assert_eq!(loaded, Some(LoadedSchemaCache::Fresh(databases)));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_cache_is_miss() {
        let dir = temp_dir();
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("conn-1.json"), "{not-json").unwrap();
        let loaded = load_schema_cache(&dir, "conn-1").unwrap();
        assert_eq!(loaded, None);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn legacy_cache_without_indexes_is_stale_but_readable() {
        let dir = temp_dir();
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("conn-1.json"),
            r#"{
              "fetchedAt": "2026-01-01T00:00:00Z",
              "databases": [{
                "name": "app",
                "tables": [{
                  "name": "users",
                  "kind": "TABLE",
                  "columns": [{
                    "name": "id",
                    "dataType": "int",
                    "nullable": false,
                    "primaryKey": true
                  }]
                }]
              }]
            }"#,
        )
        .unwrap();
        let loaded = load_schema_cache(&dir, "conn-1").unwrap();
        match loaded {
            Some(LoadedSchemaCache::Stale(databases)) => {
                assert_eq!(databases[0].tables[0].indexes, Vec::new());
                assert_eq!(databases[0].tables[0].columns[0].name, "id");
            }
            other => panic!("expected stale cache, got {other:?}"),
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn delete_missing_cache_ok() {
        let dir = temp_dir();
        delete_schema_cache(&dir, "conn-missing").unwrap();
    }
}

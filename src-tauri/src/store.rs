use crate::models::ConnectionRecord;
use std::fs;
use std::path::Path;

pub fn load_connections(path: &Path) -> Result<Vec<ConnectionRecord>, String> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(path).map_err(|e| format!("读取连接列表失败: {e}"))?;
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str(&raw).map_err(|e| format!("连接列表损坏: {e}"))
}

pub fn save_connections(path: &Path, records: &[ConnectionRecord]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建应用数据目录: {e}"))?;
    }
    let raw = serde_json::to_string_pretty(records).map_err(|e| format!("序列化连接失败: {e}"))?;
    if raw.to_lowercase().contains("password") {
        return Err("拒绝写入：连接文件不能包含密码字段".into());
    }
    fs::write(path, raw).map_err(|e| format!("保存连接列表失败: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_file() -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("dbview-store-{nanos}.json"))
    }

    fn sample() -> ConnectionRecord {
        ConnectionRecord {
            id: "conn-1".into(),
            name: "local".into(),
            host: "127.0.0.1".into(),
            port: 3306,
            database: "app".into(),
            username: "app".into(),
            ssl: false,
        }
    }

    #[test]
    fn missing_file_loads_empty() {
        let path = temp_file();
        let loaded = load_connections(&path).unwrap();
        assert!(loaded.is_empty());
    }

    #[test]
    fn roundtrip_does_not_write_password_field() {
        let path = temp_file();
        save_connections(&path, &[sample()]).unwrap();
        let raw = fs::read_to_string(&path).unwrap();
        assert!(!raw.to_lowercase().contains("password"));
        let loaded = load_connections(&path).unwrap();
        assert_eq!(loaded, vec![sample()]);
        let _ = fs::remove_file(&path);
    }
}

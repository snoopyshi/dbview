use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const KEYRING_SERVICE: &str = "com.lumingshi.dbview";

pub trait SecretStore: Send + Sync {
    fn set_password(&self, id: &str, password: &str) -> Result<(), String>;
    fn get_password(&self, id: &str) -> Result<String, String>;
    fn delete_password(&self, id: &str) -> Result<(), String>;
}

pub struct FileSecretStore {
    path: PathBuf,
    lock: Mutex<()>,
}

impl FileSecretStore {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    fn load_map(path: &Path) -> Result<HashMap<String, String>, String> {
        if !path.exists() {
            return Ok(HashMap::new());
        }
        let raw = fs::read_to_string(path).map_err(|e| format!("读取本地密码失败: {e}"))?;
        if raw.trim().is_empty() {
            return Ok(HashMap::new());
        }
        serde_json::from_str(&raw).map_err(|e| format!("本地密码文件损坏: {e}"))
    }

    fn save_map(path: &Path, map: &HashMap<String, String>) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("无法创建应用数据目录: {e}"))?;
        }
        let raw = serde_json::to_string_pretty(map).map_err(|e| format!("序列化本地密码失败: {e}"))?;
        fs::write(path, raw).map_err(|e| format!("保存本地密码失败: {e}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(path, fs::Permissions::from_mode(0o600))
                .map_err(|e| format!("无法限制本地密码文件权限: {e}"))?;
        }
        Ok(())
    }

    fn read_keyring(id: &str) -> Option<String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, id).ok()?;
        entry.get_password().ok()
    }

    fn delete_keyring(id: &str) {
        if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, id) {
            let _ = entry.delete_credential();
        }
    }
}

impl SecretStore for FileSecretStore {
    fn set_password(&self, id: &str, password: &str) -> Result<(), String> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| "本地密码存储锁定失败".to_string())?;
        let mut map = Self::load_map(&self.path)?;
        map.insert(id.to_string(), password.to_string());
        Self::save_map(&self.path, &map)?;
        Self::delete_keyring(id);
        Ok(())
    }

    fn get_password(&self, id: &str) -> Result<String, String> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| "本地密码存储锁定失败".to_string())?;
        let mut map = Self::load_map(&self.path)?;
        if let Some(password) = map.get(id) {
            return Ok(password.clone());
        }
        if let Some(password) = Self::read_keyring(id) {
            map.insert(id.to_string(), password.clone());
            Self::save_map(&self.path, &map)?;
            Self::delete_keyring(id);
            return Ok(password);
        }
        Err("没有保存该连接的密码，请编辑连接后重新填写".into())
    }

    fn delete_password(&self, id: &str) -> Result<(), String> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| "本地密码存储锁定失败".to_string())?;
        let mut map = Self::load_map(&self.path)?;
        map.remove(id);
        Self::save_map(&self.path, &map)?;
        Self::delete_keyring(id);
        Ok(())
    }
}

#[cfg(test)]
pub struct MemorySecretStore {
    inner: std::sync::Mutex<std::collections::HashMap<String, String>>,
}

#[cfg(test)]
impl MemorySecretStore {
    pub fn new() -> Self {
        Self {
            inner: std::sync::Mutex::new(std::collections::HashMap::new()),
        }
    }
}

#[cfg(test)]
impl SecretStore for MemorySecretStore {
    fn set_password(&self, id: &str, password: &str) -> Result<(), String> {
        self.inner
            .lock()
            .map_err(|_| "secret lock poisoned".to_string())?
            .insert(id.to_string(), password.to_string());
        Ok(())
    }

    fn get_password(&self, id: &str) -> Result<String, String> {
        self.inner
            .lock()
            .map_err(|_| "secret lock poisoned".to_string())?
            .get(id)
            .cloned()
            .ok_or_else(|| "missing password".into())
    }

    fn delete_password(&self, id: &str) -> Result<(), String> {
        self.inner
            .lock()
            .map_err(|_| "secret lock poisoned".to_string())?
            .remove(id);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_file() -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("dbview-secrets-{nanos}.json"))
    }

    #[test]
    fn memory_store_roundtrip_and_delete() {
        let store = MemorySecretStore::new();
        store.set_password("conn-1", "s3cret").unwrap();
        assert_eq!(store.get_password("conn-1").unwrap(), "s3cret");
        store.delete_password("conn-1").unwrap();
        assert!(store.get_password("conn-1").is_err());
        store.delete_password("conn-1").unwrap();
    }

    #[test]
    fn file_store_roundtrip_and_delete() {
        let path = temp_file();
        let store = FileSecretStore::new(path.clone());
        store.set_password("conn-1", "s3cret").unwrap();
        assert_eq!(store.get_password("conn-1").unwrap(), "s3cret");
        store.delete_password("conn-1").unwrap();
        assert!(store.get_password("conn-1").is_err());
        let _ = fs::remove_file(&path);
    }
}

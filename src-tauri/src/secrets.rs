pub const KEYRING_SERVICE: &str = "com.lumingshi.dbview";

pub trait SecretStore: Send + Sync {
    fn set_password(&self, id: &str, password: &str) -> Result<(), String>;
    fn get_password(&self, id: &str) -> Result<String, String>;
    fn delete_password(&self, id: &str) -> Result<(), String>;
}

pub struct KeyringStore;

impl SecretStore for KeyringStore {
    fn set_password(&self, id: &str, password: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, id)
            .map_err(|e| format!("无法打开系统钥匙串: {e}"))?;
        entry
            .set_password(password)
            .map_err(|e| format!("无法写入系统钥匙串: {e}"))
    }

    fn get_password(&self, id: &str) -> Result<String, String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, id)
            .map_err(|e| format!("无法打开系统钥匙串: {e}"))?;
        entry
            .get_password()
            .map_err(|e| format!("无法读取系统钥匙串中的密码: {e}"))
    }

    fn delete_password(&self, id: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, id)
            .map_err(|e| format!("无法打开系统钥匙串: {e}"))?;
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("无法删除系统钥匙串中的密码: {e}")),
        }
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

    #[test]
    fn memory_store_roundtrip_and_delete() {
        let store = MemorySecretStore::new();
        store.set_password("conn-1", "s3cret").unwrap();
        assert_eq!(store.get_password("conn-1").unwrap(), "s3cret");
        store.delete_password("conn-1").unwrap();
        assert!(store.get_password("conn-1").is_err());
        store.delete_password("conn-1").unwrap();
    }
}

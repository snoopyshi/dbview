use std::fs;
use std::path::Path;

const TOKEN_BYTES: usize = 24;

pub fn load_or_create_token(path: &Path) -> Result<String, String> {
    if path.exists() {
        let raw = fs::read_to_string(path).map_err(|e| format!("读取 MCP 令牌失败: {e}"))?;
        let token = raw.trim().to_string();
        if !token.is_empty() {
            return Ok(token);
        }
    }
    let token = generate_token()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建应用数据目录: {e}"))?;
    }
    fs::write(path, format!("{token}\n")).map_err(|e| format!("保存 MCP 令牌失败: {e}"))?;
    restrict_permissions(path)?;
    Ok(token)
}

fn generate_token() -> Result<String, String> {
    let mut bytes = [0u8; TOKEN_BYTES];
    getrandom::fill(&mut bytes).map_err(|e| format!("无法生成 MCP 令牌: {e}"))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

fn restrict_permissions(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))
            .map_err(|e| format!("无法限制 MCP 令牌文件权限: {e}"))?;
    }
    let _ = path;
    Ok(())
}

pub fn tokens_match(expected: &str, provided: &str) -> bool {
    if expected.len() != provided.len() {
        return false;
    }
    expected
        .bytes()
        .zip(provided.bytes())
        .fold(0u8, |acc, (left, right)| acc | (left ^ right))
        == 0
}

pub fn bearer_token(header: Option<&str>) -> Option<&str> {
    let value = header?.trim();
    value
        .strip_prefix("Bearer ")
        .or_else(|| value.strip_prefix("bearer "))
        .map(str::trim)
        .filter(|token| !token.is_empty())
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
        std::env::temp_dir().join(format!("dbview-mcp-token-{nanos}"))
    }

    #[test]
    fn creates_and_reloads_the_same_token() {
        let path = temp_file();
        let first = load_or_create_token(&path).expect("create");
        let second = load_or_create_token(&path).expect("reload");
        assert_eq!(first, second);
        assert_eq!(first.len(), TOKEN_BYTES * 2);
        let _ = fs::remove_file(path);
    }

    #[test]
    fn parses_bearer_header() {
        assert_eq!(bearer_token(Some("Bearer abc")), Some("abc"));
        assert_eq!(bearer_token(Some("Basic abc")), None);
        assert!(tokens_match("abcd", "abcd"));
        assert!(!tokens_match("abcd", "abce"));
    }
}

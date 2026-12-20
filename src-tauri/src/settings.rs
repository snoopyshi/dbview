use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

pub const EDITOR_FONT_SIZE_MIN: u32 = 10;
pub const EDITOR_FONT_SIZE_MAX: u32 = 32;
pub const EDITOR_FONT_SIZE_DEFAULT: u32 = 13;
const EDITOR_FONT_FAMILY_MAX_CHARS: usize = 200;

fn default_editor_font_size() -> u32 {
    EDITOR_FONT_SIZE_DEFAULT
}

fn default_mcp_enabled() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    /// Empty means the built-in monospace stack.
    #[serde(default)]
    pub editor_font_family: String,
    #[serde(default = "default_editor_font_size")]
    pub editor_font_size: u32,
    #[serde(default = "default_mcp_enabled")]
    pub mcp_enabled: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            editor_font_family: String::new(),
            editor_font_size: EDITOR_FONT_SIZE_DEFAULT,
            mcp_enabled: true,
        }
    }
}

pub fn load_settings(path: &Path) -> Result<AppSettings, String> {
    if !path.exists() {
        return Ok(AppSettings::default());
    }
    let raw = fs::read_to_string(path).map_err(|err| format!("读取设置失败: {err}"))?;
    if raw.trim().is_empty() {
        return Ok(AppSettings::default());
    }
    match serde_json::from_str::<AppSettings>(&raw) {
        Ok(settings) => Ok(sanitize_loaded(settings)),
        Err(_) => Ok(AppSettings::default()),
    }
}

/// Update editor font fields and keep the saved MCP switch.
pub fn save_editor_font(
    path: &Path,
    editor_font_family: &str,
    editor_font_size: u32,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(path)?;
    settings.editor_font_family = editor_font_family.to_string();
    settings.editor_font_size = editor_font_size;
    save_settings(path, &settings)
}

/// Persist the MCP switch without changing editor font settings.
pub fn save_mcp_enabled(path: &Path, mcp_enabled: bool) -> Result<AppSettings, String> {
    let mut settings = load_settings(path)?;
    settings.mcp_enabled = mcp_enabled;
    save_settings(path, &settings)
}

pub fn save_settings(path: &Path, settings: &AppSettings) -> Result<AppSettings, String> {
    let settings = normalize_settings(settings.clone())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建设置目录: {err}"))?;
    }
    let raw =
        serde_json::to_string_pretty(&settings).map_err(|err| format!("序列化设置失败: {err}"))?;
    fs::write(path, raw).map_err(|err| format!("保存设置失败: {err}"))?;
    Ok(settings)
}

pub fn normalize_settings(settings: AppSettings) -> Result<AppSettings, String> {
    if settings.editor_font_size < EDITOR_FONT_SIZE_MIN
        || settings.editor_font_size > EDITOR_FONT_SIZE_MAX
    {
        return Err(format!(
            "字号需在 {EDITOR_FONT_SIZE_MIN}–{EDITOR_FONT_SIZE_MAX} 之间"
        ));
    }
    let family = settings.editor_font_family.trim();
    if family.chars().count() > EDITOR_FONT_FAMILY_MAX_CHARS {
        return Err("字体名称过长".into());
    }
    if family.chars().any(|ch| ch.is_control()) {
        return Err("字体名称无效".into());
    }
    Ok(AppSettings {
        editor_font_family: family.to_string(),
        editor_font_size: settings.editor_font_size,
        mcp_enabled: settings.mcp_enabled,
    })
}

fn sanitize_loaded(settings: AppSettings) -> AppSettings {
    let family = settings.editor_font_family.trim();
    let editor_font_family = if family.chars().count() > EDITOR_FONT_FAMILY_MAX_CHARS
        || family.chars().any(|ch| ch.is_control())
    {
        String::new()
    } else {
        family.to_string()
    };
    let editor_font_size = if settings.editor_font_size == 0 {
        EDITOR_FONT_SIZE_DEFAULT
    } else {
        settings
            .editor_font_size
            .clamp(EDITOR_FONT_SIZE_MIN, EDITOR_FONT_SIZE_MAX)
    };
    AppSettings {
        editor_font_family,
        editor_font_size,
        mcp_enabled: settings.mcp_enabled,
    }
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
        std::env::temp_dir().join(format!("dbview-settings-{nanos}.json"))
    }

    #[test]
    fn missing_file_is_default_mono() {
        let path = temp_file();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded, AppSettings::default());
        assert_eq!(loaded.editor_font_size, 13);
        assert!(loaded.editor_font_family.is_empty());
    }

    #[test]
    fn roundtrip_font_family_and_size() {
        let path = temp_file();
        let saved = save_settings(
            &path,
            &AppSettings {
                editor_font_family: "  JetBrains Mono  ".into(),
                editor_font_size: 16,
                mcp_enabled: true,
            },
        )
        .unwrap();
        assert_eq!(saved.editor_font_family, "JetBrains Mono");
        assert_eq!(saved.editor_font_size, 16);
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded, saved);
        let raw = fs::read_to_string(&path).unwrap();
        assert!(raw.contains("editorFontFamily"));
        assert!(raw.contains("editorFontSize"));
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn corrupt_file_falls_back_to_default() {
        let path = temp_file();
        fs::write(&path, "{nope").unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded, AppSettings::default());
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn oversized_saved_font_is_clamped_on_load() {
        let path = temp_file();
        fs::write(&path, r#"{"editorFontFamily":"Menlo","editorFontSize":80}"#).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert_eq!(loaded.editor_font_family, "Menlo");
        assert_eq!(loaded.editor_font_size, EDITOR_FONT_SIZE_MAX);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn save_rejects_size_outside_range() {
        let path = temp_file();
        let err = save_settings(
            &path,
            &AppSettings {
                editor_font_family: "Menlo".into(),
                editor_font_size: 9,
                mcp_enabled: true,
            },
        )
        .unwrap_err();
        assert!(err.contains("字号"));
        assert!(!path.exists());
    }

    #[test]
    fn missing_file_enables_mcp_by_default() {
        let path = temp_file();
        let loaded = load_settings(&path).unwrap();
        assert!(loaded.mcp_enabled);
    }

    #[test]
    fn legacy_settings_without_mcp_flag_stay_enabled() {
        let path = temp_file();
        fs::write(&path, r#"{"editorFontFamily":"Menlo","editorFontSize":14}"#).unwrap();
        let loaded = load_settings(&path).unwrap();
        assert!(loaded.mcp_enabled);
        assert_eq!(loaded.editor_font_family, "Menlo");
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn saving_editor_font_keeps_disabled_mcp() {
        let path = temp_file();
        save_settings(
            &path,
            &AppSettings {
                editor_font_family: "Menlo".into(),
                editor_font_size: 14,
                mcp_enabled: false,
            },
        )
        .unwrap();
        let saved = save_editor_font(&path, "JetBrains Mono", 16).unwrap();
        assert_eq!(saved.editor_font_family, "JetBrains Mono");
        assert_eq!(saved.editor_font_size, 16);
        assert!(!saved.mcp_enabled);
        let loaded = load_settings(&path).unwrap();
        assert!(!loaded.mcp_enabled);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn saving_mcp_switch_keeps_editor_font() {
        let path = temp_file();
        save_settings(
            &path,
            &AppSettings {
                editor_font_family: "Menlo".into(),
                editor_font_size: 15,
                mcp_enabled: true,
            },
        )
        .unwrap();
        let saved = save_mcp_enabled(&path, false).unwrap();
        assert!(!saved.mcp_enabled);
        assert_eq!(saved.editor_font_family, "Menlo");
        assert_eq!(saved.editor_font_size, 15);
        let loaded = load_settings(&path).unwrap();
        assert!(!loaded.mcp_enabled);
        assert_eq!(loaded.editor_font_family, "Menlo");
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn mcp_enabled_roundtrip() {
        let path = temp_file();
        let saved = save_settings(
            &path,
            &AppSettings {
                editor_font_family: String::new(),
                editor_font_size: 13,
                mcp_enabled: false,
            },
        )
        .unwrap();
        assert!(!saved.mcp_enabled);
        let loaded = load_settings(&path).unwrap();
        assert!(!loaded.mcp_enabled);
        let raw = fs::read_to_string(&path).unwrap();
        assert!(raw.contains("mcpEnabled"));
        let _ = fs::remove_file(&path);
    }
}

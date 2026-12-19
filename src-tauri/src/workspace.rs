use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceTab {
    pub id: String,
    pub title: String,
    pub sql: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFile {
    pub tabs: Vec<WorkspaceTab>,
    pub active_tab_id: String,
}

fn is_valid(workspace: &WorkspaceFile) -> bool {
    if workspace.tabs.is_empty() {
        return false;
    }
    workspace.tabs.iter().all(|tab| !tab.id.trim().is_empty())
}

pub fn load_workspace(path: &Path) -> Result<Option<WorkspaceFile>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(path).map_err(|err| format!("读取工作区失败: {err}"))?;
    if raw.trim().is_empty() {
        return Ok(None);
    }
    match serde_json::from_str::<WorkspaceFile>(&raw) {
        Ok(workspace) if is_valid(&workspace) => {
            let active_tab_id = if workspace
                .tabs
                .iter()
                .any(|tab| tab.id == workspace.active_tab_id)
            {
                workspace.active_tab_id
            } else {
                workspace.tabs[0].id.clone()
            };
            Ok(Some(WorkspaceFile {
                tabs: workspace.tabs,
                active_tab_id,
            }))
        }
        _ => Ok(None),
    }
}

pub fn save_workspace(path: &Path, workspace: &WorkspaceFile) -> Result<WorkspaceFile, String> {
    if !is_valid(workspace) {
        return Err("工作区至少需要一个有效的 SQL 标签".into());
    }
    let active_tab_id = if workspace
        .tabs
        .iter()
        .any(|tab| tab.id == workspace.active_tab_id)
    {
        workspace.active_tab_id.clone()
    } else {
        workspace.tabs[0].id.clone()
    };
    let workspace = WorkspaceFile {
        tabs: workspace.tabs.clone(),
        active_tab_id,
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建应用数据目录: {err}"))?;
    }
    let raw = serde_json::to_string_pretty(&workspace)
        .map_err(|err| format!("序列化工作区失败: {err}"))?;
    fs::write(path, raw).map_err(|err| format!("保存工作区失败: {err}"))?;
    Ok(workspace)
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
        std::env::temp_dir().join(format!("dbview-workspace-{nanos}.json"))
    }

    fn sample() -> WorkspaceFile {
        WorkspaceFile {
            tabs: vec![
                WorkspaceTab {
                    id: "query-1".into(),
                    title: "查询 1".into(),
                    sql: "SELECT 1".into(),
                },
                WorkspaceTab {
                    id: "query-2".into(),
                    title: "报表".into(),
                    sql: "SELECT 2".into(),
                },
            ],
            active_tab_id: "query-2".into(),
        }
    }

    #[test]
    fn missing_file_loads_none() {
        let path = temp_file();
        let loaded = load_workspace(&path).unwrap();
        assert!(loaded.is_none());
    }

    #[test]
    fn workspace_roundtrip_keeps_tabs_and_active_id() {
        let path = temp_file();
        save_workspace(&path, &sample()).unwrap();
        let loaded = load_workspace(&path).unwrap().expect("workspace");
        assert_eq!(loaded, sample());
        let raw = fs::read_to_string(&path).unwrap();
        assert!(raw.contains("activeTabId"));
        assert!(!raw.to_lowercase().contains("password"));
        assert!(!raw.contains("result"));
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn corrupt_file_falls_back_to_none() {
        let path = temp_file();
        fs::write(&path, "{nope").unwrap();
        let loaded = load_workspace(&path).unwrap();
        assert!(loaded.is_none());
        let _ = fs::remove_file(&path);
    }
}

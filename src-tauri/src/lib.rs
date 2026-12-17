mod commands;
mod models;
mod mysql;
mod schema_cache;
mod secrets;
mod store;

use commands::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let state = AppState::from_app(app.handle()).map_err(|e| e.to_string())?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_connections,
            commands::save_connection,
            commands::delete_connection,
            commands::test_connection,
            commands::connect,
            commands::disconnect,
            commands::list_schema,
            commands::refresh_schema,
            commands::execute_sql
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

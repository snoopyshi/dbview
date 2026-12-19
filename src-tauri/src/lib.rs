mod commands;
mod fonts;
mod menu;
mod models;
mod mysql;
mod query_history;
mod schema_cache;
mod secrets;
mod settings;
mod store;
mod workspace;

use commands::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .menu(|handle| menu::build(handle))
        .setup(|app| {
            let state = AppState::from_app(app.handle()).map_err(|e| e.to_string())?;
            app.manage(state);
            Ok(())
        })
        .on_menu_event(|app, event| {
            menu::handle_event(app, event.id().as_ref());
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
            commands::execute_sql,
            commands::cancel_query,
            commands::list_query_history,
            commands::record_query_history,
            commands::get_workspace,
            commands::save_workspace,
            commands::get_settings,
            commands::save_settings,
            commands::list_system_fonts
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

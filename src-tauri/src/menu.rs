use tauri::{
    menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID},
    AppHandle, Emitter, Runtime,
};

pub const EDITOR_FONT_MENU_ID: &str = "editor-font";
pub const OPEN_EDITOR_FONT_EVENT: &str = "open-editor-font";

/// Build the platform menu bar and put editor font settings under View.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    let view = editor_font_view_menu(app)?;

    if let Some(index) = view_menu_index(&menu)? {
        menu.remove_at(index)?;
        menu.insert(&view, index)?;
    } else {
        menu.insert(&view, window_menu_index(&menu)?)?;
    }

    Ok(menu)
}

pub fn handle_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if id == EDITOR_FONT_MENU_ID {
        let _ = app.emit(OPEN_EDITOR_FONT_EVENT, ());
    }
}

fn editor_font_view_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    let font_item = MenuItem::with_id(app, EDITOR_FONT_MENU_ID, "编辑器字体…", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;

    #[cfg(target_os = "macos")]
    {
        let fullscreen = PredefinedMenuItem::fullscreen(app, None)?;
        Submenu::with_items(app, "View", true, &[&font_item, &separator, &fullscreen])
    }

    #[cfg(not(target_os = "macos"))]
    {
        Submenu::with_items(app, "View", true, &[&font_item])
    }
}

fn view_menu_index<R: Runtime>(menu: &Menu<R>) -> tauri::Result<Option<usize>> {
    for (index, item) in menu.items()?.into_iter().enumerate() {
        if let MenuItemKind::Submenu(submenu) = item {
            if submenu.text()? == "View" {
                return Ok(Some(index));
            }
        }
    }
    Ok(None)
}

fn window_menu_index<R: Runtime>(menu: &Menu<R>) -> tauri::Result<usize> {
    let items = menu.items()?;
    Ok(items
        .iter()
        .position(|item| item.id().as_ref() == WINDOW_SUBMENU_ID)
        .unwrap_or(items.len()))
}

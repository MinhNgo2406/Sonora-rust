use tauri::{
    menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder},
    Emitter,
};

#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let import_music = MenuItemBuilder::with_id("import-music", "Thêm nhạc…")
                .accelerator("CmdOrCtrl+O")
                .build(app)?;
            let new_playlist = MenuItemBuilder::with_id("new-playlist", "Tạo playlist mới…")
                .accelerator("CmdOrCtrl+Shift+N")
                .build(app)?;
            let focus_search = MenuItemBuilder::with_id("focus-search", "Tìm trong thư viện")
                .accelerator("CmdOrCtrl+K")
                .build(app)?;
            let previous = MenuItemBuilder::with_id("previous-track", "Bài trước").build(app)?;
            let play_pause =
                MenuItemBuilder::with_id("toggle-playback", "Phát / Tạm dừng").build(app)?;
            let next = MenuItemBuilder::with_id("next-track", "Bài tiếp").build(app)?;
            let shuffle = MenuItemBuilder::with_id("toggle-shuffle", "Bật / Tắt phát ngẫu nhiên")
                .build(app)?;
            let repeat = MenuItemBuilder::with_id("cycle-repeat", "Đổi chế độ lặp").build(app)?;
            let mute = MenuItemBuilder::with_id("toggle-mute", "Tắt / Bật tiếng").build(app)?;

            let app_menu = SubmenuBuilder::new(app, "Sonora")
                .about(None)
                .separator()
                .services()
                .separator()
                .hide()
                .hide_others()
                .show_all()
                .separator()
                .quit()
                .build()?;
            let file_menu = SubmenuBuilder::new(app, "Tệp")
                .item(&import_music)
                .item(&new_playlist)
                .build()?;
            let edit_menu = SubmenuBuilder::new(app, "Sửa")
                .undo()
                .redo()
                .separator()
                .cut()
                .copy()
                .paste()
                .select_all()
                .build()?;
            let search_menu = SubmenuBuilder::new(app, "Tìm kiếm")
                .item(&focus_search)
                .build()?;
            let playback_menu = SubmenuBuilder::new(app, "Phát")
                .item(&previous)
                .item(&play_pause)
                .item(&next)
                .separator()
                .item(&shuffle)
                .item(&repeat)
                .item(&mute)
                .build()?;
            let menu = MenuBuilder::new(app)
                .items(&[
                    &app_menu,
                    &file_menu,
                    &edit_menu,
                    &search_menu,
                    &playback_menu,
                ])
                .build()?;
            app.set_menu(menu)?;

            app.on_menu_event(|app, event| {
                let action = match event.id().0.as_str() {
                    "import-music" => Some("import-music"),
                    "new-playlist" => Some("new-playlist"),
                    "focus-search" => Some("focus-search"),
                    "previous-track" => Some("previous-track"),
                    "toggle-playback" => Some("toggle-playback"),
                    "next-track" => Some("next-track"),
                    "toggle-shuffle" => Some("toggle-shuffle"),
                    "cycle-repeat" => Some("cycle-repeat"),
                    "toggle-mute" => Some("toggle-mute"),
                    _ => None,
                };
                if let Some(action) = action {
                    let _ = app.emit("sonora-menu-action", action);
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![app_version])
        .run(tauri::generate_context!())
        .expect("Không thể khởi động Sonora");
}

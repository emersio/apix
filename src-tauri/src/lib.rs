mod infer;
mod models;
mod net;
mod provider;

use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Emitter, Manager};
use tauri_plugin_fs::FsExt;
use tauri_plugin_opener::OpenerExt;

#[derive(Default)]
struct Opened(Mutex<Vec<String>>);

fn hand_over(app: &tauri::AppHandle, files: impl IntoIterator<Item = PathBuf>) {
    let files = files
        .into_iter()
        .filter(|p| p.is_file())
        .filter_map(|p| std::path::absolute(p).ok());
    for file in files {
        let _ = app.fs_scope().allow_file(&file);
        let path = file.to_string_lossy().into_owned();
        app.state::<Opened>().0.lock().unwrap().push(path);
    }
}

fn hand_over_running(app: &tauri::AppHandle, files: impl IntoIterator<Item = PathBuf>) {
    hand_over(app, files);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = window.emit("open-files", ());
    }
}

#[cfg(target_os = "linux")]
fn carry_over(data: &std::path::Path) {
    if !data.exists() {
        let _ = std::fs::rename(data.with_file_name("com.apixeditor"), data);
    }
}

#[cfg(target_os = "macos")]
fn menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, MenuItemKind};
    let menu = Menu::default(app)?;
    if let Some(MenuItemKind::Submenu(own)) = menu.items()?.first() {
        own.remove_at(own.items()?.len() - 1)?;
        own.append(&MenuItem::with_id(
            app,
            "quit",
            "Quit Apix",
            true,
            Some("Cmd+Q"),
        )?)?;
    }
    Ok(menu)
}

#[tauri::command]
fn opened_files(opened: tauri::State<Opened>) -> Vec<String> {
    std::mem::take(&mut *opened.0.lock().unwrap())
}

#[tauri::command]
fn open_feedback(app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_url("https://apixeditor.com/feedback/", None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_privacy(app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_url("https://apixeditor.com/privacy.html", None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_terms(app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_url("https://apixeditor.com/terms.html", None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_notices(app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_url(
            "https://apixeditor.com/THIRD_PARTY_NOTICES.txt",
            None::<&str>,
        )
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu).on_menu_event(|app, event| {
        if let (true, Some(window)) = (event.id() == "quit", app.get_webview_window("main")) {
            let _ = window.close();
        }
    });
    builder
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let files = args
                .into_iter()
                .skip(1)
                .map(|arg| PathBuf::from(&cwd).join(arg));
            hand_over_running(app, files);
        }))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(infer::Sessions::default())
        .manage(Opened::default())
        .setup(|app| {
            #[cfg(target_os = "linux")]
            carry_over(&app.path().app_data_dir()?);
            hand_over(app.handle(), std::env::args_os().skip(1).map(PathBuf::from));
            tauri::WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
                .enable_clipboard_access()
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            provider::ai_key_set,
            provider::ai_key_clear,
            provider::ai_key_state,
            provider::ai_edit,
            models::models_status,
            models::model_download,
            models::model_remove,
            infer::segment,
            infer::upscale,
            net::fetch_url,
            opened_files,
            open_feedback,
            open_notices,
            open_privacy,
            open_terms,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                hand_over_running(_app, urls.iter().filter_map(|url| url.to_file_path().ok()));
            }
        });
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::carry_over;
    use std::fs;

    #[test]
    fn data_saved_under_the_shorter_identifier_moves_once() {
        let root = std::env::temp_dir().join(format!("apix-carry-over-{}", std::process::id()));
        let (earlier, data) = (
            root.join("com.apixeditor"),
            root.join("com.apixeditor.apix"),
        );
        carry_over(&data);
        assert!(!data.exists());
        for text in ["first", "second"] {
            fs::create_dir_all(&earlier).unwrap();
            fs::write(earlier.join("model"), text).unwrap();
            carry_over(&data);
            assert_eq!(fs::read_to_string(data.join("model")).unwrap(), "first");
        }
        fs::remove_dir_all(root).unwrap();
    }
}

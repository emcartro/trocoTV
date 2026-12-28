#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    net::TcpListener,
    path::PathBuf,
    process::{Child, Command},
    sync::Mutex,
    time::Duration,
};
use tauri::{Manager, RunEvent};

struct ServerProcess(Mutex<Option<Child>>);

fn pick_port() -> u16 {
    if TcpListener::bind("127.0.0.1:3000").is_ok() {
        return 3000;
    }
    if let Ok(listener) = TcpListener::bind("127.0.0.1:0") {
        if let Ok(addr) = listener.local_addr() {
            return addr.port();
        }
    }
    3030
}

fn locate_server_and_public(app: &tauri::App) -> (PathBuf, PathBuf, PathBuf) {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
    let saved_dir = PathBuf::from(&home).join("Movies").join("trocoTV");
    let _ = std::fs::create_dir_all(&saved_dir);

    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled_bin = res_dir.join("bin").join("localwebtor-server");
        let bundled_pub = res_dir.join("public");
        if bundled_bin.exists() && bundled_pub.exists() {
            return (bundled_bin, bundled_pub, saved_dir);
        }
    }

    // Fallback for local dev inside repo
    let dev_bin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../server-rust/target/release/localwebtor-server");
    let dev_pub = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../public");
    (dev_bin, dev_pub, saved_dir)
}

fn main() {
    let app = tauri::Builder::default()
        .manage(ServerProcess(Mutex::new(None)))
        .setup(|app| {
            let port = pick_port();
            let (server_bin, public_dir, saved_dir) = locate_server_and_public(app);

            if server_bin.exists() {
                let child = Command::new(&server_bin)
                    .env("PORT", port.to_string())
                    .env("HOST", "0.0.0.0")
                    .env("PUBLIC_DIR", &public_dir)
                    .env("SAVED_DIR", &saved_dir)
                    .env("LOW_DISK_MODE", "1")
                    .spawn()
                    .ok();

                if let Some(c) = child {
                    *app.state::<ServerProcess>().0.lock().unwrap() = Some(c);
                    std::thread::sleep(Duration::from_millis(600));
                }
            }

            if let Some(win) = app.get_webview_window("main") {
                if let Ok(url) = format!("http://127.0.0.1:{}", port).parse() {
                    let _ = win.navigate(url);
                }
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Error iniciando trocoTV Desktop");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(mut child) = app_handle
                .state::<ServerProcess>()
                .0
                .lock()
                .unwrap()
                .take()
            {
                let _ = child.kill();
            }
        }
    });
}

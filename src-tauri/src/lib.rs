use std::{
    fs,
    io::Write,
    net::{SocketAddr, TcpStream},
    process::{Child, Command},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use tauri::Manager;

struct IntegrationService(Mutex<Child>);

impl Drop for IntegrationService {
    fn drop(&mut self) {
        if let Ok(child) = self.0.get_mut() {
            if child.try_wait().ok().flatten().is_none() {
                if let Ok(mut stream) =
                    TcpStream::connect_timeout(
                        &SocketAddr::from(([127, 0, 0, 1], 1421)),
                        Duration::from_secs(1),
                    )
                {
                    let _ = stream.write_all(
                        b"POST /api/shutdown HTTP/1.1\r\nHost: 127.0.0.1\r\nX-ADA-Shutdown: 1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    );
                }

                let deadline = Instant::now() + Duration::from_secs(5);
                while Instant::now() < deadline && child.try_wait().ok().flatten().is_none() {
                    thread::sleep(Duration::from_millis(100));
                }
                let _ = child.kill();
            }
            let _ = child.wait();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if !cfg!(debug_assertions) {
                let runtime_dir = app.path().resource_dir()?.join("runtime").join("server");
                let app_data_dir = app.path().app_data_dir()?;
                fs::create_dir_all(&app_data_dir)?;
                let node = runtime_dir.join(if cfg!(windows) { "node.exe" } else { "node" });
                let converter = runtime_dir.join(if cfg!(windows) {
                    "ada-pdf-to-html.exe"
                } else {
                    "ada-pdf-to-html"
                });
                let mut command = Command::new(node);
                command
                    .current_dir(&runtime_dir)
                    .arg("integrations/server.mjs")
                    .env("INTEGRATION_PORT", "1421")
                    .env("PLAYWRIGHT_BROWSERS_PATH", runtime_dir.join("browsers"))
                    .env("ADA_PDF_CONVERTER", converter)
                    .env(
                        "ADA_LLAMA_SERVER",
                        runtime_dir.join("llama").join(if cfg!(windows) {
                            "llama-server.exe"
                        } else {
                            "llama-server"
                        }),
                    )
                    .env("ADA_APP_DATA_DIR", app_data_dir);

                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    command.creation_flags(0x08000000);
                }

                let child = command.spawn()?;
                app.manage(IntegrationService(Mutex::new(child)));
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running ADA Remediation AI Tool");
}

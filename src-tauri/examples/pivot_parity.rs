// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
#![cfg_attr(not(feature = "native-polars"), allow(dead_code))]
#[cfg(feature = "native-polars")]
mod probe {
    mod native_polars {
        include!("../src/native_polars.rs");
        pub fn live(reg: &Registry) -> usize {
            reg.0.lock().unwrap().len()
        }
    }
    #[tauri::command]
    fn live(state: tauri::State<'_, native_polars::Registry>) -> usize {
        native_polars::live(&state)
    }
    #[tauri::command]
    fn finish(app: tauri::AppHandle, ok: bool, report: String) {
        println!("QA {ok} {report}");
        app.exit(if ok { 0 } else { 1 });
    }
    pub fn run() {
        let handler: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
            native_polars::polars_register,
            native_polars::polars_aggregate,
            native_polars::polars_release,
            live,
            finish
        ];
        tauri::Builder::default()
            .manage(native_polars::Registry::default())
            .invoke_handler(move |invoke| {
                println!("IPC {}", invoke.message.command());
                handler(invoke)
            })
            .setup(|app| {
                tauri::WebviewWindowBuilder::new(
                    app,
                    "pivot-parity-1218",
                    tauri::WebviewUrl::App("scripts/pivot-parity/index.html".into()),
                )
                .visible(false)
                .focused(false)
                .incognito(true)
                .build()?;
                Ok(())
            })
            .run(tauri::generate_context!())
            .unwrap();
    }
}
fn main() {
    #[cfg(feature = "native-polars")]
    probe::run();
    #[cfg(not(feature = "native-polars"))]
    panic!("Enable the native-polars Cargo feature");
}

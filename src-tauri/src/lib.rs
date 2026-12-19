// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

mod migrate;
#[cfg(all(desktop, feature = "native-polars"))]
mod native_polars;
#[cfg(all(desktop, feature = "native-polars"))]
mod native_rows;
#[cfg(all(desktop, feature = "native-polars"))]
#[tauri::command]
async fn polars_pivot_frame(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, native_rows::Registry>,
    request: native_rows::Request,
) -> Result<tauri::ipc::Response, String> {
    state.pivot_frame(window.label(), request).map(tauri::ipc::Response::new)
}
#[cfg(all(desktop, feature = "native-polars"))]
#[tauri::command]
async fn polars_rows(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, native_rows::Registry>,
    request: native_rows::Request,
) -> Result<native_rows::Reply, String> {
    state.run(window.label(), request)
}
#[cfg(all(desktop, feature = "native-polars"))]
#[tauri::command]
async fn polars_columns(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, native_rows::Registry>,
    request: tauri::ipc::Request<'_>,
) -> Result<usize, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected column bytes".into());
    };
    state.append_binary(window.label(), bytes)
}
mod save_panel;
mod video_wrapper;
mod youtube_pip;
mod picture_in_picture;
mod plugin_scheme;

use tauri::Manager;

// The one name the Rust menu item and the frontend listener agree on. Kept in
// sync by hand with MENU_IMPORT_APPS in src/components/LeftRail.tsx -- there
// is no shared type between the two sides for a bare event name.
#[cfg(desktop)]
const IMPORT_MENU_ID: &str = "file-import-apps";
#[cfg(desktop)]
const IMPORT_MENU_EVENT: &str = "menu://import-apps";

// The same arrangement for File > New Workspace…, kept in sync by hand with
// MENU_NEW_WORKSPACE in src/components/LeftRail.tsx.
#[cfg(desktop)]
const NEW_WORKSPACE_MENU_ID: &str = "file-new-workspace";
#[cfg(desktop)]
const NEW_WORKSPACE_MENU_EVENT: &str = "menu://new-workspace";

// Window ▸ Keep Sidebar Open. Kept in sync by hand with SIDEBAR_PIN in
// src/hooks/useWindowMenuPins.ts.
#[cfg(desktop)]
const KEEP_SIDEBAR_OPEN_ID: &str = "window-keep-sidebar-open";
#[cfg(desktop)]
const KEEP_SIDEBAR_OPEN_EVENT: &str = "menu://toggle-sidebar-pin";

// Window ▸ Keep Rita Open, ⌘⇧A. Kept in sync by hand with RITA_PIN in
// src/hooks/useWindowMenuPins.ts; the accelerator is the shortcut
// useDashboardShortcuts handles in the browser build.
#[cfg(desktop)]
const KEEP_RITA_OPEN_ID: &str = "window-keep-rita-open";
#[cfg(desktop)]
const KEEP_RITA_OPEN_EVENT: &str = "menu://toggle-rita-pin";

/// The Window menu's check items, so `set_window_pin` can reach them:
/// `Menu::get` searches the top level only, never a submenu.
#[cfg(desktop)]
struct WindowPins(Vec<tauri::menu::CheckMenuItem<tauri::Wry>>);

/// Edits the stock menu bar: "New Workspace…" at the top of File, and the
/// pin toggles at the bottom of Window, below its own Minimize/Zoom items.
///
/// `#[cfg(desktop)]` because `tauri::menu` exists only on desktop targets.
/// This line builds none other, so the attribute changes nothing here; it is
/// kept so this code is main's and v7.0.0's, where the iPad build needs it.
#[cfg(desktop)]
fn install_menu_items(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
    use tauri::Manager;

    let menu = Menu::default(app)?;
    let import_apps = MenuItem::with_id(app, IMPORT_MENU_ID, "Import apps.json…", true, None::<&str>)?;
    let new_workspace =
        MenuItem::with_id(app, NEW_WORKSPACE_MENU_ID, "New Workspace…", true, None::<&str>)?;
    // Disabled and unchecked until the UI reports the active workspace's
    // pin (useWindowMenuPins): no workspace is open at launch.
    let keep_sidebar_open = CheckMenuItem::with_id(
        app, KEEP_SIDEBAR_OPEN_ID, "Keep Sidebar Open", false, false, None::<&str>,
    )?;
    let keep_rita_open = CheckMenuItem::with_id(
        app, KEEP_RITA_OPEN_ID, "Keep Rita Open", true, false, Some("CmdOrCtrl+Shift+A"),
    )?;

    // Start from the default menu and edit it, rather than rebuilding the bar:
    // App/Edit/View/Window/Help all carry platform behaviour we would have to
    // reproduce by hand, and silently lose if we got it wrong.
    for kind in menu.items()? {
        if let Some(submenu) = kind.as_submenu() {
            match submenu.text()?.as_str() {
                "File" => {
                    submenu.insert(&import_apps, 0)?;
                    // Directly after Import, so the two items this app adds sit together.
                    submenu.insert(&new_workspace, 1)?;
                }
                "Window" => {
                    submenu.append(&PredefinedMenuItem::separator(app)?)?;
                    submenu.append(&keep_sidebar_open)?;
                    submenu.append(&keep_rita_open)?;
                }
                _ => {}
            }
        }
    }

    app.manage(WindowPins(vec![keep_sidebar_open, keep_rita_open]));
    app.set_menu(menu)?;
    Ok(())
}

/// Whether a File menu item's handler lives in the main window, so the main
/// window comes forward before the event goes out. The menu bar is the app's,
/// so a viewer window may be the focused one; only the main window has the
/// rail that opens the workspace dialog and the Import picker, so without this
/// either would open behind the viewer (review m70).
#[cfg(desktop)]
fn focuses_main_window(id: &str) -> bool {
    id == IMPORT_MENU_ID || id == NEW_WORKSPACE_MENU_ID
}

/// Sets a Window-menu pin's checkmark and whether it can be chosen. The UI
/// owns the pin and calls this whenever it changes, from any source.
#[tauri::command]
fn set_window_pin(app: tauri::AppHandle, id: String, checked: bool, enabled: bool) -> Result<(), String> {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        if let Some(pins) = app.try_state::<WindowPins>() {
            if let Some(item) = pins.0.iter().find(|item| item.id().0 == id) {
                item.set_checked(checked).map_err(|e| e.to_string())?;
                item.set_enabled(enabled).map_err(|e| e.to_string())?;
            }
        }
    }
    #[cfg(not(desktop))]
    let _ = (app, id, checked, enabled);
    Ok(())
}

/// iPadOS: let the page cover the whole screen, edge to edge.
///
/// WKWebView's scroll view adjusts its content inset for the safe area by
/// default, so the page's viewport stopped short of the screen: 1136 pt of an
/// 1180 pt iPad, with the 44 pt left over painted in the page background, which
/// read as the rail's background stopping ~20 pt short of the bottom (Episode 7
/// gap (b), measured in the simulator, 2026-10-11). The page already lays
/// itself out inside the safe area with env(safe-area-inset-*)
/// (viewport-fit=cover, --safe-top / --safe-bottom in styles.css), so the
/// native adjustment only double-counted it. Never = 2
/// (UIScrollViewContentInsetAdjustmentBehavior).
#[cfg(target_os = "ios")]
fn cover_screen_edges(window: &tauri::WebviewWindow) {
    let result = window.with_webview(|webview| unsafe {
        use objc2::{msg_send, runtime::AnyObject};
        let wk = webview.inner() as *mut AnyObject;
        let scroll: *mut AnyObject = msg_send![wk, scrollView];
        let _: () = msg_send![scroll, setContentInsetAdjustmentBehavior: 2isize];
    });
    if let Err(error) = result {
        eprintln!("ios: cannot reach the web view to cover the screen edges: {error}");
    }
}

/// Whether a page is the app's own (the bundled frontend, or the dev server), not a site shown in a player window.
#[cfg(any(target_os = "macos", test))]
fn is_app_page(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" => true,
        "http" | "https" => matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "tauri.localhost")),
        _ => false,
    }
}

/// macOS: let the app's pages draw at the display's refresh rate.
///
/// WKWebView holds a page's rendering updates near 60 a second whatever the
/// display does (WebKit's "prefer page rendering updates near 60fps" feature,
/// on by default), so on a 120 Hz display the charts drew every other refresh:
/// measured 2026-12-13 on Tauri 2.11.5 / wry 0.55.1, the page's frame callback
/// ran at 60 Hz with the feature on and 120 Hz with it off -- when it is turned
/// off as the web view is made; turned off at the page's load it stayed at 60.
/// The feature is only reachable through WKPreferences' private `_features`
/// list, so this is macOS only (a notarized DMG; not for an App Store build),
/// and a WebKit that no longer has the methods or the feature leaves the page
/// as it was.
#[cfg(target_os = "macos")]
fn follow_display_refresh(webview: &tauri::Webview) {
    let result = webview.with_webview(|webview| unsafe {
        use objc2::{msg_send, runtime::{AnyClass, AnyObject, Bool}, sel};
        use std::ffi::{c_char, CStr};
        let view: *mut AnyObject = webview.inner().cast();
        let configuration: *mut AnyObject = msg_send![view, configuration];
        let preferences: *mut AnyObject = msg_send![configuration, preferences];
        let Some(class) = AnyClass::get(c"WKPreferences") else { return };
        if preferences.is_null()
            || class.class_method(sel!(_features)).is_none()
            || !class.responds_to(sel!(_setEnabled:forFeature:))
        {
            return;
        }
        let features: *mut AnyObject = msg_send![class, _features];
        if features.is_null() {
            return;
        }
        let count: usize = msg_send![features, count];
        for index in 0..count {
            let feature: *mut AnyObject = msg_send![features, objectAtIndex: index];
            let key: *mut AnyObject = msg_send![feature, key];
            if key.is_null() {
                continue;
            }
            let text: *const c_char = msg_send![key, UTF8String];
            if !text.is_null() && CStr::from_ptr(text).to_bytes() == b"PreferPageRenderingUpdatesNear60FPSEnabled" {
                let _: () = msg_send![preferences, _setEnabled: Bool::NO, forFeature: feature];
            }
        }
    });
    if let Err(error) = result {
        eprintln!("macos: cannot reach the web view to follow the display's refresh rate: {error}");
    }
}

// The iOS Swift shim calls start_app() to launch the Rust runtime; this
// attribute is what exports it on mobile targets, so it is not decorative
// and must not be removed as unused. Inert on desktop.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = plugin_scheme::register(tauri::Builder::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init());

    // The MCP bridge: debug builds with the `mcp-bridge` feature only, bound to
    // loopback (the plugin's own default is every interface).
    #[cfg(all(debug_assertions, feature = "mcp-bridge"))]
    let builder = builder.plugin(
        tauri_plugin_mcp_bridge::Builder::new()
            .bind_address("127.0.0.1")
            .build(),
    );

    #[cfg(all(desktop, feature = "native-polars"))]
    let builder = builder
        .manage(native_polars::Registry::default())
        .manage(native_rows::Registry::default())
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                webview.state::<native_rows::Registry>().release(webview.label());
                webview.state::<native_polars::Registry>().release(webview.label(), None);
            }
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window.state::<native_rows::Registry>().release(window.label());
                window.state::<native_polars::Registry>().release(window.label(), None);
            }
        })
        .invoke_handler(tauri::generate_handler![
            video_wrapper::video_wrapper_port, set_window_pin, save_panel::save_workspace_panel,
            youtube_pip::youtube_pip_open,
            youtube_pip::youtube_pip_close,
            youtube_pip::youtube_pip_is_open,
            picture_in_picture::picture_in_picture_fit,
            picture_in_picture::picture_in_picture_park,
            picture_in_picture::picture_in_picture_release,
            picture_in_picture::picture_in_picture_set_muted,
            picture_in_picture::picture_in_picture_mute_state,
            picture_in_picture::picture_in_picture_captured_audio,
            picture_in_picture::picture_in_picture_open_settings,
            polars_rows, polars_pivot_frame, polars_columns, native_polars::polars_register, native_polars::polars_aggregate, native_polars::polars_release
        ]);
    #[cfg(not(all(desktop, feature = "native-polars")))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        video_wrapper::video_wrapper_port, set_window_pin, save_panel::save_workspace_panel,
            youtube_pip::youtube_pip_open,
            youtube_pip::youtube_pip_close,
            youtube_pip::youtube_pip_is_open,
            picture_in_picture::picture_in_picture_fit,
            picture_in_picture::picture_in_picture_park,
            picture_in_picture::picture_in_picture_release,
            picture_in_picture::picture_in_picture_set_muted,
            picture_in_picture::picture_in_picture_mute_state,
            picture_in_picture::picture_in_picture_captured_audio,
            picture_in_picture::picture_in_picture_open_settings
    ]);
    let builder = builder
        .setup(|app| {
            // Restore the baseline storage fix from 4ac9cd071 (issue #316).
            // Root-level settings seed before nested stores create directories.
            match app.path().app_data_dir() {
                Ok(dir) => {
                    // Before the window exists, so the app never reads a
                    // folder mid-migration. A failure leaves the folder as it
                    // was and the app still starts.
                    if let (Some(parent), Some(name)) = (dir.parent(), dir.file_name().and_then(|n| n.to_str())) {
                        match migrate::migrate_data(parent, name) {
                            Ok(Some(backup)) => eprintln!("migrated {}; the previous folder is now {}", migrate::SOURCE, backup.display()),
                            Ok(None) => {}
                            Err(error) => eprintln!("data migration from {} failed: {error}", migrate::SOURCE),
                        }
                    }
                    if let Err(error) = std::fs::create_dir_all(&dir) {
                        eprintln!("cannot create {}: {error}", dir.display());
                    }
                    picture_in_picture::keep_hide_mute_in(&dir);
                }
                Err(error) => eprintln!("no app-data directory: {error}"),
            }
            // A missing menu item must not make the application unusable.
            #[cfg(desktop)]
            if let Err(error) = install_menu_items(app.handle()) {
                eprintln!("menu: cannot edit the menu bar: {error}");
            }
            // tauri.conf.json marks the main window "create": false, so it is
            // built only now, after the migration above.
            if let Some(config) = app.config().app.windows.first() {
                let _window = tauri::WebviewWindowBuilder::from_config(app.handle(), config)?.build()?;
                #[cfg(target_os = "ios")]
                cover_screen_edges(&_window);
            }
            Ok(())
        });

    // Every window of the app's own pages, the ones the frontend opens too, as its web view is made: set once a
    // page has begun to load, the preference changes nothing (measured; see follow_display_refresh).
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("display-refresh")
            .on_webview_ready(|webview| {
                if webview.url().is_ok_and(|url| is_app_page(&url)) {
                    follow_display_refresh(&webview);
                }
            })
            .build(),
    );

    #[cfg(desktop)]
    let builder = builder
        .on_menu_event(|app, event| {
            use tauri::{Emitter, Manager};
            if focuses_main_window(event.id().as_ref()) {
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.set_focus();
                }
            }
            if event.id() == IMPORT_MENU_ID {
                // Fire-and-forget: the frontend owns the picker and every
                // refusal message, so there is nothing to report back here.
                let _ = app.emit(IMPORT_MENU_EVENT, ());
            } else if event.id() == NEW_WORKSPACE_MENU_ID {
                // Fire-and-forget: the rail opens the dialog, and the dialog
                // reports its own failures.
                let _ = app.emit(NEW_WORKSPACE_MENU_EVENT, ());
            } else if event.id() == KEEP_SIDEBAR_OPEN_ID {
                // The UI flips the active workspace's pin and sends the
                // checkmark back through set_window_pin.
                let _ = app.emit(KEEP_SIDEBAR_OPEN_EVENT, ());
            } else if event.id() == KEEP_RITA_OPEN_ID {
                let _ = app.emit(KEEP_RITA_OPEN_EVENT, ());
            }
        });

    builder
        .build(tauri::generate_context!())
        .expect("error while running BDOBB")
        .run(|app, event| {
            if let tauri::RunEvent::WindowEvent {label, event, ..} = &event {
                match event {
                    tauri::WindowEvent::Destroyed if label == "main" => youtube_pip::close_all(app),
                    tauri::WindowEvent::CloseRequested {..} => youtube_pip::user_close_requested(app, label),
                    _ => {}
                }
            }
            // Quit hands Chrome's floating player back (picture_in_picture, spec Flow 4).
            if let tauri::RunEvent::Exit = event {
                picture_in_picture::release_all();
            }
        });
}

#[cfg(all(test, desktop))]
mod menu_tests {
    use super::*;

    #[test]
    fn both_file_menu_items_bring_the_main_window_forward() {
        assert!(focuses_main_window(IMPORT_MENU_ID));
        assert!(focuses_main_window(NEW_WORKSPACE_MENU_ID));
        assert!(!focuses_main_window("quit"));
    }
}

#[cfg(test)]
mod app_page_tests {
    use super::is_app_page;

    fn page(url: &str) -> bool {
        is_app_page(&url.parse().unwrap())
    }

    #[test]
    fn the_bundled_frontend_and_the_dev_server_are_the_apps_pages() {
        assert!(page("tauri://localhost/"));
        assert!(page("tauri://localhost/index.html?window=2"));
        assert!(page("http://localhost:1420/"));
        assert!(page("http://127.0.0.1:1420/"));
        assert!(page("https://tauri.localhost/"));
    }

    #[test]
    fn a_site_shown_in_a_player_window_is_not() {
        assert!(!page("https://www.youtube.com/embed/abc"));
        assert!(!page("https://localhost.example.com/"));
        assert!(!page("about:blank"));
        assert!(!page("data:text/html,hi"));
    }
}

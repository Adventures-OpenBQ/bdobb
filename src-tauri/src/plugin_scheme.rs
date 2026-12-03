// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

use tauri::http;

const SHELL: &str = include_str!("../plugin-shell/shell.js");
const HASH: &str = include_str!("../plugin-shell/shell.hash");

/// The upstream floor, with the shell's own hash as the only script source.
fn frame_csp(shell_hash: &str) -> String {
    format!("default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; script-src '{shell_hash}' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; worker-src blob:; connect-src 'none'; frame-src 'none'")
}

fn shell_page() -> String {
    format!("<!doctype html><html data-ws=\"{{&quot;probes&quot;:[&quot;connect&quot;,&quot;img&quot;,&quot;inline&quot;,&quot;eval&quot;]}}\"><head><meta charset=\"utf-8\"><meta name=\"referrer\" content=\"no-referrer\"><style>html,body,#root{{margin:0;width:100%;height:100%;overflow:hidden}}</style></head><body><div id=\"root\"></div><script>{SHELL}</script></body></html>")
}

/// Serves the sandboxed plugin frame (`bdobb-plugin://localhost/`; `http://bdobb-plugin.localhost/` on Windows/Linux).
/// The policy is a real response header so the frame cannot loosen it.
pub fn register<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.register_uri_scheme_protocol("bdobb-plugin", |_ctx, _req| {
        http::Response::builder()
            .header("Content-Type", "text/html; charset=utf-8")
            .header("Content-Security-Policy", frame_csp(HASH.trim()))
            .body(shell_page().into_bytes())
            .expect("static response")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frame_csp_is_the_locked_floor_plus_the_shell_hash() {
        let csp = frame_csp("sha256-abc=");
        assert!(csp.contains("script-src 'sha256-abc=' blob:"));
        assert!(csp.contains("default-src 'none'"));
        assert!(csp.contains("connect-src 'none'"));
        assert!(!csp.contains("'unsafe-eval'"));
    }
}

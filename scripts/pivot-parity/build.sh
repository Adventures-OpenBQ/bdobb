#!/bin/sh
# Copyright 2026 SecretoftheUniverse.com LLC.
# SPDX-License-Identifier: AGPL-3.0-only
set -eu
: "${CARGO_TARGET_DIR:?Use an isolated Cargo target directory}"
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-3}"
export CARGO_PROFILE_DEV_DEBUG=0 CARGO_INCREMENTAL=0
export TAURI_CONFIG='{"identifier":"com.bdobb.qa.pivotparity1218","build":{"devUrl":"http://127.0.0.1:46483"}}'
cargo build --locked --offline --manifest-path src-tauri/Cargo.toml --features native-polars --example pivot_parity

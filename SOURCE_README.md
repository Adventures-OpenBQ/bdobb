# Corresponding source for V10 combined table, SQL and presentation updates

Repository: Adventures-OpenBQ/bdobb
Table implementation baseline: b09d28f88edfa0b95629290cec0fa56059e829c0
Application license: AGPL-3.0-only, with retained third-party and earlier Apache grants.

This complete edition carries the V4/V5 table footer, linked SQL, sector heatmap and Statement/Pivot presentation updates. It preserves V10 Live Grid, Day/Live chart guests, quotes, News batching, Rita/MCP, fiscal provenance and native exports. It includes validated Workspace presentation sync, compact rows, fractional-percent menus and GET/POST request identity fencing. Historical source offers retain their original scope.

The current edition also reserves the full 44-point member controls in short touch cards, including their borders. The sector example test covers delayed real matrix-row delivery. These maintenance changes are included in this source archive.

## Verify the source

After extracting, run `python3 -B verify-source.py` before installing dependencies
or generating build output. SOURCE-MANIFEST.json binds every source leaf; verify
the downloaded archive against its separately published SHA256SUMS. Historical
source offers remain available and identify their own historical builds.

## Exact dependency distributions

DEPENDENCY-SOURCES.json is the authoritative inventory. Obtain the following
original-distribution archives, whose selected inner package bytes were checked
against their SHA-256 hashes and the current lockfile integrities:

- `dependency-pack-a1b2ab0d108e6dbb7044.tar.gz`
  SHA-256: `64f4103bcdeb91c76a8cf45ab0118c574a8ceef84152de0a8c7eb958b8aa9941`
  URL: https://github.com/Adventures-OpenBQ/bdobb/releases/download/agpl-dependencies-a1b2ab0d108e/dependency-pack-a1b2ab0d108e6dbb7044.tar.gz
- `dependency-supplement-8ee464578a28d424dd26.tar.gz`
  SHA-256: `f91d0b7e758f23883cf63777288ba488baca4558adf2d2ede23c2061465f3831`
  URL: https://github.com/Adventures-OpenBQ/bdobb/releases/download/agpl-dependencies-8ee464578a28/dependency-supplement-8ee464578a28d424dd26.tar.gz
- `dependency-pack-native-tls-1121714ec7b0c0b0e2ce.tar.gz`
  SHA-256: `877fb7e2f9b54c6c879f3a9c2e6c756ae07d5bac53c435a8b9d308a8a06f93c6`
  URL: https://github.com/Adventures-OpenBQ/bdobb/releases/download/agpl-dependencies-native-tls-1121714ec7b0/dependency-pack-native-tls-1121714ec7b0c0b0e2ce.tar.gz
- `dependency-pack-release-refresh-0bd7aebfa5387bd11e05.tar.gz`
  SHA-256: `8e78effe912288aad416aeeef6864fa5d5b3e392a236e2c4f04b125fa900e31a`
  URL: https://github.com/Adventures-OpenBQ/bdobb/releases/download/agpl-dependencies-refresh-0bd7aebfa538/dependency-pack-release-refresh-0bd7aebfa5387bd11e05.tar.gz

DEPENDENCY-COVERAGE.json retains the preceding shared-pack inventory and binds current Cargo locks. Its historical pnpm inventory does not establish complete current distribution coverage. LINKED-SQL-DEPENDENCIES.json binds the thirty-three additional official npm distributions, including DuckDB-Wasm, Apache Arrow and the CodeMirror 6 SQL editor packages, to the exact current root lock. Obtain each listed HTTPS distribution and verify SHA-512 lock integrity and SHA-256 before extraction. Every preexisting root lock package record is unchanged. No complete shared archive for the thirty-three additions is claimed. The nested vendored Tao development lock has a separate disclosed inventory; local/path packages remain in this tree.

Original package notices, licenses and full published distributions remain intact.
The preserved distributions are not a populated pnpm store or a claim of an
offline build on every OS. Platform SDKs and general-purpose compilers are not
bundled. Retained source/member and license evidence keeps its original scope.

## Build

Use the pinned toolchain from package.json, Cargo manifests and
`scripts/pivot-toolchain.json`: Rust 1.98.1 and wasm-bindgen 0.2.128.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm pivot:build
pnpm pivot:verify
pnpm typecheck
pnpm build
pnpm tauri:build
```

A self-build is distinct from the signed/notarized official macOS downloads.
Signing requires the builder's own account credentials. No credentials or user
data belong in corresponding source or release artifacts. A downstream modified
build must regenerate its own source offer, not reuse this edition's identity.

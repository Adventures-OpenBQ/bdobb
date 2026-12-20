# Corresponding source for V9 combined table, SQL and presentation updates

Repository: Adventures-OpenBQ/bdobb
Runtime implementation snapshot: 3bc11a7ccdef7e360afc436c1bed48e5444e5e8c
Application license: AGPL-3.0-only, with retained third-party and earlier Apache grants.

This complete edition carries the V4/V5 table footer, linked SQL, sector heatmap and Statement/Pivot presentation updates while retaining V9 financial/chart evidence, IMF/PortWatch, rich KPI and chart recipes, alongside News, pinned cards, video and Rita/MCP support, iOS content-before-picker exports, safe areas and touch gestures. Validated Workspace presentation sync is included. Build from the complete source archive identified by Help → Source Code. Historical archives identify their own earlier builds.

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

DEPENDENCY-COVERAGE.json retains the preceding shared-pack inventory and its
Cargo lock hashes. Its earlier pnpm inventory and shared-archive closure flag do
not establish complete current coverage. LINKED-SQL-DEPENDENCIES.json binds the
thirty-three additional registry distributions, including DuckDB-Wasm, Apache
Arrow and the CodeMirror 6 SQL editor packages, to this edition's exact root
lock. Obtain each compressed distribution from its listed HTTPS URL and verify
its SHA-512 lock integrity and SHA-256 before extraction. Existing package
records are unchanged; cliui@9.0.1 was removed from the lock inventory. No
complete shared archive for the new thirty-three packages is claimed. The nested
vendored Tao development lock retains its separate historical disclosure.
Local/path packages are in this source tree.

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

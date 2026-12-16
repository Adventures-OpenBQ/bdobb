# Corresponding source for main (main source and browser-readiness refresh, 2026-12-12)

Repository: Adventures-OpenBQ/bdobb
Source checkpoint: 7a790bab6fbf3a44b51d5036880c23e256cfdae4
Application license: AGPL-3.0-only, with retained third-party and earlier Apache grants.

This source-only refresh preserves public main’s qualified backend pin
10facfb7766997fe2d6f8c1d9c4a081a5c665824 and adds staged replacement-source
and graph readiness checks to the live-return browser regression. Production
TypeScript, Rust and dependency locks remain unchanged from public main6e9d6de3.
No new installer is represented by the E2E-only correction.

This edition retains the paired Art’s Charts gateway/browser twenty-symbol and
clock-bar grammar, corrected plugin parameter/stream ordering, and the verified
News seed/reconnect ordering correction.
Source-offer assembly changes metadata only from the checkpoint above; runtime,
lockfiles, native source and packaged chart implementations retain that checkpoint’s
exact bytes. The app’s Help → Source Code links to this edition.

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

DEPENDENCY-COVERAGE.json binds the current root pnpm lock and application/build/tool
Cargo locks, including their development, optional and platform-specific records.
The vendored Tao tree's standalone Cargo.lock is retained unchanged and listed
separately; it is not the application's selected root native resolution and its
independent development closure is not claimed. Local/path packages are in this
source tree. Earlier NATIVE-TLS coverage is historical; the primary current
coverage above includes the currently selected TLS crates.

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

## Qualified Libre recipe carry

This main checkpoint also retains the already-qualified Libre SPY holdings
adapter (SEC N-PORT attribution and filing period) and symbol-specific SEC
point-fact scale/source-selection repair. The complete Libre recipe tree is
byte/mode identical to its qualified 6fe83d19 source. The source merge retains
that deployed-source commit and its holdings parent in history. Existing
Rita/MCP/chart and newer main capabilities are preserved; no live service was
changed by this source carry. Aggregate SEC frames remain outside this repair.
These recipe files do not change the BDOBB desktop runtime; the matching
source offer metadata is refreshed separately for the current main tree.

## Stream pooling refresh (2026-12-11)

This main checkpoint adds runtime changes made after the Libre recipe carry:
Live Grid, Day Chart quotes and News wire apply streamed messages once per
frame, the table cell change flash lasts 250 ms, the Day Chart status line
counts partial and error tiles separately, and the standalone native build and
release cleanup are supervised. Lockfiles and dependency records are
unchanged; only this file, the source offer, the manifest and the coverage
checkpoint are refreshed.

## Combined weekly table and presentation integration

Main carries the V4/V5 footer, compact presentation, packed pivot and linked SQL/sector updates plus Libre financial statements, FINRA and effective theme handling, while retaining main TemporalDB and Arts features. The exact current source identity and URL are recorded in source-offer.json.

The prior shared dependency packs are retained historical inputs, without a complete current archive closure claim. LINKED-SQL-DEPENDENCIES.json lists nineteen additional official npm distributions bound to the current root lock; verify each SHA-512 integrity and SHA-256 before extraction. Existing package records are unchanged. Current application/build Cargo inventories remain separately disclosed.

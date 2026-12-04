# Local worker build

MapLibre GL JS is pinned to 6.20.0. Its default opaque-origin worker factory
fetches the worker source and creates a data URL. The existing BDOBB add-in
sandbox permits blob workers and refuses all network connections and data
workers. The unmodified factory fails that policy, including with a local blob.

The build checks the upstream factory's SHA-256, then replaces only that factory
with direct construction of a classic blob worker. The worker is bundled into
one IIFE without external imports. Its bytes reach the guest through the host's
existing integrity-checked `core:asset:read` capability. The replacement refuses
non-blob worker URLs. No host CSP or iframe sandbox permission is changed.

`build.mjs` stops if the pinned version or original factory changes. Retain the
upstream BSD notices alongside the modified distribution. Browser acceptance
runs in an opaque `allow-scripts` frame with the same CSP floor, records requests
and tests malformed worker and unavailable WebGL messages separately. This is
browser evidence; native install and transport qualification are separate.

Build with `pnpm --dir plugins/maps install --frozen-lockfile --ignore-scripts`
and `pnpm --dir plugins/maps build`. The `dist` folder is the installable package.
The host records its own per-file integrity hashes when it installs the folder;
`dist/integrity.json` is an additional reproducible build inventory.

Named geography, format readers, declared source layers, time controls and
selection/persistence are implemented in the next task. Until then the renderer
reports those missing adapters explicitly. This package is under development.

# Release records: what changed on v3 to v10 (2026-12-08)

For the pipeline that publishes the `agpl-v*` source releases and dependency
packs for Adventures-OpenBQ/bdobb. The release records in the repository were
not regenerated; this note lists what a regeneration has to pick up.

## What changed in the dependencies, on every line v3 to v10

- **Added:** `klinecharts@10.1.1` (Apache-2.0), npm integrity
  `sha512-M0vlViOKTFaXfvKW1oOT+ZCt3LbVtIgmgJN6m+c7Fqf3vQdMD4lDtbxjZwAIrbAsU12C134ssBQyjwVx66jZ0g==`.
  It is not in the shared dependency pack `a1b2ab0d108e`, so it needs a
  supplement pack. It ships its own `LICENSE` and `NOTICE`, and the `NOTICE`
  carries TradingView's copyright for derived code.
- **Removed:** `lightweight-charts@5.0.8` and its only dependency
  `fancy-canvas@2.1.0`. The licence evidence folder
  (`LICENSES/dependency-evidence`) still holds `fancy-canvas/2.1.0` on every
  line.
- **Already regenerated in each commit:** `THIRD_PARTY_NOTICES.md` and
  `NOTICE`. Nothing else in the records was touched.

## Per line

All tips are on both `Adventures-OpenBQ/bdobb` and
`Adventures-OpenBQ/bdobb-private`, branch `release/vN`.

| Line | Tip to publish from | Commit with the change | `pnpm-lock.yaml` SHA-256 at the tip | Source offer in the repo |
|---|---|---|---|---|
| v3 | `7d2ca3d1d6c51a30462f1ed4d389d3cfea2bf9fe` | `7d2ca3d` | `3455f7803cf5eb9c45c2337a28de606d3423349160cdf5e5bd01e2d78a4ccfe9` | `4d6e03294cb3` |
| v4 | `7a7f9e111fcc651f9e6a9881d206b0de3996f14b` | `7a7f9e1` | `ed59377f33ee5cca8cb179ec84eaff9f6aecfc280a24d82436d8aefc6d0f5c60` | `c0b7472c4877` |
| v5 | `193c44935136715b62be55702bb89505b1c5c92f` | `193c449` | `ee725a54011046f710410c2c4ab615914749129f6c0076e01172d23d24ebc0af` | `f10cd51f315d` |
| v6 | `20e489fe4ee5161ad0bbda9732094098867f32f8` | `20e489f` | `ee725a54011046f710410c2c4ab615914749129f6c0076e01172d23d24ebc0af` | `1451965d8235` |
| v7 | `de2f0f5f8a901ae6c6fadfdd3805f73b22fb9d40` | `de2f0f5` | `ee725a54011046f710410c2c4ab615914749129f6c0076e01172d23d24ebc0af` | `d2370c958585` |
| v8 | `6084776d00bbe17c7a4d434cfd1e8c44edc34695` | `6084776` | `ee725a54011046f710410c2c4ab615914749129f6c0076e01172d23d24ebc0af` | `d23ef9bf45d1` |
| v9 | `bf6e9882debfdcca8cd929d42b2951452964df2c` | `bf6e988` | `ee725a54011046f710410c2c4ab615914749129f6c0076e01172d23d24ebc0af` | `ea098ca4f577` |
| v10 | `9b9cadd99b5351ea7825b1337cc775cc80508ed1` | `997b0de` (added KLineChart), `fbf3541` (removed Lightweight Charts) | `30a456aa0d0455526b7a0d87e63c6a42a90111d9cd662dbfe90b0a7330ba49b9` | `7beb4a953349` |

## Things the pipeline should know

- **The records were already behind before this change.** On v4 to v10 the
  lockfile hash recorded in `DEPENDENCY-COVERAGE.json` did not match the
  lockfile even one commit before the change, so a regeneration will also pick
  up other work merged since the records were made. v3 has no recorded
  lockfile hash at all.
- **`SOURCE-MANIFEST.json` does not verify on v10.** `verify-source.py` fails
  at the current tip and also at the 2026-12-04 export commit (`ed3e78e8`). It
  was not run on the other lines.
- **v10's source offer points at a release that does not exist.**
  `agpl-v10.0.0-7beb4a953349` returns not found on GitHub. The source releases
  the v3 to v9 offers point at do appear in the release list.
- **v5 to v10 still list the old packages.** Their `DEPENDENCY-COVERAGE.json`
  names `lightweight-charts` and `fancy-canvas` and does not name
  `klinecharts`. v3 and v4 list neither.
- **The 10.0.0 release notes are stale.** `docs/releases/v10.0.0-release-notes.md`
  still says the Live Chart is drawn on lightweight-charts with a TradingView
  credit.

# Cumulative linked-table benchmark

Baseline production: `fc0b7136598bce5bf1926aaeaa291b2d77ab01ab`; candidate production: `428d9093`. Whole optimized app builds, browser filesystem shims, deterministic local fixture.

20 accepted measured AB/BA pairs per condition; one discarded warm-up pair for each new condition. The earlier Chromium32 cohort has two documented collection blocks and two discarded warm-up pairs. Median and nearest-rank p95 are descriptive on this interactive host. Startup is context-cold (fresh context/assets), with a warm browser process and host filesystem. Warm actions run after startup and cache warming.

Completion: current active/requested/source revisions, intended UI/store state and two animation frames, then a second current-state check. Visible time includes browser-driver round trips and real width-save debounce. A separate quiet interval requires zero outstanding RPC requests and 200ms since the last worker request/reply/cancellation/termination; quiet time and CPU through that interval are recorded separately. Oracle row reads happen after timing, or in separate counter passes.

TypeScript is the shipping release selection. Rust uses an explicit optimized diagnostic selector; actual selection and Wasm requests are checked. Browser WebKit is not packaged Tauri acceptance. A passive worker request/reply/cancellation/termination wrapper is present in both variants; counter builds additionally count outgoing RPC requests and selected main-thread function calls. Counts represent attempted calls/requests, not completed native computations. No experimental cache or individual-file revision swaps.

Memory: post-GC page and each worker isolate are recorded separately outside timed segments; unavailable measurements remain null with reasons. These JS heaps and backing stores are not process RSS or native filesystem memory. The in-memory fixture remains retained after dashboard removal. Dashboard disposal must terminate all workers.

## chromium-typescript-32-wide

| Action | Pairs | Baseline median ms | Candidate median ms | Baseline p95 ms | Candidate p95 ms | Median paired C/B |
|---|---:|---:|---:|---:|---:|---:|
| context-cold startup | 20 | 1313.0 | 1311.4 | 1791.5 | 1652.6 | 0.985 |
| unrelated dashboard rename | 20 | 24.1 | 24.4 | 26.4 | 25.4 | 1.011 |
| independent card title | 20 | 61.0 | 54.1 | 99.3 | 70.0 | 0.925 |
| root width drag | 20 | 428.7 | 427.1 | 491.1 | 445.6 | 0.996 |
| open Saved editor | 20 | 119.1 | 122.7 | 162.9 | 142.9 | 1.004 |
| page Saved definitions | 20 | 65.7 | 60.5 | 96.8 | 74.3 | 0.965 |
| close Saved editor | 20 | 65.4 | 63.7 | 83.3 | 74.1 | 0.996 |
| one card layout | 20 | 52.0 | 52.1 | 106.0 | 93.0 | 0.986 |
| cached table scroll | 20 | 144.8 | 161.1 | 232.6 | 223.0 | 1.075 |
| effective group B | 20 | 1021.1 | 1027.2 | 1483.4 | 1456.8 | 1.028 |
| masked incoming group A | 20 | 75.2 | 75.7 | 118.5 | 97.8 | 0.993 |
| Refresh corrected source | 20 | 1525.9 | 1579.2 | 2106.3 | 2152.8 | 1.008 |
| Reset latest group | 20 | 971.1 | 980.2 | 1409.4 | 1424.1 | 1.018 |
| disable groups | 20 | 1520.8 | 1503.0 | 1936.8 | 2088.4 | 1.018 |
| enable groups | 20 | 983.8 | 995.4 | 1369.8 | 1482.6 | 0.997 |
| empty group value | 20 | 383.1 | 378.3 | 541.7 | 539.0 | 1.009 |
| unmatched group empty result | 20 | 361.7 | 349.7 | 519.2 | 533.8 | 1.007 |
| restore group A | 20 | 974.5 | 962.1 | 1398.0 | 1409.5 | 1.023 |
| equivalent parameter ordering | 20 | 1025.1 | 32.8 | 1363.6 | 38.3 | 0.032 |

## chromium-typescript-8-wide

| Action | Pairs | Baseline median ms | Candidate median ms | Baseline p95 ms | Candidate p95 ms | Median paired C/B |
|---|---:|---:|---:|---:|---:|---:|
| context-cold startup | 20 | 1079.0 | 1062.7 | 1276.4 | 1155.9 | 1.003 |
| unrelated dashboard rename | 20 | 16.0 | 16.2 | 22.9 | 24.3 | 1.001 |
| independent card title | 20 | 43.7 | 32.8 | 52.3 | 50.1 | 0.745 |
| root width drag | 20 | 422.8 | 420.0 | 429.6 | 425.3 | 0.994 |
| open Saved editor | 20 | 87.0 | 83.3 | 98.0 | 91.1 | 0.999 |
| page Saved definitions | 20 | 56.5 | 56.0 | 72.1 | 61.2 | 0.995 |
| close Saved editor | 20 | 44.0 | 38.7 | 55.3 | 55.0 | 0.895 |
| one card layout | 20 | 21.6 | 17.8 | 26.6 | 25.4 | 0.947 |
| cached table scroll | 20 | 103.4 | 102.0 | 121.1 | 105.6 | 0.995 |
| effective group B | 20 | 867.0 | 868.0 | 1071.4 | 915.5 | 1.008 |
| masked incoming group A | 20 | 38.5 | 32.9 | 42.4 | 39.4 | 0.937 |
| Refresh corrected source | 20 | 1400.9 | 1396.5 | 1659.7 | 1505.6 | 1.000 |
| Reset latest group | 20 | 858.5 | 873.9 | 1082.4 | 941.8 | 1.009 |
| disable groups | 20 | 1360.8 | 1370.4 | 1640.1 | 1458.3 | 1.003 |
| enable groups | 20 | 848.6 | 863.6 | 1062.0 | 932.8 | 1.009 |
| empty group value | 20 | 308.2 | 310.9 | 390.8 | 333.8 | 1.001 |
| unmatched group empty result | 20 | 289.9 | 290.2 | 365.1 | 332.8 | 1.006 |
| restore group A | 20 | 849.1 | 856.9 | 975.7 | 924.9 | 1.005 |
| equivalent parameter ordering | 20 | 913.0 | 24.0 | 1014.9 | 25.3 | 0.026 |

## chromium-typescript-8-labels

| Action | Pairs | Baseline median ms | Candidate median ms | Baseline p95 ms | Candidate p95 ms | Median paired C/B |
|---|---:|---:|---:|---:|---:|---:|
| context-cold startup | 20 | 354.3 | 353.7 | 439.7 | 439.1 | 0.997 |
| unrelated dashboard rename | 20 | 17.3 | 16.0 | 24.0 | 25.2 | 0.968 |
| independent card title | 20 | 26.3 | 18.8 | 51.7 | 61.0 | 0.882 |
| root width drag | 20 | 416.7 | 415.5 | 427.3 | 423.1 | 0.996 |
| open Saved editor | 20 | 73.3 | 74.3 | 91.2 | 92.2 | 1.002 |
| close Saved editor | 20 | 37.9 | 35.0 | 48.4 | 47.7 | 0.983 |
| one card layout | 20 | 25.2 | 23.4 | 26.7 | 30.4 | 0.923 |
| cached table scroll | 20 | 107.8 | 110.2 | 153.7 | 164.6 | 1.012 |
| effective group B | 20 | 84.7 | 84.3 | 105.4 | 99.7 | 1.002 |
| masked incoming group A | 20 | 33.5 | 34.0 | 46.2 | 41.6 | 1.004 |
| Refresh corrected source | 20 | 299.2 | 208.2 | 377.3 | 269.3 | 0.693 |
| Reset latest group | 20 | 91.7 | 91.7 | 118.3 | 105.5 | 1.002 |
| disable groups | 20 | 170.2 | 164.3 | 219.1 | 201.5 | 0.987 |
| enable groups | 20 | 87.3 | 91.5 | 132.9 | 111.9 | 1.059 |
| empty group value | 20 | 74.7 | 74.8 | 94.0 | 95.7 | 0.998 |
| unmatched group empty result | 20 | 74.7 | 74.0 | 105.5 | 92.6 | 0.998 |
| restore group A | 20 | 79.9 | 72.2 | 119.0 | 84.8 | 0.891 |
| equivalent parameter ordering | 20 | 107.9 | 19.0 | 154.0 | 24.0 | 0.165 |

## webkit-typescript-8-wide

| Action | Pairs | Baseline median ms | Candidate median ms | Baseline p95 ms | Candidate p95 ms | Median paired C/B |
|---|---:|---:|---:|---:|---:|---:|
| context-cold startup | 20 | 1436.4 | 1417.2 | 1583.7 | 1517.0 | 0.997 |
| unrelated dashboard rename | 20 | 12.1 | 12.2 | 13.6 | 13.4 | 1.002 |
| independent card title | 20 | 19.8 | 20.0 | 31.6 | 23.6 | 1.009 |
| root width drag | 20 | 373.2 | 367.9 | 377.7 | 373.3 | 0.990 |
| open Saved editor | 20 | 124.7 | 121.3 | 145.3 | 133.0 | 1.029 |
| page Saved definitions | 20 | 53.6 | 47.8 | 60.9 | 59.6 | 0.897 |
| close Saved editor | 20 | 91.3 | 84.5 | 104.7 | 94.9 | 0.930 |
| one card layout | 20 | 26.0 | 21.3 | 38.8 | 37.6 | 0.988 |
| cached table scroll | 20 | 113.7 | 118.6 | 143.4 | 130.1 | 0.955 |
| effective group B | 20 | 1168.5 | 1144.4 | 1431.8 | 1327.2 | 0.989 |
| masked incoming group A | 20 | 30.6 | 30.9 | 40.4 | 36.1 | 1.005 |
| Refresh corrected source | 20 | 1760.4 | 1800.2 | 2049.2 | 2044.6 | 1.015 |
| Reset latest group | 20 | 1167.6 | 1207.3 | 1387.0 | 1283.6 | 0.980 |
| disable groups | 20 | 1658.2 | 1699.7 | 2031.5 | 1938.5 | 1.017 |
| enable groups | 20 | 1116.2 | 1121.1 | 1381.0 | 1307.2 | 1.008 |
| empty group value | 20 | 418.4 | 429.1 | 510.3 | 527.9 | 1.023 |
| unmatched group empty result | 20 | 384.1 | 411.9 | 460.0 | 479.3 | 1.043 |
| restore group A | 20 | 1091.3 | 1136.6 | 1248.1 | 1282.0 | 1.020 |
| equivalent parameter ordering | 20 | 1174.6 | 19.9 | 1318.3 | 25.4 | 0.017 |

## webkit-typescript-32-wide

| Action | Pairs | Baseline median ms | Candidate median ms | Baseline p95 ms | Candidate p95 ms | Median paired C/B |
|---|---:|---:|---:|---:|---:|---:|
| context-cold startup | 20 | 1907.8 | 1960.1 | 2179.6 | 2428.9 | 1.013 |
| unrelated dashboard rename | 20 | 12.2 | 12.0 | 13.7 | 13.0 | 0.974 |
| independent card title | 20 | 26.7 | 25.9 | 33.1 | 33.9 | 0.952 |
| root width drag | 20 | 412.4 | 409.7 | 447.6 | 448.6 | 0.995 |
| open Saved editor | 20 | 178.8 | 182.4 | 228.8 | 217.7 | 1.035 |
| page Saved definitions | 20 | 77.5 | 77.7 | 97.3 | 104.0 | 1.014 |
| close Saved editor | 20 | 186.7 | 189.6 | 227.1 | 227.6 | 1.000 |
| one card layout | 20 | 102.6 | 63.6 | 112.0 | 105.2 | 0.765 |
| cached table scroll | 20 | 153.4 | 150.7 | 194.0 | 260.9 | 0.998 |
| effective group B | 20 | 1200.9 | 1232.8 | 1365.4 | 1541.2 | 1.000 |
| masked incoming group A | 20 | 66.4 | 64.6 | 87.3 | 85.7 | 0.985 |
| Refresh corrected source | 20 | 1805.2 | 1870.1 | 2078.4 | 2432.4 | 0.995 |
| Reset latest group | 20 | 1239.5 | 1279.5 | 1434.4 | 1550.1 | 1.037 |
| disable groups | 20 | 1749.1 | 1771.1 | 1965.9 | 2050.6 | 1.003 |
| enable groups | 20 | 1173.6 | 1195.4 | 1337.3 | 1418.3 | 1.011 |
| empty group value | 20 | 446.5 | 448.4 | 522.1 | 583.1 | 0.995 |
| unmatched group empty result | 20 | 432.9 | 420.7 | 511.3 | 625.0 | 1.009 |
| restore group A | 20 | 1166.9 | 1179.6 | 1350.0 | 1439.3 | 0.997 |
| equivalent parameter ordering | 20 | 1214.4 | 28.9 | 1406.2 | 31.7 | 0.023 |

## webkit-typescript-8-labels

| Action | Pairs | Baseline median ms | Candidate median ms | Baseline p95 ms | Candidate p95 ms | Median paired C/B |
|---|---:|---:|---:|---:|---:|---:|
| context-cold startup | 20 | 548.4 | 548.6 | 714.3 | 722.3 | 1.002 |
| unrelated dashboard rename | 20 | 11.8 | 11.9 | 18.1 | 19.7 | 1.016 |
| independent card title | 20 | 19.9 | 20.1 | 33.5 | 27.2 | 1.007 |
| root width drag | 20 | 359.2 | 360.3 | 377.5 | 374.3 | 0.999 |
| open Saved editor | 20 | 87.0 | 90.0 | 95.8 | 95.9 | 0.999 |
| close Saved editor | 20 | 35.0 | 36.1 | 49.7 | 40.8 | 1.036 |
| one card layout | 20 | 20.6 | 20.2 | 31.0 | 28.3 | 0.976 |
| cached table scroll | 20 | 397.3 | 398.2 | 504.0 | 479.0 | 1.011 |
| effective group B | 20 | 84.6 | 84.4 | 111.3 | 109.0 | 1.000 |
| masked incoming group A | 20 | 30.6 | 30.4 | 39.3 | 47.2 | 1.021 |
| Refresh corrected source | 20 | 565.1 | 499.4 | 755.2 | 682.8 | 0.892 |
| Reset latest group | 20 | 151.7 | 153.7 | 204.7 | 214.5 | 1.009 |
| disable groups | 20 | 401.9 | 401.4 | 523.6 | 486.0 | 0.997 |
| enable groups | 20 | 135.4 | 139.7 | 172.2 | 177.7 | 1.019 |
| empty group value | 20 | 78.7 | 78.4 | 107.9 | 97.2 | 0.996 |
| unmatched group empty result | 20 | 85.5 | 79.5 | 124.4 | 105.1 | 0.965 |
| restore group A | 20 | 79.8 | 79.0 | 102.3 | 101.5 | 0.999 |
| equivalent parameter ordering | 20 | 126.2 | 18.0 | 175.0 | 29.8 | 0.142 |

## Exclusions

None.

Raw receipts: 254 observations (warm-ups included), with per-phase CPU, call counts in separate diagnostic passes, revisions, source/build/data hashes and memory availability. Full typed canonical correctness oracles are saved per action of each diagnostic condition/variant in compressed files. No production capacity, SLO or individual-commit causality claim follows from this comparison.

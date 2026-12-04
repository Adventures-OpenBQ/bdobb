# Paint containment: all primary action timings

Each browser has 20 fresh matched control/paint pairs. Times are milliseconds. Ratios and differences are medians within pairs; sample p95s are descriptive on an interactive Mac. The four small-case checks are correctness smokes, not tail-latency cohorts. Product CSS is unchanged.

## chromium-32-wide

| Action | Control median | Paint median | Paired paint−control | Paired paint/control | Paint slower | Control sample p95 | Paint sample p95 |
|---|---:|---:|---:|---:|---:|---:|---:|
| context-cold startup | 1257.7 | 1267.7 | -15.6 | 0.988 | 9/20 | 1424.1 | 1419.1 |
| unrelated dashboard rename | 23.4 | 24.2 | 0.7 | 1.028 | 13/20 | 25.9 | 25.0 |
| independent card title | 53.6 | 54.0 | 1.3 | 1.025 | 12/20 | 70.6 | 78.5 |
| root width drag | 428.6 | 428.7 | -0.0 | 1.000 | 10/20 | 430.9 | 453.4 |
| open Saved editor | 124.2 | 118.2 | -0.0 | 1.000 | 10/20 | 140.2 | 133.8 |
| page Saved definitions | 64.5 | 65.4 | 1.0 | 1.018 | 12/20 | 74.2 | 81.6 |
| close Saved editor | 62.4 | 59.5 | -1.1 | 0.981 | 5/20 | 73.8 | 72.9 |
| one card layout | 51.5 | 52.4 | 7.8 | 1.148 | 13/20 | 83.3 | 94.1 |
| cached table scroll | 155.0 | 149.3 | 12.1 | 1.084 | 13/20 | 174.8 | 190.8 |
| effective group B | 955.2 | 978.7 | 26.3 | 1.028 | 17/20 | 1085.6 | 1316.6 |
| masked incoming group A | 70.8 | 67.1 | -0.5 | 0.993 | 9/20 | 78.4 | 97.3 |
| Refresh corrected source | 1458.7 | 1492.0 | 9.6 | 1.007 | 11/20 | 1601.0 | 2009.7 |
| Reset latest group | 934.4 | 936.9 | 0.7 | 1.001 | 11/20 | 1109.7 | 1299.0 |
| disable groups | 1450.2 | 1470.5 | 4.4 | 1.003 | 12/20 | 1591.5 | 1941.4 |
| enable groups | 938.0 | 957.8 | 5.1 | 1.005 | 11/20 | 1008.6 | 1341.3 |
| empty group value | 358.3 | 365.7 | -1.3 | 0.997 | 8/20 | 400.8 | 533.7 |
| unmatched group empty result | 333.9 | 342.0 | 3.8 | 1.012 | 13/20 | 366.8 | 490.4 |
| restore group A | 905.7 | 952.8 | 21.4 | 1.023 | 12/20 | 1006.5 | 1270.2 |
| equivalent parameter ordering | 32.8 | 32.1 | -0.1 | 1.000 | 10/20 | 34.2 | 34.0 |

## webkit-32-wide

| Action | Control median | Paint median | Paired paint−control | Paired paint/control | Paint slower | Control sample p95 | Paint sample p95 |
|---|---:|---:|---:|---:|---:|---:|---:|
| context-cold startup | 1893.9 | 1929.2 | 40.4 | 1.022 | 12/20 | 2097.2 | 2077.9 |
| unrelated dashboard rename | 12.3 | 12.0 | -0.1 | 0.995 | 9/20 | 13.9 | 13.8 |
| independent card title | 26.9 | 26.6 | -0.3 | 0.989 | 8/20 | 28.4 | 28.3 |
| root width drag | 409.2 | 406.2 | -2.5 | 0.994 | 7/20 | 420.2 | 421.4 |
| open Saved editor | 187.2 | 189.9 | -5.4 | 0.970 | 8/20 | 209.3 | 206.8 |
| page Saved definitions | 75.6 | 78.1 | 1.1 | 1.016 | 13/20 | 90.6 | 95.2 |
| close Saved editor | 196.3 | 192.4 | -1.8 | 0.991 | 7/20 | 208.1 | 238.1 |
| one card layout | 51.9 | 51.3 | -4.2 | 0.955 | 6/20 | 113.5 | 108.6 |
| cached table scroll | 150.3 | 150.4 | 0.3 | 1.002 | 10/20 | 167.8 | 167.6 |
| effective group B | 1221.3 | 1188.7 | -18.1 | 0.986 | 5/20 | 1494.6 | 1408.6 |
| masked incoming group A | 65.2 | 62.4 | -1.7 | 0.973 | 4/20 | 85.2 | 70.5 |
| Refresh corrected source | 1848.9 | 1824.2 | -12.5 | 0.993 | 8/20 | 2337.3 | 1962.5 |
| Reset latest group | 1240.8 | 1214.8 | 1.2 | 1.001 | 10/20 | 1532.6 | 1443.4 |
| disable groups | 1789.9 | 1765.4 | -20.4 | 0.989 | 9/20 | 2215.3 | 2043.3 |
| enable groups | 1191.7 | 1164.8 | -15.8 | 0.987 | 9/20 | 1463.8 | 1294.6 |
| empty group value | 458.3 | 442.1 | -1.4 | 0.997 | 9/20 | 601.2 | 609.6 |
| unmatched group empty result | 427.3 | 430.8 | 10.2 | 1.025 | 14/20 | 596.7 | 602.3 |
| restore group A | 1222.5 | 1183.5 | -7.2 | 0.994 | 9/20 | 1400.5 | 1558.8 |
| equivalent parameter ordering | 29.1 | 30.2 | 0.8 | 1.029 | 13/20 | 31.6 | 34.7 |

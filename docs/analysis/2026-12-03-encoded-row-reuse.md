# Encoded row reuse in 8,000-row v10 tick snapshots

Release baseline `308045d8` includes PR 72. The experiment kept strict JSON encoding, schema validation, frame order, full-snapshot staging and the existing enqueue limits. It held the row strings until a chunk was sealed and joined them with the frame envelope, then reused the resulting text at enqueue.

| Process CPU, one snapshot | Release | Reuse |
| --- | ---: | ---: |
| Median of 24 uninstrumented observations per variant | 210.24 ms | 211.97 ms |
| Diagnostic snapshot admission | 110.57 ms | 111.08 ms |
| Diagnostic chunk construction | 12.90 ms | 13.65 ms |
| Diagnostic outgoing schema validation | 94.79 ms | 97.14 ms |
| Diagnostic encoding during enqueue | 4.50 ms | 0.03 ms |

The matched CPU change was +2.21 ms (+1.00%), with reuse faster in 10 of 24 pairs. The same-code control had a −0.93% median difference over six pairs. The measured difference is small enough that this run supports keeping the simpler release implementation. The phase medians come from six additional instrumented pairs. Inputs were synthetic prebuilt ticks through real Connection.produce, SharedChartSource and queueing, in fresh Python processes using the locked interpreter on a shared host. The timed block used alternating order after a discarded warm-up pair. Each run checked the exact output hash, row contents and order, chunk limits and byte cleanup. The separate operation diagnostic counted 16,000 vs 8,000 row entries across sizing and final frame encoding. In four separate memory pairs the whole-operation traced Python allocation peak was 5.82 MiB in both versions.

The release call profile found 8,003 cursor comparisons. Admission checks every tick identity against a common snapshot high-water cursor. The cursor comparison validates both operands each time. A focused next experiment could validate the invariant high-water cursor once per admitted batch and keep the per-item identity, epoch, sequence and view checks. Outgoing frame schema validation also merits separate profiling. Measurements are scoped to CPU through enqueue for this fixture.

When tracing only allocations from chunk construction through snapshot_end enqueue, the median peak was 1.07 MiB on release and 1.70 MiB with reuse (four pairs). The 36 focused chart-stream and snapshot tests passed on the prototype.

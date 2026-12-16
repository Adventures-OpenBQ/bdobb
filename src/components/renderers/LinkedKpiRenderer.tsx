// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useMemo, useState } from 'react';
import type { tableExecutionStore, ViewState } from '../../stores/tableExecutionStore';

type Props = {
  executor: ReturnType<typeof tableExecutionStore.readExecutor>;
  view: ViewState;
  sourceCurrent: boolean;
};

const scalarHint = 'Return one numeric cell, for example SELECT SUM(amount) AS total FROM lots.';
const emptySql = 'The SQL result is empty.';
const unavailable = 'SQL result unavailable.';

export function LinkedKpiRenderer({ executor, view, sourceCurrent }: Props) {
  const job = useMemo(() => {
    if (!sourceCurrent || !executor || view.stale || !view.ready || !view.sourceRevision ||
        (view.status !== 'ready' && view.status !== 'empty')) return;
    return { executor, revision: view.sourceRevision, columns: view.ready.columns };
  }, [executor, view, sourceCurrent]);
  const [result, setResult] = useState<{ job: NonNullable<typeof job>; value?: string; message?: string }>();
  const column = job?.columns.length === 1 ? job.columns[0] : undefined;
  const empty = view.status === 'empty';
  useEffect(() => {
    if (!job || !column || empty) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { revision } = job;
    void job.executor.chartData(revision, [column.id], signal).then(data => {
      if (signal.aborted) return;
      if (data.revision.widgetId !== revision.widgetId || data.revision.input !== revision.input ||
          data.revision.model !== revision.model || data.revision.output !== revision.output ||
          data.resultRevision !== revision.model || data.outputRevision !== revision.output ||
          data.columns.length !== 1 || data.columns[0].id !== column.id)
        throw Error(unavailable);
      const { rows } = data;
      const cell = rows.length === 1 ? rows[0].values[column.id] : undefined;
      if (!rows.length || cell === null) setResult({ job, message: emptySql });
      else if (typeof cell === 'bigint' || (typeof cell === 'number' && Number.isFinite(cell)))
        setResult({ job, value: String(cell) });
      else setResult({ job, message: scalarHint });
    }).catch(() => {
      if (!signal.aborted) setResult({ job, message: unavailable });
    });
    return () => controller.abort();
  }, [job, column, empty]);

  if (!job) return <p role="status">{unavailable}</p>;
  if (empty || !column) return <p role="status">{empty ? emptySql : scalarHint}</p>;
  if (result?.job !== job) return <p role="status">Reading SQL result…</p>;
  if (result.message) return <p role="status">{result.message}</p>;
  return <div className="metric">
    <span className="metric-label">SQL result</span>
    <span>{column.label || column.id}</span>
    <strong className="metric-value">{result.value}</strong>
  </div>;
}

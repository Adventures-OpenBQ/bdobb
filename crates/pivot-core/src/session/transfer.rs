#![allow(clippy::result_large_err)]
// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
use super::*;
impl Session {
    pub(super) fn next(
        &mut self,
        q: &CoreRequest,
        id: &str,
        sequence: u64,
    ) -> Result<Response, Diagnostic> {
        let v = self.stored(&q.revision)?;
        let t = self
            .transfers
            .get(id)
            .ok_or_else(|| problem("REVISION_MISMATCH", "Transfer revision mismatch"))?;
        if t.request_id != q.request_id || !same(&t.revision, &q.revision) {
            return Err(problem("REVISION_MISMATCH", "Transfer revision mismatch"));
        }
        if t.sequence != sequence {
            return Err(problem("INVALID_REQUEST", "Unknown transfer or sequence"));
        }
        let snapshot = if t.masks.is_some() {
            Some(self.input(&q.revision)?)
        } else {
            None
        };
        let count = if let Some(input) = snapshot {
            input.rows.len()
        } else if let Some((_, rows)) = &t.source {
            rows.len()
        } else if t.ignore_selection {
            v.eligible.len()
        } else {
            selection::presented(v, &v.selection).count()
        };
        let presented_rows = || -> Box<dyn Iterator<Item = &DatasetRow>> {
            if let Some(input) = snapshot {
                Box::new(input.rows.iter())
            } else if let Some((_, rows)) = &t.source {
                Box::new(rows.iter())
            } else if t.ignore_selection {
                Box::new(v.eligible.iter())
            } else {
                selection::presented(v, &v.selection)
            }
        };
        let columns = t.source.as_ref().map_or(
            snapshot.map_or(&v.columns, |input| &input.columns),
            |(columns, _)| columns,
        );
        let start = t.offset;
        let end = start.saturating_add(self.batch_rows as usize).min(count);
        let fields = columns.iter().map(|c| c.id.clone()).collect::<Vec<_>>();
        let (reservation, rows) =
            resources::bounded_rows(presented_rows().skip(start).take(end - start));
        if let Some(max) = self.limits.max_state_bytes {
            resources::check(
                Some(max),
                self.retained_bytes().saturating_add(reservation),
                "Export transient state budget exceeded",
            )?;
        }
        let batch_rows = if snapshot.is_some() {
            rows.into_iter().cloned().collect()
        } else {
            project(rows, &fields)
        };
        if let Some(max) = self.limits.export_bytes {
            if resources::wire_size(&batch_rows) > max {
                return Err(problem("RESOURCE_LIMIT", "Export batch budget exceeded"));
            }
        }
        let provenance = if sequence == 0 {
            let source = self.input(&q.revision)?;
            if t.source.is_some() || snapshot.is_some() {
                // Native PivotTable source exports retain the input's evidence unchanged.
                Some(source.provenance.clone())
            } else {
                // V9 presented exports project all evidence to the actual selected rows.
                let mut provenance = v.provenance.clone();
                provenance.project_price_omissions(&source.rows, presented_rows(), &v.columns);
                provenance.project_financial_evidence(presented_rows(), &v.columns);
                provenance.mark_chart_filtered(
                    !t.ignore_selection && !matches!(v.selection, SelectionSpec::None),
                );
                provenance.project_chart_sources(presented_rows, &v.columns);
                provenance.presentation = Some(PresentationProvenance {
                    scope: PresentedScope::Presented,
                    row_count: count as u64,
                    revision: q.revision.clone(),
                });
                Some(provenance)
            }
        } else {
            None
        };
        let final_batch = end >= count;
        let batch = SubsetBatch {
            masks: t.masks.as_ref().map(|m| m[start..end].to_vec()),
            input_count: snapshot.map(|_| count as u64),
            transfer_id: id.into(),
            sequence,
            rows: batch_rows,
            final_batch,
            columns: (sequence == 0).then(|| columns.clone()),
            provenance,
            freshness: (sequence == 0).then(|| v.freshness.clone()),
        };
        if let Some(max) = self.limits.max_batch_bytes {
            resources::check(
                Some(max),
                resources::wire_size(&batch).saturating_add(self.envelope_wire_bytes(q)),
                "Export batch including metadata budget exceeded",
            )?;
        }
        if final_batch {
            self.transfers.remove(id);
        } else {
            let t = self.transfers.get_mut(id).unwrap();
            t.sequence += 1;
            t.offset = end;
        }
        Ok(Response::Subset(batch))
    }
}
impl Session {
    /// Input rows in received order with each row's source-formula values and
    /// non-native category members, as the model derives them. Without a table
    /// model (none, or a statement) the input is returned as it is.
    pub(super) fn source_rows(
        &self,
        q: &CoreRequest,
        order: &dyn ValueOrder,
    ) -> Result<(Vec<DatasetColumn>, Vec<DatasetRow>), Diagnostic> {
        let input = self.input(&q.revision)?;
        let view = self.stored(&q.revision)?;
        let saved = &view.saved;
        // The view's input columns carry the inferred types (dates), which the raw input lacks.
        let Some(AnalyticalDefinition::Table(model)) = &saved.definition.analytical else {
            return Ok((view.input_columns.clone(), input.rows.clone()));
        };
        self.reserve(input, saved, resources::estimated(q))?;
        let (_, pool) = crate::authoring::context(input, saved, order)?;
        let mut columns = view.input_columns.clone();
        let derived = model
            .formulas
            .iter()
            .filter(|f| f.scope == FormulaScope::Source)
            .map(|f| (&f.id, &f.name))
            .chain(
                model
                    .categories
                    .iter()
                    .filter(|c| c.transform != Transform::Native || c.legacy_bucket.is_some())
                    .map(|c| (&c.id, &c.name)),
            );
        for (id, label) in derived {
            if columns.iter().all(|c| c.id != *id) {
                columns.push(
                    serde_json::from_value(serde_json::json!({"id":id,"label":label})).unwrap(),
                );
            }
        }
        let fields = columns.iter().map(|c| c.id.clone()).collect::<Vec<_>>();
        let mut rows = project(&pool.universe.evaluated.rows, &fields);
        // A failed formula or category leaves no value: the cell is blank, like the local export.
        for row in &mut rows {
            for id in &fields {
                row.values.entry(id.clone()).or_insert(WireValue::Null);
            }
        }
        Ok((columns, rows))
    }
}

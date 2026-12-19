// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
use super::{number, Column, Filter, Source};
use polars_core::prelude::{Column as Key, IntoColumn, UInt32Chunked};
use std::sync::{Arc, Mutex};

// One immutable source, one active range. Eviction never invalidates a reader.
pub(super) struct PivotIndex {
    filter: Option<Filter>,
    positions: Option<Vec<u32>>,
    len: usize,
    keys: Mutex<Vec<(usize, Key)>>,
}
impl Source {
    pub(super) fn index(&self, filter: Option<Filter>) -> Result<Arc<PivotIndex>, String> {
        let mut slot = self.index.lock().map_err(|_| "index unavailable")?;
        if let Some(hit) = slot.as_ref().filter(|p| p.filter == filter) {
            return Ok(Arc::clone(hit));
        }
        let positions = if let Some(f) = &filter {
            let lo = f
                .min
                .as_deref()
                .map(number)
                .transpose()?
                .unwrap_or(f64::NEG_INFINITY);
            let hi = f
                .max
                .as_deref()
                .map(number)
                .transpose()?
                .unwrap_or(f64::INFINITY);
            let mut rows = Vec::with_capacity(self.size);
            for (i, &v) in self.numbers(f.index)?.iter().enumerate() {
                if v >= lo && v <= hi {
                    rows.push(i as u32);
                }
            }
            Some(rows)
        } else {
            None
        };
        let len = positions.as_ref().map_or(self.size, Vec::len);
        let result = Arc::new(PivotIndex {
            filter,
            positions,
            len,
            keys: Mutex::default(),
        });
        *slot = Some(result.clone());
        Ok(result)
    }
}

impl PivotIndex {
    pub(super) fn len(&self) -> usize {
        self.len
    }
    pub(super) fn row(&self, i: usize) -> usize {
        self.positions.as_ref().map_or(i, |v| v[i] as usize)
    }
    pub(super) fn rows(&self) -> impl ExactSizeIterator<Item = usize> + '_ {
        (0..self.len).map(|i| self.row(i))
    }
    pub(super) fn key(&self, source: &Source, field: usize, name: &str) -> Result<Key, String> {
        let Some(Column::Text(values)) = source.cols.get(field) else {
            return Err("expected text key".into());
        };
        if !values.interned() {
            // Dictionary overflow can assign several spans to equal strings.
            return Ok(Key::new(
                name.into(),
                self.rows().map(|i| &values[i]).collect::<Vec<_>>(),
            ));
        }
        let mut keys = self.keys.lock().map_err(|_| "group key unavailable")?;
        if let Some((_, key)) = keys.iter().find(|(index, _)| *index == field) {
            return Ok(key.clone().with_name(name.into()));
        }
        let codes = self.rows().map(|i| values.code(i)).collect();
        let key = UInt32Chunked::from_vec(name.into(), codes).into_column();
        // A pivot admits at most two keys. Bound even a wide dashboard to 8 MB.
        if keys.len() == 2 {
            keys.remove(0);
        }
        keys.push((field, key.clone()));
        Ok(key)
    }
}

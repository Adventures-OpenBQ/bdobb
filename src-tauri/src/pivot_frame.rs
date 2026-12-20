// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
use super::{Column, Registry, Reply, Request, Source};
use std::sync::Arc;

const LIMIT: usize = 16 << 20;

impl Registry {
    pub fn pivot_frame(&self, owner: &str, request: Request) -> Result<Vec<u8>, String> {
        let Request::Aggregate {
            handle,
            filter,
            keys,
            measures,
        } = request
        else {
            return Err("expected aggregate".into());
        };
        let source = {
            let entries = self.0.lock().map_err(|_| "source unavailable")?;
            let (_, source) = entries
                .get(&handle)
                .filter(|(o, s)| o == owner && s.ready)
                .ok_or("unknown source")?;
            Arc::clone(source)
        };
        let mut frame = Frame::new(&source);
        let Reply::Pivot { totals, .. } =
            source.aggregate(filter, keys, measures, Some(&mut frame))?
        else {
            return Err("invalid pivot".into());
        };
        let totals = serde_json::to_vec(&totals).map_err(|_| "invalid totals")?;
        frame.finish(&source, &totals)
    }
}

// PVT1: little-endian lengths, small weighted totals, counts, then ID and
// field columns. Text is length-prefixed UTF-8; numbers are IEEE binary64.
pub(super) struct Frame {
    counts: Vec<u8>,
    columns: Vec<Vec<u8>>,
    bytes: usize,
}
impl Frame {
    fn new(s: &Source) -> Self {
        Self {
            counts: Vec::new(),
            columns: vec![Vec::new(); s.cols.len() + 1],
            bytes: 16 + 8 * (s.cols.len() + 1),
        }
    }
    pub(super) fn push(
        &mut self,
        s: &Source,
        i: usize,
        count: usize,
        measures: &[Option<f64>],
    ) -> Result<(), String> {
        fn text(dst: &mut Vec<u8>, value: &str) {
            dst.extend_from_slice(&(value.len() as u32).to_le_bytes());
            dst.extend_from_slice(value.as_bytes());
        }
        self.bytes += 8
            + s.ids[i].len()
            + s.cols
                .iter()
                .map(|c| match c {
                    Column::Number(_) => 8,
                    Column::Text(v) => 4 + v[i].len(),
                })
                .sum::<usize>();
        if self.bytes > LIMIT {
            return Err("aggregate transfer limit".into());
        }
        self.counts.extend_from_slice(&(count as u32).to_le_bytes());
        text(&mut self.columns[0], &s.ids[i]);
        for (j, c) in s.cols.iter().enumerate() {
            let dst = &mut self.columns[j + 1];
            match c {
                Column::Text(v) => text(dst, &v[i]),
                Column::Number(v) => {
                    dst.extend_from_slice(&measures[j].unwrap_or(v[i]).to_le_bytes())
                }
            }
        }
        Ok(())
    }
    fn finish(self, s: &Source, totals: &[u8]) -> Result<Vec<u8>, String> {
        if self.bytes + totals.len() > LIMIT {
            return Err("aggregate transfer limit".into());
        }
        let mut out = Vec::with_capacity(self.bytes + totals.len());
        out.extend_from_slice(b"PVT1");
        for n in [self.counts.len() / 4, s.cols.len(), totals.len()] {
            out.extend_from_slice(&(n as u32).to_le_bytes());
        }
        out.extend_from_slice(totals);
        out.extend(self.counts);
        for (j, c) in self.columns.into_iter().enumerate() {
            let numeric = j > 0 && matches!(s.cols[j - 1], Column::Number(_));
            out.extend_from_slice(&(numeric as u32).to_le_bytes());
            out.extend_from_slice(&(c.len() as u32).to_le_bytes());
            out.extend(c);
        }
        Ok(out)
    }
}

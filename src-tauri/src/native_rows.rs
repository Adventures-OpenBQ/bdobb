// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

//! Complete immutable source. Requests use column indices and round-trip decimal
//! strings so JSON parsers cannot round a filter boundary or an input twice.
#[path = "packed_text.rs"]
mod packed_text;
use packed_text::PackedText;
#[path = "pivot_frame.rs"]
mod pivot_frame;
#[path = "pivot_index.rs"]
mod pivot_index;
#[path = "remote_csv.rs"]
pub mod remote_csv;
#[path = "row_ingest.rs"]
mod row_ingest;
use polars_core::{frame::group_by::GroupsIndicator, prelude::*};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Request {
    Begin {
        numeric: Vec<bool>,
        size: usize,
    },
    Append {
        handle: String,
        offset: usize,
        ids: Vec<String>,
        columns: Vec<Vec<String>>,
    },
    SameSource {
        handle: String,
        previous: String,
    },
    Finish {
        handle: String,
    },
    Count {
        handle: String,
        filter: Option<Filter>,
    },
    Page {
        handle: String,
        filter: Option<Filter>,
        offset: usize,
        limit: usize,
    },
    Hierarchy {
        handle: String,
        filter: Option<Filter>,
        keys: Vec<usize>,
        split: Option<usize>,
        measures: Vec<Measure>,
    },
    SqlBytes {
        handle: String,
        filter: Option<Filter>,
    },
    Witness {
        handle: String,
        keys: Vec<usize>,
        paths: Vec<Vec<String>>,
    },
    Detail {
        handle: String,
        filter: Option<Filter>,
        path: Vec<(usize, String)>,
        offset: usize,
        limit: usize,
    },
    Children {
        handle: String,
        token: String,
        indices: Vec<usize>,
    },
    DropHierarchy {
        handle: String,
        token: String,
    },
    Aggregate {
        handle: String,
        filter: Option<Filter>,
        keys: Vec<usize>,
        measures: Vec<Measure>,
    },
    Release {
        handle: String,
    },
}
#[derive(Clone, Deserialize, PartialEq)]
pub struct Filter {
    index: usize,
    min: Option<String>,
    max: Option<String>,
}
#[derive(Clone, Deserialize)]
pub struct Measure {
    index: usize,
    mean: bool,
}
#[derive(Serialize)]
#[serde(untagged)]
pub enum Reply {
    Witness {
        present: Vec<bool>,
    },
    Detail {
        rows: Vec<(String, Vec<String>, usize)>,
        count: usize,
    },
    Pivot {
        cells: Vec<(String, Vec<String>, usize)>,
        totals: Vec<(String, Vec<String>, usize)>,
    },
    Hierarchy {
        token: String,
        labels: Vec<Vec<String>>,
    },
    Children {
        values: Vec<(usize, Vec<String>)>,
    },
    Handle(String),
    Count(usize),
    Rows(Vec<(String, Vec<String>, usize)>),
}
enum Column {
    Text(PackedText),
    Number(Vec<f64>),
}
type ChildCells = Vec<(usize, Vec<String>)>;
struct Source {
    // Scoped to this immutable source, including any validated aliases.
    hierarchies: Mutex<HashMap<String, ChildCells>>,
    index: Mutex<Option<Arc<pivot_index::PivotIndex>>>,
    size: usize,
    ids: PackedText,
    cols: Vec<Column>,
    bytes: usize,
    ready: bool,
    validator: Option<remote_csv::Validator>,
    reuse: Option<Arc<Source>>,
}
type Entry = (String, Arc<Source>);
#[derive(Default)]
pub struct Registry(Mutex<HashMap<String, Entry>>);
fn number(v: &str) -> Result<f64, String> {
    v.parse::<f64>()
        .ok()
        .filter(|x| x.is_finite())
        .ok_or_else(|| "invalid numeric input".into())
}
impl Registry {
    pub fn release(&self, owner: &str) {
        self.0.lock().unwrap().retain(|_, (o, _)| o != owner);
    }
    pub fn run(&self, owner: &str, request: Request) -> Result<Reply, String> {
        use Request::*;
        let mut entries = self.0.lock().map_err(|_| "source unavailable")?;
        let handle = match &request {
            Begin { numeric, size } => {
                if numeric.is_empty()
                    || numeric.len() > 64
                    || *size == 0
                    || *size > 1_000_000
                    || numeric.len() * size > 12_000_000
                    || entries.len() >= 8
                {
                    return Err("source limit".into());
                }
                let id = uuid::Uuid::new_v4().to_string();
                let cols = numeric
                    .iter()
                    .map(|n| {
                        if *n {
                            Column::Number(vec![])
                        } else {
                            Column::Text(PackedText::column())
                        }
                    })
                    .collect();
                entries.insert(
                    id.clone(),
                    (
                        owner.into(),
                        Arc::new(Source {
                            hierarchies: Default::default(),
                            index: Default::default(),
                            size: *size,
                            ids: PackedText::default(),
                            cols,
                            bytes: 0,
                            ready: false,
                            validator: None,
                            reuse: None,
                        }),
                    ),
                );
                return Ok(Reply::Handle(id));
            }
            // Only an authenticated revalidation shares the committed allocation.
            SameSource { handle, previous } => {
                let lookup = |key: &String| {
                    entries
                        .get(key)
                        .filter(|(o, s)| o == owner && s.ready)
                        .map(|(_, s)| s)
                        .ok_or("unknown source")
                };
                let current = lookup(handle)?;
                let prior = lookup(previous)?;
                return Ok(Reply::Count(usize::from(
                    handle != previous && Arc::ptr_eq(current, prior),
                )));
            }
            Append { handle, .. }
            | Finish { handle }
            | Count { handle, .. }
            | Page { handle, .. }
            | Hierarchy { handle, .. }
            | SqlBytes { handle, .. }
            | Witness { handle, .. }
            | Detail { handle, .. }
            | Children { handle, .. }
            | DropHierarchy { handle, .. }
            | Aggregate { handle, .. }
            | Release { handle } => handle,
        };
        let (_, source) = entries
            .get_mut(handle)
            .filter(|(o, _)| o == owner)
            .ok_or("unknown source")?;
        match request {
            Release { handle } => {
                let removed = entries.remove(&handle);
                drop(entries);
                drop(removed);
                Ok(Reply::Count(0))
            }
            Append {
                offset,
                ids,
                columns,
                ..
            } => {
                let s = Arc::get_mut(source).ok_or("source busy")?;
                let n = ids.len();
                if s.ready
                    || s.reuse.is_some()
                    || offset != s.ids.len()
                    || n == 0
                    || n > 4096
                    || offset + n > s.size
                    || columns.len() != s.cols.len()
                    || columns.iter().any(|c| c.len() != n)
                {
                    return Err("invalid batch".into());
                }
                let bytes = ids
                    .iter()
                    .chain(columns.iter().flatten())
                    .map(String::len)
                    .sum::<usize>();
                if bytes > 8 * 1024 * 1024 || s.bytes + bytes > 192 * 1024 * 1024 {
                    return Err("batch limit".into());
                }
                let batch = columns
                    .into_iter()
                    .zip(&s.cols)
                    .map(|(c, kind)| match kind {
                        Column::Text(_) => Ok(Column::Text(PackedText::batch(c))),
                        Column::Number(_) => c
                            .iter()
                            .map(|v| number(v))
                            .collect::<Result<Vec<_>, _>>()
                            .map(Column::Number),
                    })
                    .collect::<Result<Vec<_>, String>>()?;
                for (dest, values) in s.cols.iter_mut().zip(batch) {
                    match (dest, values) {
                        (Column::Text(d), Column::Text(v)) => {
                            for value in v.iter() {
                                d.push(value);
                            }
                        }
                        (Column::Number(d), Column::Number(v)) => d.extend(v),
                        _ => unreachable!(),
                    }
                }
                s.bytes += bytes;
                for id in ids {
                    s.ids.push(&id);
                }
                Ok(Reply::Count(s.ids.len()))
            }
            Finish { handle } => {
                let s = Arc::get_mut(source).ok_or("source busy")?;
                if let Some(previous) = s.reuse.take() {
                    *source = previous;
                    return Ok(Reply::Count(source.size));
                }
                if s.ready || s.size != s.ids.len() {
                    return Err("incomplete or duplicate source".into());
                }
                // ID checks can scan a million rows. Pin this reservation so
                // writers cannot change it while other dashboards use the map.
                let pending = Arc::clone(source);
                drop(entries);
                // Strict length-then-byte ordering proves uniqueness without a
                // second source-sized allocation. Unordered IDs use the full check.
                let mut previous = "";
                let ordered = pending.ids.iter().all(|id| {
                    let next = (previous.len(), previous) < (id.len(), id);
                    previous = id;
                    next
                });
                if !ordered {
                    let mut seen = HashSet::with_capacity(pending.size);
                    if pending
                        .ids
                        .iter()
                        .any(|id| id.is_empty() || !seen.insert(id))
                    {
                        return Err("incomplete or duplicate source".into());
                    }
                }
                let mut entries = self.0.lock().map_err(|_| "source unavailable")?;
                let (_, slot) = entries
                    .get_mut(&handle)
                    .filter(|(o, s)| o == owner && Arc::ptr_eq(s, &pending))
                    .ok_or("registration revoked")?;
                drop(pending);
                let s = Arc::get_mut(slot).ok_or("source busy")?;
                for column in &mut s.cols {
                    if let Column::Text(text) = column {
                        text.seal();
                    }
                }
                s.ready = true;
                Ok(Reply::Count(s.size))
            }
            read => {
                if !source.ready {
                    return Err("source not committed".into());
                }
                let s = source.clone();
                drop(entries);
                match read {
                    // Lower bound used by linkedSql/transfer.ts. Column names and Arrow
                    // overhead are still charged by the caller.
                    SqlBytes { filter, .. } => {
                        let index = s.index(filter)?;
                        let mut bytes = index.len() * 12;
                        for i in index.rows() {
                            bytes += s.ids[i].len();
                            for col in &s.cols {
                                bytes += match col {
                                    Column::Text(t) => 4 + t[i].len(),
                                    Column::Number(_) => 8,
                                };
                            }
                        }
                        Ok(Reply::Count(bytes))
                    }
                    Witness { keys, paths, .. }
                        if paths.len() <= 1200 && (1..=4).contains(&keys.len()) =>
                    {
                        // A prefix trie answers an entire selection batch in one
                        // pass over the unfiltered source, including ancestors.
                        let fields = keys
                            .iter()
                            .map(|&k| match s.cols.get(k) {
                                Some(Column::Text(t)) => Ok(t),
                                _ => Err("invalid witness column"),
                            })
                            .collect::<Result<Vec<_>, _>>()?;
                        let mut nodes = vec![HashMap::<String, usize>::new()];
                        let mut targets = Vec::new();
                        for path in paths {
                            if path.is_empty() || path.len() > fields.len() {
                                return Err("invalid witness path".into());
                            }
                            let mut id = 0;
                            for key in path {
                                let next = nodes.len();
                                id = *nodes[id].entry(key).or_insert(next);
                                if id == next {
                                    nodes.push(HashMap::new())
                                }
                            }
                            targets.push(id);
                        }
                        let mut found = vec![false; nodes.len()];
                        let mut remaining = nodes.len() - 1;
                        for i in 0..s.size {
                            if remaining == 0 {
                                break;
                            }
                            let mut id = 0;
                            for col in &fields {
                                let Some(&next) = nodes[id].get(&col[i]) else {
                                    break;
                                };
                                id = next;
                                if !found[id] {
                                    found[id] = true;
                                    remaining -= 1;
                                }
                            }
                        }
                        Ok(Reply::Witness {
                            present: targets.iter().map(|&i| found[i]).collect(),
                        })
                    }
                    Detail {
                        filter,
                        path,
                        offset,
                        limit,
                        ..
                    } if limit <= 2048 && (1..=4).contains(&path.len()) => {
                        let fields = path
                            .iter()
                            .map(|(k, key)| match s.cols.get(*k) {
                                Some(Column::Text(col)) => Ok((col, key.as_str())),
                                _ => Err("invalid detail path"),
                            })
                            .collect::<Result<Vec<_>, _>>()?;
                        let index = s.index(filter)?;
                        let mut rows = Vec::new();
                        let mut count = 0;
                        for i in index
                            .rows()
                            .filter(|&i| fields.iter().all(|(col, key)| &col[i] == *key))
                        {
                            if count >= offset && rows.len() < limit {
                                rows.push((s.ids[i].to_owned(), s.row(i), 1));
                            }
                            count += 1;
                        }
                        Ok(Reply::Detail { rows, count })
                    }
                    Hierarchy {
                        filter,
                        keys,
                        split,
                        measures,
                        ..
                    } => {
                        if !(2..=4).contains(&keys.len())
                            || keys
                                .iter()
                                .copied()
                                .chain(split)
                                .collect::<HashSet<_>>()
                                .len()
                                != keys.len() + usize::from(split.is_some())
                        {
                            return Err("invalid hierarchy".into());
                        }
                        let fields: Vec<_> = measures.iter().map(|m| m.index).collect();
                        let mut labels = Vec::new();
                        let mut values = Vec::new();
                        // Compute each prefix in source order, including split cells.
                        // A parent mean cannot be reconstructed by averaging its children.
                        for depth in 2..=keys.len() {
                            let level: Vec<_> =
                                keys[..depth].iter().copied().chain(split).collect();
                            let Reply::Pivot { cells, .. } =
                                s.aggregate(filter.clone(), level.clone(), measures.clone(), None)?
                            else {
                                unreachable!()
                            };
                            if cells.len() + labels.len() > 65536 {
                                return Err("hierarchy group limit".into());
                            }
                            for (_, mut row, n) in cells {
                                labels.push(
                                    level.iter().map(|&j| std::mem::take(&mut row[j])).collect(),
                                );
                                values.push((
                                    n,
                                    fields
                                        .iter()
                                        .map(|&j| std::mem::take(&mut row[j]))
                                        .collect(),
                                ));
                            }
                        }
                        let mut cache =
                            s.hierarchies.lock().map_err(|_| "hierarchy unavailable")?;
                        if cache.len() >= 8 {
                            return Err("hierarchy limit".into());
                        }
                        let token = uuid::Uuid::new_v4().to_string();
                        cache.insert(token.clone(), values);
                        Ok(Reply::Hierarchy { token, labels })
                    }
                    Children { token, indices, .. } if indices.len() <= 2048 => {
                        let cache = s.hierarchies.lock().map_err(|_| "hierarchy unavailable")?;
                        let rows = cache.get(&token).ok_or("unknown hierarchy")?;
                        let values = indices
                            .into_iter()
                            .map(|i| rows.get(i).cloned().ok_or("invalid child"))
                            .collect::<Result<_, _>>()?;
                        Ok(Reply::Children { values })
                    }
                    DropHierarchy { token, .. } => {
                        let old = s
                            .hierarchies
                            .lock()
                            .map_err(|_| "hierarchy unavailable")?
                            .remove(&token);
                        Ok(Reply::Count(usize::from(old.is_some())))
                    }
                    Count { filter: None, .. } => Ok(Reply::Count(s.size)),
                    Count { filter, .. } => Ok(Reply::Count(s.index(filter)?.len())),
                    Page {
                        filter: None,
                        offset,
                        limit,
                        ..
                    } if limit <= 4096 => Ok(Reply::Rows(
                        (offset..offset.saturating_add(limit).min(s.size))
                            .map(|i| (s.ids[i].to_owned(), s.row(i), 1))
                            .collect(),
                    )),
                    Page {
                        filter,
                        offset,
                        limit,
                        ..
                    } if limit <= 4096 => Ok(Reply::Rows(
                        s.index(filter)?
                            .rows()
                            .skip(offset)
                            .take(limit)
                            .map(|i| (s.ids[i].to_owned(), s.row(i), 1))
                            .collect(),
                    )),
                    Aggregate {
                        filter,
                        keys,
                        measures,
                        ..
                    } => s.aggregate(filter, keys, measures, None),
                    _ => Err("unknown operation or page limit".into()),
                }
            }
        }
    }
}
impl Source {
    fn numbers(&self, index: usize) -> Result<&[f64], String> {
        match self.cols.get(index) {
            Some(Column::Number(v)) => Ok(v),
            _ => Err("expected numeric field".into()),
        }
    }
    fn row(&self, i: usize) -> Vec<String> {
        self.cols
            .iter()
            .map(|c| match c {
                Column::Text(v) => v[i].to_owned(),
                Column::Number(v) => v[i].to_string(),
            })
            .collect()
    }
    fn aggregate(
        &self,
        filter: Option<Filter>,
        keys: Vec<usize>,
        measures: Vec<Measure>,
        mut binary: Option<&mut pivot_frame::Frame>,
    ) -> Result<Reply, String> {
        if !(1..=5).contains(&keys.len()) || measures.is_empty() || measures.len() > self.cols.len()
        {
            return Err("unsupported pivot".into());
        }
        let pos = self.index(filter)?;
        if pos.len() == 0 {
            return Ok(Reply::Pivot {
                cells: vec![],
                totals: vec![],
            });
        }
        let mut cols = vec![];
        let names = ["group", "split", "third", "fourth", "fifth"];
        for (k, &index) in keys.iter().enumerate() {
            cols.push(pos.key(self, index, names[k])?);
        }
        let frame = DataFrame::new(pos.len(), cols).map_err(|_| "invalid group input")?;
        let grouped = frame
            .group_by_stable(names[..keys.len()].iter().copied())
            .map_err(|_| "grouping failed")?;
        let mut output = vec![];
        let mut bytes = 0;
        let mut computed = vec![None; self.cols.len()];
        for (index, group) in grouped.get_groups().iter().enumerate() {
            if index >= 65536 {
                return Err("group limit".into());
            }
            let n = group.len();
            let first = match &group {
                GroupsIndicator::Idx((first, _)) => *first,
                GroupsIndicator::Slice([first, _]) => *first,
            };
            let i = pos.row(first as usize);

            for m in &measures {
                let values = self.numbers(m.index)?;
                let mut sum = 0.;
                match &group {
                    GroupsIndicator::Idx((_, indices)) => {
                        for &j in indices.iter() {
                            sum += values[pos.row(j as usize)]
                        }
                    }
                    GroupsIndicator::Slice([start, len]) => {
                        for j in *start..*start + *len {
                            sum += values[pos.row(j as usize)]
                        }
                    }
                }
                if !sum.is_finite() {
                    return Err("aggregate overflow".into());
                }
                computed[m.index] = Some(if m.mean { sum / n as f64 } else { sum });
            }
            if let Some(dst) = binary.as_mut() {
                dst.push(self, i, n, &computed)?;
                continue;
            }
            let mut row = self.row(i);
            for m in &measures {
                row[m.index] = computed[m.index].ok_or("missing aggregate")?.to_string();
            }
            bytes += row.iter().map(String::len).sum::<usize>() + self.ids[i].len();
            if bytes > 16 * 1024 * 1024 {
                return Err("aggregate transfer limit".into());
            }
            output.push((self.ids[i].to_owned(), row, n));
        }
        // Mean totals must include every source observation, not just one per
        // rendered group. Reduce in input order to preserve JS rounding.
        let mut totals: Vec<(String, Vec<String>, usize)> = vec![];
        let mut slots = HashMap::new();
        let mut sums: Vec<Vec<f64>> = vec![];
        for i in pos.rows() {
            let key = match keys.get(1).map(|&k| &self.cols[k]) {
                Some(Column::Text(v)) => &v[i],
                _ => "",
            };
            let slot = *slots.entry(key).or_insert_with(|| {
                sums.push(vec![0.; measures.len()]);
                totals.push((self.ids[i].to_owned(), self.row(i), 0));
                totals.len() - 1
            });
            totals[slot].2 += 1;
            for (j, m) in measures.iter().enumerate() {
                sums[slot][j] += self.numbers(m.index)?[i];
            }
        }
        for ((_, row, n), values) in totals.iter_mut().zip(sums) {
            for (m, sum) in measures.iter().zip(values) {
                if !sum.is_finite() {
                    return Err("total overflow".into());
                }
                row[m.index] = if m.mean { sum / *n as f64 } else { sum }.to_string();
            }
        }
        Ok(Reply::Pivot {
            cells: output,
            totals,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{Filter, Measure, Registry, Reply, Request::*};
    fn create(reg: &Registry) -> String {
        let Reply::Handle(handle) = reg
            .run(
                "a",
                Begin {
                    numeric: vec![false, false, true, true],
                    size: 4,
                },
            )
            .unwrap()
        else {
            panic!()
        };
        let rows = [
            ["A", "east", "100", "1"],
            ["A", "east", "110.25", "3"],
            ["B", "east", "120", "8"],
            ["B", "west", "140", "-3"],
        ];
        for offset in [0, 2] {
            let columns = (0..4)
                .map(|k| {
                    rows[offset..offset + 2]
                        .iter()
                        .map(|row| row[k].into())
                        .collect()
                })
                .collect();
            let ids = (offset..offset + 2).map(|i| format!("r{i}")).collect();
            reg.run(
                "a",
                Append {
                    handle: handle.clone(),
                    offset,
                    ids,
                    columns,
                },
            )
            .unwrap();
        }
        reg.run(
            "a",
            Finish {
                handle: handle.clone(),
            },
        )
        .unwrap();
        handle
    }
    #[test]
    fn witness_proves_prefixes_and_sql_bound_is_filtered() {
        let db = Registry::default();
        let handle = create(&db);
        let witness = || Witness {
            handle: handle.clone(),
            keys: vec![0, 1],
            paths: vec![
                vec!["B".into()],
                vec!["A".into(), "west".into()],
                vec!["B".into(), "west".into()],
            ],
        };
        assert!(db.run("b", witness()).is_err());
        let Reply::Witness { present } = db.run("a", witness()).unwrap() else {
            panic!()
        };
        assert_eq!(present, vec![true, false, true]);
        let Reply::Count(bytes) = db
            .run(
                "a",
                SqlBytes {
                    handle,
                    filter: Some(Filter {
                        index: 2,
                        min: Some("130".into()),
                        max: None,
                    }),
                },
            )
            .unwrap()
        else {
            panic!()
        };
        assert_eq!(bytes, 12 + 2 + 4 + 1 + 4 + 4 + 8 + 8);
    }
    #[test]
    fn detail_pages_follow_parent_filter_and_order() {
        let db = Registry::default();
        let handle = create(&db);
        let read = |offset| Detail {
            handle: handle.clone(),
            filter: Some(Filter {
                index: 2,
                min: Some("101".into()),
                max: None,
            }),
            path: vec![(1, "east".into()), (0, "A".into())],
            offset,
            limit: 10,
        };
        let Reply::Detail { rows, count } = db.run("a", read(0)).unwrap() else {
            panic!()
        };
        assert_eq!(count, 1);
        assert_eq!(rows[0].0, "r1");
        assert!(db.run("b", read(0)).is_err());
        let Reply::Detail { rows, count } = db.run("a", read(1)).unwrap() else {
            panic!()
        };
        assert_eq!(count, 1);
        assert!(rows.is_empty());
    }
    #[test]
    fn hierarchy_pages_are_ordered_bounded_and_scoped() {
        let db = Registry::default();
        let handle = create(&db);
        let Reply::Hierarchy { token, labels } = db
            .run(
                "a",
                Hierarchy {
                    handle: handle.clone(),
                    filter: None,
                    keys: vec![1, 0],
                    split: None,
                    measures: vec![
                        Measure {
                            index: 2,
                            mean: false,
                        },
                        Measure {
                            index: 3,
                            mean: true,
                        },
                    ],
                },
            )
            .unwrap()
        else {
            panic!()
        };
        assert_eq!(labels.len(), 3);
        assert_eq!(labels[0], vec!["east".to_string(), "A".to_string()]);
        let page = |indices| Children {
            handle: handle.clone(),
            token: token.clone(),
            indices,
        };
        assert!(db.run("b", page(vec![0])).is_err());
        assert!(db.run("a", page(vec![3])).is_err());
        assert!(db.run("a", page(vec![0; 2049])).is_err());
        let Reply::Children { values } = db.run("a", page(vec![2, 0])).unwrap() else {
            panic!()
        };
        assert_eq!(
            values,
            vec![
                (1, vec!["140".to_string(), "-3".to_string()]),
                (2, vec!["210.25".to_string(), "2".to_string()])
            ]
        );
        db.run(
            "a",
            DropHierarchy {
                handle: handle.clone(),
                token: token.clone(),
            },
        )
        .unwrap();
        assert!(db.run("a", page(vec![0])).is_err());
    }
    #[test]
    fn pivot_frame_respects_ownership_counts_and_release() {
        let registry = Registry::default();
        let handle = create(&registry);
        let query = || Aggregate {
            handle: handle.clone(),
            filter: None,
            keys: vec![0],
            measures: vec![
                Measure {
                    index: 2,
                    mean: false,
                },
                Measure {
                    index: 3,
                    mean: true,
                },
            ],
        };
        assert!(registry.pivot_frame("b", query()).is_err());
        let frame = registry.pivot_frame("a", query()).unwrap();
        let word = |i| u32::from_le_bytes(frame[i..i + 4].try_into().unwrap()) as usize;
        assert_eq!(&frame[..4], b"PVT1");
        assert_eq!((word(4), word(8)), (2, 4));
        let counts = 16 + word(12);
        let totals: Vec<(String, Vec<String>, usize)> =
            serde_json::from_slice(&frame[16..counts]).unwrap();
        assert_eq!(&totals[0].1[2..], ["470.25", "2.25"]);
        assert_eq!((word(counts), word(counts + 4)), (2, 2));
        let mut pos = counts + 8;
        for _ in 0..3 {
            assert_eq!(word(pos), 0);
            pos += 8 + word(pos + 4);
        }
        for expected in [[210.25, 260.], [2., 2.5]] {
            assert_eq!((word(pos), word(pos + 4)), (1, 16));
            pos += 8;
            for value in expected {
                assert_eq!(
                    f64::from_le_bytes(frame[pos..pos + 8].try_into().unwrap()),
                    value
                );
                pos += 8;
            }
        }
        assert_eq!(frame.len(), pos);
        registry.release("a");
        assert!(registry.pivot_frame("a", query()).is_err());
    }

    #[test]
    fn reuse_requires_distinct_live_handles_for_one_shared_source_and_owner() {
        let reg = Registry::default();
        let previous = create(&reg);
        let fresh = create(&reg);
        let same = |handle: &str| SameSource {
            handle: handle.into(),
            previous: previous.clone(),
        };
        assert!(matches!(reg.run("a", same(&fresh)), Ok(Reply::Count(0))));
        assert!(matches!(reg.run("a", same(&previous)), Ok(Reply::Count(0))));
        let shared = reg.0.lock().unwrap()[&previous].clone();
        reg.0.lock().unwrap().insert("alias".into(), shared);
        assert!(matches!(reg.run("a", same("alias")), Ok(Reply::Count(1))));
        assert!(reg.run("b", same("alias")).is_err());
        reg.run(
            "a",
            Release {
                handle: previous.clone(),
            },
        )
        .unwrap();
        assert!(reg.run("a", same("alias")).is_err());
    }

    #[test]
    fn shared_indices_follow_range_and_survive_eviction_for_active_readers() {
        let reg = Registry::default();
        let handle = create(&reg);
        let source = reg.0.lock().unwrap()[&handle].1.clone();
        let range = || {
            Some(Filter {
                index: 2,
                min: Some("110.25".into()),
                max: Some("120".into()),
            })
        };
        let all = source.index(None).unwrap();
        assert_eq!(all.rows().collect::<Vec<_>>(), [0, 1, 2, 3]);
        let filtered = source.index(range()).unwrap();
        assert_eq!(filtered.rows().collect::<Vec<_>>(), [1, 2]);
        assert!(std::sync::Arc::ptr_eq(
            &filtered,
            &source.index(range()).unwrap()
        ));
        let first = filtered.key(&source, 0, "group").unwrap();
        let second = filtered.key(&source, 0, "split").unwrap();
        assert_eq!(first.name().as_str(), "group");
        assert_eq!(second.name().as_str(), "split");
        assert_eq!(
            first.u32().unwrap().cont_slice().unwrap().as_ptr(),
            second.u32().unwrap().cont_slice().unwrap().as_ptr()
        );
        assert!(!std::sync::Arc::ptr_eq(&all, &source.index(None).unwrap()));
        assert_eq!(filtered.row(1), 2);
        assert!(source
            .index(Some(Filter {
                index: 2,
                min: Some("NaN".into()),
                max: None
            }))
            .is_err());
    }

    #[test]
    fn group_keys_fall_back_to_text_after_dictionary_overflow() {
        let db = Registry::default();
        let Reply::Handle(handle) = db
            .run(
                "a",
                Begin {
                    size: 32770,
                    numeric: vec![false, true],
                },
            )
            .unwrap()
        else {
            panic!()
        };
        let mut csv = String::from("id,key,value\n");
        for i in 0..32770 {
            csv.push_str(&format!("r{i},{},1\n", i.min(32768)));
        }
        db.read_csv(
            "a",
            &handle,
            &["key".into(), "value".into()],
            csv.as_bytes(),
        )
        .unwrap();
        db.run(
            "a",
            Finish {
                handle: handle.clone(),
            },
        )
        .unwrap();
        let Reply::Pivot { cells, .. } = db
            .run(
                "a",
                Aggregate {
                    handle,
                    filter: None,
                    keys: vec![0],
                    measures: vec![Measure {
                        index: 1,
                        mean: false,
                    }],
                },
            )
            .unwrap()
        else {
            panic!()
        };
        assert_eq!(cells.len(), 32769);
        assert_eq!(cells.last().unwrap().2, 2);
        assert_eq!(cells.last().unwrap().1[1], "2");
    }

    #[test]
    fn split_cells_and_weighted_totals() {
        let reg = Registry::default();
        let handle = create(&reg);
        let Reply::Pivot { cells, totals } = reg
            .run(
                "a",
                Aggregate {
                    handle,
                    filter: None,
                    keys: vec![0, 1],
                    measures: vec![
                        Measure {
                            index: 2,
                            mean: false,
                        },
                        Measure {
                            index: 3,
                            mean: true,
                        },
                    ],
                },
            )
            .unwrap()
        else {
            panic!()
        };
        assert_eq!(cells.len(), 3);
        assert_eq!(cells[0].1[2..], ["210.25", "2"]);
        assert_eq!(cells[0].2, 2);
        assert_eq!(totals[0].1[2..], ["330.25", "4"]);
        assert_eq!(totals[1].1[2..], ["140", "-3"]);
    }
    #[test]
    fn exact_filter_and_scoped_release() {
        let reg = Registry::default();
        let h = create(&reg);
        let page = || Page {
            handle: h.clone(),
            filter: Some(Filter {
                index: 2,
                min: Some("100.00000000000001".into()),
                max: None,
            }),
            offset: 0,
            limit: 1,
        };
        assert!(reg.run("b", page()).is_err());
        let Reply::Rows(rows) = reg.run("a", page()).unwrap() else {
            panic!()
        };
        assert_eq!(rows[0].0, "r1");
        reg.release("a");
        assert!(reg.run("a", page()).is_err());
    }
    #[test]
    fn invalid_identifiers_never_publish_or_block_other_owners() {
        let reg = Registry::default();
        let good = create(&reg);
        for last in ["first", ""] {
            let Reply::Handle(handle) = reg
                .run(
                    "b",
                    Begin {
                        numeric: vec![true],
                        size: 2,
                    },
                )
                .unwrap()
            else {
                panic!()
            };
            reg.run(
                "b",
                Append {
                    handle: handle.clone(),
                    offset: 0,
                    ids: vec!["first".into(), last.into()],
                    columns: vec![vec!["1".into(), "2".into()]],
                },
            )
            .unwrap();
            assert!(reg
                .run(
                    "b",
                    Finish {
                        handle: handle.clone()
                    }
                )
                .is_err());
            assert!(reg
                .run(
                    "b",
                    Count {
                        handle: handle.clone(),
                        filter: None
                    }
                )
                .is_err());
            reg.run("b", Release { handle }).unwrap();
            assert!(matches!(
                reg.run(
                    "a",
                    Count {
                        handle: good.clone(),
                        filter: None
                    }
                ),
                Ok(Reply::Count(4))
            ));
        }
    }

    #[test]
    fn no_incomplete_reads_or_mutation_after_commit() {
        let reg = Registry::default();
        let Reply::Handle(h) = reg
            .run(
                "a",
                Begin {
                    numeric: vec![true],
                    size: 1,
                },
            )
            .unwrap()
        else {
            panic!()
        };
        let append = |v: &str| Append {
            handle: h.clone(),
            offset: 0,
            ids: vec!["r".into()],
            columns: vec![vec![v.into()]],
        };
        assert!(reg.run("a", append("NaN")).is_err());
        assert!(reg.run("a", Finish { handle: h.clone() }).is_err());
        reg.run("a", append("1")).unwrap();
        assert!(reg
            .run(
                "a",
                Count {
                    handle: h.clone(),
                    filter: None
                }
            )
            .is_err());
        reg.run("a", Finish { handle: h.clone() }).unwrap();
        assert!(reg.run("a", append("2")).is_err());
        reg.run("a", Release { handle: h.clone() }).unwrap();
        assert!(reg
            .run(
                "a",
                Count {
                    handle: h,
                    filter: None
                }
            )
            .is_err());
    }
}

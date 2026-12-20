// Copyright 2026 SecretoftheUniverse.com LLC.
// SPDX-License-Identifier: AGPL-3.0-only

use super::{number, Column, Registry, Source};
use std::{io::Read, sync::Arc};

const MAX_BYTES: usize = 192 << 20;
fn take<'a>(input: &mut &'a [u8], n: usize) -> Result<&'a [u8], String> {
    let (head, rest) = input.split_at_checked(n).ok_or("short column")?;
    *input = rest;
    Ok(head)
}
fn u32le(input: &mut &[u8]) -> Result<usize, String> {
    Ok(u32::from_le_bytes(take(input, 4)?.try_into().unwrap()) as usize)
}
fn strings(input: &mut &[u8], n: usize) -> Result<Vec<String>, String> {
    (0..n)
        .map(|_| {
            let len = u32le(input)?;
            String::from_utf8(take(input, len)?.to_vec()).map_err(|_| "invalid text".into())
        })
        .collect()
}
impl Registry {
    // BDC1, ASCII handle, offset and count (u32 LE), length-prefixed UTF-8 IDs,
    // then columns in registration order. Numeric cells are IEEE-754 f64 LE.
    pub fn append_binary(&self, owner: &str, mut data: &[u8]) -> Result<usize, String> {
        let len = data.len();
        if len > 8 << 20 || take(&mut data, 4)? != b"BDC1" {
            return Err("invalid frame".into());
        }
        let id = std::str::from_utf8(take(&mut data, 36)?).map_err(|_| "invalid handle")?;
        let offset = u32le(&mut data)?;
        let n = u32le(&mut data)?;
        let mut registry = self.0.lock().map_err(|_| "source unavailable")?;
        let (_, entry) = registry
            .get_mut(id)
            .filter(|(o, _)| o == owner)
            .ok_or("unknown source")?;
        let s = Arc::get_mut(entry).ok_or("source busy")?;
        if s.ready
            || s.reuse.is_some()
            || offset != s.ids.len()
            || n == 0
            || n > 16384
            || n > s.size - offset
            || len + s.bytes > MAX_BYTES
        {
            return Err("invalid batch".into());
        }
        let ids = strings(&mut data, n)?;
        let mut cols = Vec::new();
        for col in &s.cols {
            cols.push(match col {
                Column::Text(_) => Column::Text(super::PackedText::batch(strings(&mut data, n)?)),
                Column::Number(_) => {
                    let values: Vec<_> = take(&mut data, n * 8)?
                        .chunks_exact(8)
                        .map(|b| f64::from_le_bytes(b.try_into().unwrap()))
                        .collect();
                    if !values.iter().all(|v| v.is_finite()) {
                        return Err("invalid number".into());
                    }
                    Column::Number(values)
                }
            });
        }
        if !data.is_empty() {
            return Err("trailing bytes".into());
        }
        for (dst, src) in s.cols.iter_mut().zip(cols) {
            match (dst, src) {
                (Column::Text(d), Column::Text(v)) => {
                    for value in v.iter() {
                        d.push(value);
                    }
                }
                (Column::Number(d), Column::Number(v)) => d.extend(v),
                _ => unreachable!(),
            }
        }
        s.bytes += len;
        for id in ids {
            s.ids.push(&id);
        }
        Ok(s.ids.len())
    }

    /// Caller supplies an already authorized stream. Never open a client-provided path or URL.
    /// The first field is the stable row ID. Finish checks uniqueness before any reads.
    pub fn read_csv(
        &self,
        owner: &str,
        id: &str,
        names: &[String],
        reader: impl Read,
    ) -> Result<usize, String> {
        self.read_checked_csv(owner, id, names, reader, None, None)
    }
    pub(super) fn read_checked_csv(
        &self,
        owner: &str,
        id: &str,
        names: &[String],
        reader: impl Read,
        expected: Option<usize>,
        validator: Option<super::remote_csv::Validator>,
    ) -> Result<usize, String> {
        let reserved = {
            let registry = self.0.lock().map_err(|_| "source unavailable")?;
            let (_, s) = registry
                .get(id)
                .filter(|(o, _)| o == owner)
                .ok_or("unknown source")?;
            if s.ready
                || s.reuse.is_some()
                || !s.ids.is_empty()
                || names.len() != s.cols.len()
                || Arc::strong_count(s) != 1
            {
                return Err("invalid reservation".into());
            }
            Arc::clone(s)
        };
        let mut input = csv::ReaderBuilder::new()
            .buffer_capacity(65536)
            .from_reader(reader.take(MAX_BYTES as u64 + 1));
        if !input
            .headers()
            .map_err(|_| "invalid header")?
            .iter()
            .eq(std::iter::once("id").chain(names.iter().map(String::as_str)))
        {
            return Err("CSV schema mismatch".into());
        }
        let mut rows = Source {
            hierarchies: Default::default(),
            index: Default::default(),
            size: reserved.size,
            ready: false,
            validator,
            reuse: None,
            bytes: 0,
            ids: super::PackedText::default().reserve_rows(reserved.size),
            cols: reserved
                .cols
                .iter()
                .map(|c| match c {
                    Column::Text(_) => {
                        Column::Text(super::PackedText::column().reserve_rows(reserved.size))
                    }
                    Column::Number(_) => Column::Number(Vec::with_capacity(reserved.size)),
                })
                .collect(),
        };
        let mut record = csv::StringRecord::new();
        while input.read_record(&mut record).map_err(|_| "invalid CSV")? {
            if rows.ids.len() >= rows.size || record.as_slice().len() > 8 << 20 {
                return Err("CSV size limit".into());
            }
            if rows.ids.len() % 4096 == 0 && Arc::strong_count(&reserved) == 1 {
                return Err("registration revoked".into());
            }
            rows.ids.push(&record[0]);
            for (col, v) in rows.cols.iter_mut().zip(record.iter().skip(1)) {
                match col {
                    Column::Text(d) => d.push(v),
                    Column::Number(d) => d.push(number(v)?),
                }
            }
        }
        rows.bytes = input.position().byte() as usize;
        if expected.is_some_and(|n| n != rows.bytes)
            || rows.ids.len() != rows.size
            || rows.bytes > MAX_BYTES
            || input.into_inner().limit() == 0
        {
            return Err("CSV size mismatch".into());
        }
        let mut registry = self.0.lock().map_err(|_| "source unavailable")?;
        let (_, slot) = registry
            .get_mut(id)
            .filter(|(o, s)| o == owner && Arc::ptr_eq(s, &reserved))
            .ok_or("registration revoked")?;
        *slot = Arc::new(rows);
        Ok(reserved.size)
    }
}
#[cfg(test)]
mod tests {
    use super::super::{Reply, Request};
    use super::*;
    fn setup() -> (Registry, String) {
        let reg = Registry::default();
        let Reply::Handle(id) = reg
            .run(
                "owner",
                Request::Begin {
                    numeric: vec![false, true],
                    size: 1,
                },
            )
            .unwrap()
        else {
            panic!()
        };
        (reg, id)
    }
    fn check(reg: &Registry, id: &str) {
        reg.run("owner", Request::Finish { handle: id.into() })
            .unwrap();
        let Reply::Rows(rows) = reg
            .run(
                "owner",
                Request::Page {
                    handle: id.into(),
                    filter: None,
                    offset: 0,
                    limit: 1,
                },
            )
            .unwrap()
        else {
            panic!()
        };
        assert_eq!(rows[0].0, "α");
        assert_eq!(rows[0].1, ["a,b", "-0"]);
    }
    #[test]
    fn csv_atomic() {
        let (r, id) = setup();
        let names = vec!["name".to_string(), "num".to_string()];
        let good = "id,name,num\r\nα,\"a,b\",-0\r\n".as_bytes();
        assert!(r.read_csv("other", &id, &names, good).is_err());
        for bad in [
            "id,num,name\na,a,b",
            "id,name,num\n",
            "id,name,num\na,b,1\nb,c,2",
            "id,name,num\na,b,NaN",
            "id,name,num\na,b",
        ] {
            assert!(r.read_csv("owner", &id, &names, bad.as_bytes()).is_err());
        }
        assert_eq!(r.read_csv("owner", &id, &names, good).unwrap(), 1);
        check(&r, &id);
        assert!(r.read_csv("owner", &id, &names, good).is_err());
    }
    #[test]
    fn bounded_binary() {
        let (r, id) = setup();
        let mut bytes = format!("BDC1{id}").into_bytes();
        for n in [0u32, 1, 2] {
            bytes.extend(n.to_le_bytes());
        }
        bytes.extend("α".as_bytes());
        bytes.extend(3u32.to_le_bytes());
        bytes.extend(b"a,b");
        bytes.extend((-0.0f64).to_le_bytes());
        for i in 0..bytes.len() {
            assert!(r.append_binary("owner", &bytes[..i]).is_err());
        }
        assert!(r.append_binary("other", &bytes).is_err());
        let mut extra = bytes.clone();
        extra.push(0);
        assert!(r.append_binary("owner", &extra).is_err());
        let mut invalid = bytes.clone();
        let n = invalid.len();
        invalid[n - 8..].copy_from_slice(&f64::INFINITY.to_le_bytes());
        assert!(r.append_binary("owner", &invalid).is_err());
        assert_eq!(r.append_binary("owner", &bytes).unwrap(), 1);
        assert!(r.append_binary("owner", &bytes).is_err());
        check(&r, &id);
    }
}

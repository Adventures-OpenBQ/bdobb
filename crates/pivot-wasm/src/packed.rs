// SPDX-License-Identifier: AGPL-3.0-only
//! Dense scalar rows only. Schema and acquisition metadata stay on the existing wire.
use pivot_core::contract::*;
use std::io::{Cursor, Read};

type Input<'a> = Cursor<&'a [u8]>;
fn take<const N: usize>(input: &mut Input<'_>) -> Result<[u8; N], &'static str> {
    let mut buf = [0; N];
    input
        .read_exact(&mut buf)
        .map_err(|_| "Truncated row data")?;
    Ok(buf)
}
fn text(input: &mut Input<'_>) -> Result<String, &'static str> {
    let len = u32::from_le_bytes(take(input)?) as usize;
    let pos = input.position() as usize;
    let end = pos.checked_add(len).ok_or("Invalid length")?;
    let data = input.get_ref().get(pos..end).ok_or("Truncated text")?;
    let text = std::str::from_utf8(data)
        .map_err(|_| "Invalid UTF-8")?
        .to_owned();
    input.set_position(end as u64);
    Ok(text)
}
fn scalar(input: &mut Input<'_>) -> Result<WireValue, &'static str> {
    Ok(match take::<1>(input)?[0] {
        0 => WireValue::Missing,
        1 => WireValue::Null,
        2 => WireValue::Bool(false),
        3 => WireValue::Bool(true),
        4 => WireValue::String(text(input)?),
        5 => {
            let v = f64::from_le_bytes(take(input)?);
            let n = if v.is_nan() {
                WireNumber::Special(SpecialNumber::Nan)
            } else if v == f64::INFINITY {
                WireNumber::Special(SpecialNumber::PositiveInfinity)
            } else if v == f64::NEG_INFINITY {
                WireNumber::Special(SpecialNumber::NegativeInfinity)
            } else if v == 0.0 && v.is_sign_negative() {
                WireNumber::Special(SpecialNumber::NegativeZero)
            } else {
                WireNumber::Finite(v)
            };
            WireValue::F64(n)
        }
        _ => return Err("Unknown scalar tag"),
    })
}
pub fn rows(bytes: &[u8], columns: &[DatasetColumn]) -> Result<Vec<DatasetRow>, &'static str> {
    let mut input = Cursor::new(bytes);
    if take::<4>(&mut input)? != *b"BPR1" {
        return Err("Invalid row version");
    }
    let count = u32::from_le_bytes(take(&mut input)?) as usize;
    let width = u32::from_le_bytes(take(&mut input)?) as usize;
    if count == 0
        || count > 100_000
        || width == 0
        || width != columns.len()
        || width > 256
        || count * width > 1_000_000
        || bytes.len() > 32 * 1024 * 1024
        || bytes.len() < 12 + count * (4 + width)
    {
        return Err("Invalid row shape");
    }
    let mut rows = Vec::with_capacity(count);
    for _ in 0..count {
        let id = text(&mut input)?;
        let mut values = ValueRecord::new();
        for column in columns {
            if values
                .insert(column.id.clone(), scalar(&mut input)?)
                .is_some()
            {
                return Err("Duplicate column");
            }
        }
        rows.push(DatasetRow {
            id,
            values,
            group_path: None,
            cell_formats: None,
            cell_errors: None,
        });
    }
    if input.position() != bytes.len() as u64 {
        return Err("Trailing row data");
    }
    Ok(rows)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_and_malformed() {
        let columns = [DatasetColumn {
            id: "x".into(),
            ..Default::default()
        }];
        let mut bytes = b"BPR1\x01\0\0\0\x01\0\0\0\x03\0\0\0a\0b\x05".to_vec();
        bytes.extend((-0.0f64).to_le_bytes());
        let r = rows(&bytes, &columns).unwrap();
        assert_eq!(r[0].id, "a\0b");
        assert_eq!(
            r[0].values["x"],
            WireValue::F64(WireNumber::Special(SpecialNumber::NegativeZero))
        );
        for i in 0..bytes.len() {
            assert!(rows(&bytes[..i], &columns).is_err())
        }
        for (i, b) in [(0, 0), (8, 2), (12, 255), (16, 255), (19, 255)] {
            let mut bad = bytes.clone();
            bad[i] = b;
            assert!(rows(&bad, &columns).is_err())
        }
        bytes.push(0);
        assert!(rows(&bytes, &columns).is_err());
    }
}

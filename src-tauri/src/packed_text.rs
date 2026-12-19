// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
use std::collections::HashMap;

// All ingress paths cap source bytes at 192 MiB. Each range begins and
// ends at a UTF-8 boundary because we append complete strings.
#[derive(Default)]
pub(super) struct PackedText {
    overflow: bool,
    data: String,
    spans: Vec<(u32, u32)>,
    dictionary: Option<Box<HashMap<Box<str>, (u32, u32)>>>,
}

impl PackedText {
    pub(super) fn reserve_rows(mut self, count: usize) -> Self {
        self.spans.reserve_exact(count);
        self
    }
    pub(super) fn column() -> Self {
        Self {
            dictionary: Some(Box::default()),
            ..Self::default()
        }
    }

    pub(super) fn push(&mut self, value: &str) {
        if let Some(&span) = self.dictionary.as_ref().and_then(|d| d.get(value)) {
            self.spans.push(span);
            return;
        }
        let start = self.data.len();
        self.data.push_str(value);
        let span = (start as u32, self.data.len() as u32);
        self.spans.push(span);
        // Bound temporary storage even for high-cardinality input.
        if self.dictionary.is_none() {
            self.overflow = true;
        }
        if let Some(d) = &mut self.dictionary {
            if d.len() < 32768 && self.data.len() <= 2 * 1024 * 1024 {
                d.insert(value.into(), span);
            } else {
                self.overflow = true;
            }
        }
    }

    pub(super) fn interned(&self) -> bool {
        !self.overflow
    }

    // Empty text shares its start with the next string. Reserve zero for it.
    pub(super) fn code(&self, i: usize) -> u32 {
        let (a, b) = self.spans[i];
        if a == b {
            0
        } else {
            a + 1
        }
    }

    pub(super) fn seal(&mut self) {
        self.dictionary = None;
    }

    pub(super) fn len(&self) -> usize {
        self.spans.len()
    }
    pub(super) fn is_empty(&self) -> bool {
        self.spans.is_empty()
    }
    pub(super) fn iter(&self) -> impl Iterator<Item = &str> {
        self.spans
            .iter()
            .map(|&(a, b)| &self.data[a as usize..b as usize])
    }
    pub(super) fn batch(values: Vec<String>) -> Self {
        let mut result = Self::default();
        for v in values {
            result.push(&v);
        }
        result
    }
}
impl std::ops::Index<usize> for PackedText {
    type Output = str;
    fn index(&self, index: usize) -> &str {
        let (a, b) = self.spans[index];
        &self.data[a as usize..b as usize]
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_unicode_and_empty_values_survive_seal() {
        let mut c = PackedText::column();
        for s in ["", "🚀", "東京", "🚀", ""] {
            c.push(s)
        }
        c.seal();
        assert!(c.interned());
        assert_ne!(c.code(0), c.code(1));
        assert_eq!(c.code(1), c.code(3));
        assert_eq!(c.code(0), c.code(4));
        assert_eq!(c.data, "🚀東京");
        assert_eq!(c.iter().collect::<Vec<_>>(), ["", "🚀", "東京", "🚀", ""]);
        assert!(c.dictionary.is_none());
    }
    #[test]
    fn high_cardinality_overflow_is_lossless() {
        let mut c = PackedText::column();
        for i in 0..33000 {
            c.push(&i.to_string())
        }
        c.push("7");
        c.push("32999");
        assert_eq!(c.dictionary.as_ref().unwrap().len(), 32768);
        assert_eq!(&c[33000], "7");
        assert_eq!(&c[33001], "32999");
    }
}

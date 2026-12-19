// Copyright 2026 SecretoftheUniverse.com LLC.
// SPDX-License-Identifier: AGPL-3.0-only

//! Host-owned authenticated feed. The dashboard never supplies a URL, validator or credential.
use super::{Registry, Source};
use std::{sync::Arc, time::Duration};

pub(super) struct Validator {
    scope: uuid::Uuid,
    headers: Vec<String>,
    tag: Option<String>,
}

pub struct Feed {
    scope: uuid::Uuid,
    revoked: std::sync::Mutex<bool>,
    owner: String,
    agent: ureq::Agent,
    endpoint: String,
    bearer: String,
}
fn strong(tag: &str) -> bool {
    tag.len() >= 2
        && tag.len() <= 512
        && tag.starts_with('"')
        && tag.ends_with('"')
        && tag.as_bytes()[1..tag.len() - 1]
            .iter()
            .all(|b| (0x21..=0x7e).contains(b) && *b != b'"')
}
impl Feed {
    /// Only construct after host authorization. Replace the feed on any policy or identity change.
    pub fn new(
        owner: String,
        endpoint: String,
        bearer: String,
        tls: ureq::tls::TlsConfig,
    ) -> Result<Self, String> {
        let uri = endpoint
            .parse::<ureq::http::Uri>()
            .map_err(|_| "invalid endpoint")?;
        if uri.scheme_str() != Some("https")
            || uri.host().is_none()
            || uri.authority().is_some_and(|a| a.as_str().contains('@'))
            || bearer.is_empty()
            || !bearer.bytes().all(|b| b.is_ascii_graphic())
        {
            return Err("invalid feed configuration".into());
        }
        let agent = ureq::Agent::config_builder()
            .https_only(true)
            .proxy(None)
            .max_redirects(0)
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(30)))
            .tls_config(tls)
            .build()
            .into();
        Ok(Self {
            scope: uuid::Uuid::new_v4(),
            revoked: std::sync::Mutex::new(false),
            owner,
            agent,
            endpoint,
            bearer,
        })
    }
    pub fn load(
        &self,
        reg: &Registry,
        owner: &str,
        id: &str,
        headers: &[String],
        prior: Option<&str>,
    ) -> Result<usize, String> {
        // Serialize authorization decisions per feed, never across dashboards.
        let mut revoked = self.revoked.lock().map_err(|_| "feed unavailable")?;
        if *revoked || owner != self.owner {
            return Err("feed authorization denied".into());
        }
        let old = {
            let map = reg.0.lock().map_err(|_| "registry unavailable")?;
            let (_, dest) = map
                .get(id)
                .filter(|(o, _)| o == owner)
                .ok_or("source unavailable")?;
            if dest.ready
                || dest.reuse.is_some()
                || !dest.ids.is_empty()
                || dest.cols.len() != headers.len()
            {
                return Err("invalid reservation".into());
            }
            prior
                .and_then(|h| map.get(h))
                .filter(|(o, s)| {
                    o == owner
                        && s.ready
                        && s.size == dest.size
                        && s.cols
                            .iter()
                            .map(std::mem::discriminant)
                            .eq(dest.cols.iter().map(std::mem::discriminant))
                        && s.validator
                            .as_ref()
                            .is_some_and(|v| v.scope == self.scope && v.headers == headers)
                })
                .map(|(_, s)| Arc::clone(s))
        };
        let mut req = self
            .agent
            .get(&self.endpoint)
            .header("Authorization", format!("Bearer {}", self.bearer))
            .header("Accept", "text/csv")
            .header("Accept-Encoding", "identity");
        let expected = old
            .as_ref()
            .and_then(|s| s.validator.as_ref())
            .and_then(|v| v.tag.as_deref());
        if let Some(tag) = expected {
            req = req.header("If-None-Match", tag);
        }
        let mut res = req.call().map_err(|_| "authenticated source unavailable")?;
        let header = |name: &str| res.headers().get(name).and_then(|h| h.to_str().ok());
        let tag = header("etag").filter(|s| strong(s)).map(str::to_owned);
        let no_store = res.headers().get_all("cache-control").iter().any(|h| {
            h.to_str()
                .unwrap_or("no-store")
                .split(',')
                .any(|s| s.trim().eq_ignore_ascii_case("no-store"))
        });
        match res.status().as_u16() {
            304 => {
                if expected.is_none() || tag.as_deref() != expected || no_store {
                    return Err("invalid revalidation".into());
                }
                let previous = old.ok_or("no prior source")?;
                let mut map = reg.0.lock().map_err(|_| "registry unavailable")?;
                if !prior
                    .and_then(|h| map.get(h))
                    .is_some_and(|(o, s)| o == owner && Arc::ptr_eq(s, &previous))
                {
                    return Err("source revoked".into());
                }
                let (_, dest) = map
                    .get_mut(id)
                    .filter(|(o, _)| o == owner)
                    .ok_or("registration revoked")?;
                let src = Arc::get_mut(dest).ok_or("registration busy")?;
                if src.ready || src.reuse.is_some() || !src.ids.is_empty() {
                    return Err("invalid reservation".into());
                }
                src.reuse = Some(previous);
                Ok(src.size)
            }
            200 => {
                let len = header("content-length")
                    .and_then(|v| v.parse::<usize>().ok())
                    .filter(|v| *v > 0 && *v <= 192 << 20)
                    .ok_or("invalid length")?;
                if header("content-encoding").is_some_and(|s| !s.eq_ignore_ascii_case("identity"))
                    || !header("content-type").is_some_and(|s| {
                        s.split(';')
                            .next()
                            .unwrap_or("")
                            .trim()
                            .eq_ignore_ascii_case("text/csv")
                    })
                {
                    return Err("invalid CSV response".into());
                }
                let validator = Some(Validator {
                    tag: tag.filter(|_| !no_store),
                    scope: self.scope,
                    headers: headers.to_vec(),
                });
                reg.read_checked_csv(
                    owner,
                    id,
                    headers,
                    res.body_mut().as_reader(),
                    Some(len),
                    validator,
                )
            }
            401 | 403 => {
                *revoked = true;
                reg.0
                    .lock()
                    .map_err(|_| "registry unavailable")?
                    .retain(|_, (o, s)| o != owner || !belongs(s, self.scope));
                Err("feed authorization denied".into())
            }
            _ => Err("unexpected response status".into()),
        }
    }
}
fn belongs(s: &Source, scope: uuid::Uuid) -> bool {
    s.validator.as_ref().is_some_and(|v| v.scope == scope)
        || s.reuse
            .as_ref()
            .is_some_and(|r| r.validator.as_ref().is_some_and(|v| v.scope == scope))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_strong_bounded_validators() {
        assert!(strong("\"v1\""));
        for invalid in ["v1", "W/\"v1\"", "*", "\"two\",\"tags\"", "\"bad\r\n\""] {
            assert!(!strong(invalid));
        }
        assert!(!strong(&format!("\"{}\"", "a".repeat(511))));
    }

    #[test]
    fn rejects_untrusted_config_and_cross_window_loads_before_io() {
        let make = |url: &str, token: &str| {
            Feed::new(
                "a".into(),
                url.into(),
                token.into(),
                ureq::tls::TlsConfig::builder().build(),
            )
        };
        assert!(make("http://localhost", "test").is_err());
        assert!(make("https://user@localhost", "test").is_err());
        assert!(make("https://localhost", "bad\nheader").is_err());
        let feed = make("https://localhost", "test").unwrap();
        let reg = Registry::default();
        assert_eq!(
            feed.load(&reg, "b", "missing", &[], None).unwrap_err(),
            "feed authorization denied"
        );
        *feed.revoked.lock().unwrap() = true;
        assert_eq!(
            feed.load(&reg, "a", "missing", &[], None).unwrap_err(),
            "feed authorization denied"
        );
    }
}

// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only

use polars_core::frame::group_by::GroupsIndicator;
use polars_core::prelude::*;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::{collections::HashMap, sync::Mutex};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{State, WebviewWindow};

const MAX_ROWS: usize = 1_000_000;
const MAX_GROUPS: u32 = 65_536;

// Cancelled web workers discard their replies but cannot interrupt eager Polars.
// Bound outstanding copies and CPU jobs even during a burst of replacements.
static ACTIVE: AtomicUsize = AtomicUsize::new(0);
struct Job;
impl Drop for Job {
    fn drop(&mut self) {
        ACTIVE.fetch_sub(1, Ordering::Relaxed);
    }
}

impl Job {
    fn acquire() -> Result<Self, &'static str> {
        let running = ACTIVE.fetch_add(1, Ordering::Relaxed);
        let job = Job;
        if running >= 4 {
            return Err("Native grouping busy");
        }
        Ok(job)
    }
}

// One opaque handle per immutable projection. Copying a DataFrame only clones
// its Arc-backed columns. No registry lock is held while Polars is computing.
struct Entry {
    owner: String,
    rows: usize,
    frame: Option<DataFrame>,
}
#[derive(Default)]
pub struct Registry(Mutex<HashMap<String, Entry>>);

impl Registry {
    // Reserve before decoding so a closing window revokes even in-flight jobs.
    fn reserve(&self, owner: &str, rows: usize) -> Result<String, &'static str> {
        let mut frames = self.0.lock().map_err(|_| "Registry unavailable")?;
        let used: usize = frames.values().map(|entry| entry.rows).sum();
        if frames.len() >= 32 || used + rows > 4 * MAX_ROWS {
            return Err("Native input budget exhausted");
        }
        let handle = uuid::Uuid::new_v4().to_string();
        frames.insert(
            handle.clone(),
            Entry {
                owner: owner.to_owned(),
                rows,
                frame: None,
            },
        );
        Ok(handle)
    }

    fn publish(&self, handle: &str, frame: DataFrame) -> Result<(), &'static str> {
        let mut frames = self.0.lock().map_err(|_| "Registry unavailable")?;
        let slot = frames.get_mut(handle).ok_or("Registration revoked")?;
        if slot.rows != frame.height() || slot.frame.is_some() {
            return Err("Invalid registration");
        }
        slot.frame = Some(frame);
        Ok(())
    }

    fn lookup(&self, owner: &str, handle: &str) -> Result<DataFrame, &'static str> {
        let frames = self.0.lock().map_err(|_| "Registry unavailable")?;
        frames
            .get(handle)
            .filter(|entry| entry.owner == owner)
            .and_then(|entry| entry.frame.clone())
            .ok_or("Native input unavailable")
    }

    pub fn release(&self, owner: &str, handle: Option<&str>) {
        if let Ok(mut frames) = self.0.lock() {
            frames.retain(|id, entry| entry.owner != owner || handle.is_some_and(|key| key != id));
        }
    }
}

#[tauri::command]
pub fn polars_release(window: WebviewWindow, state: State<'_, Registry>, handle: String) {
    state.release(window.label(), Some(&handle));
}

#[tauri::command]
pub async fn polars_register(
    window: WebviewWindow,
    state: State<'_, Registry>,
    request: Request<'_>,
) -> Result<String, &'static str> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary columns");
    };
    if bytes.len() > MAX_ROWS * 8 {
        return Err("Too many rows");
    }
    let job = Job::acquire()?;
    let handle = state.reserve(window.label(), bytes.len() / 8)?;
    let owned = bytes.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _job = job;
        decode(&owned)
    })
    .await
    .unwrap_or(Err("Native input interrupted"))
    .and_then(|frame| state.publish(&handle, frame));
    if let Err(error) = result {
        state.release(window.label(), Some(&handle));
        return Err(error);
    }
    Ok(handle)
}

#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Operation {
    Sum,
    Min,
    Max,
}

#[tauri::command]
pub async fn polars_aggregate(
    window: WebviewWindow,
    state: State<'_, Registry>,
    handle: String,
    operation: Operation,
) -> Result<Response, &'static str> {
    let job = Job::acquire()?;
    let frame = state.lookup(window.label(), &handle)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _job = job;
        aggregate(&frame, operation)
    })
    .await
    .map_err(|_| "Native grouping interrupted")?
    .map(Response::new)
}

fn decode(bytes: &[u8]) -> Result<DataFrame, &'static str> {
    if bytes.is_empty() || bytes.len() % 8 != 0 || bytes.len() > MAX_ROWS * 8 {
        return Err("Invalid column length");
    }
    let rows = bytes.len() / 8;
    let mut keys = Vec::with_capacity(rows);
    let mut amounts = Vec::with_capacity(rows);
    let mut next = 0;
    for pair in bytes.chunks_exact(8) {
        let key = u32::from_le_bytes(pair[..4].try_into().unwrap());
        if key > next || key >= MAX_GROUPS {
            return Err("Non-contiguous dictionary");
        }
        if key == next {
            next += 1;
        }
        keys.push(key);
        amounts.push(i32::from_le_bytes(pair[4..].try_into().unwrap()) as i64);
    }
    df!("key" => keys, "amount" => amounts).map_err(|_| "Invalid columns")
}

fn aggregate(frame: &DataFrame, operation: Operation) -> Result<Vec<u8>, &'static str> {
    let groups = frame
        .group_by_stable(["key"])
        .map_err(|_| "Grouping failed")?;
    // The eager API exposes the exact source positions for detail rows and selection.
    let selected = groups.clone().select(["amount"]);
    #[allow(deprecated)]
    let (result, name) = match operation {
        Operation::Sum => (selected.sum(), "amount_sum"),
        Operation::Min => (selected.min(), "amount_min"),
        Operation::Max => (selected.max(), "amount_max"),
    };
    let result = result.map_err(|_| "Aggregation failed")?;
    let values = result
        .column(name)
        .and_then(|c| c.i64())
        .map_err(|_| "Invalid aggregate")?;
    let mut output = Vec::with_capacity(frame.height() * 4 + result.height() * 12);
    for (group, value) in groups.get_groups().iter().zip(values.into_no_null_iter()) {
        output.extend_from_slice(&(group.len() as u32).to_le_bytes());
        output.extend_from_slice(&value.to_le_bytes());
        match group {
            GroupsIndicator::Idx((_, positions)) => {
                for position in positions.iter() {
                    output.extend_from_slice(&position.to_le_bytes());
                }
            }
            GroupsIndicator::Slice([start, len]) => {
                for position in start..start + len {
                    output.extend_from_slice(&position.to_le_bytes());
                }
            }
        }
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stable_membership_and_wide_signed_sum() {
        let input: Vec<u8> = [0_i32, i32::MAX, 1, -7, 0, i32::MAX]
            .into_iter()
            .flat_map(i32::to_le_bytes)
            .collect();
        let result = aggregate(&decode(&input).unwrap(), Operation::Sum).unwrap();
        let expected: Vec<u8> = [2_i32, -2, 0, 0, 2, 1, -7, -1, 1]
            .into_iter()
            .flat_map(i32::to_le_bytes)
            .collect();
        assert_eq!(result, expected);
    }

    #[test]
    fn rejects_bad_shapes_and_dictionary_gaps() {
        for bytes in [&[][..], &[0; 7], &[1; 8], &vec![0; MAX_ROWS * 8 + 8]] {
            assert!(decode(bytes).is_err());
        }
    }

    #[test]
    fn reuse_is_scoped_and_revocable() {
        let input: Vec<u8> = [0_i32, 10, 0, -9]
            .into_iter()
            .flat_map(i32::to_le_bytes)
            .collect();
        let registry = Registry::default();
        let handle = registry.reserve("a", 2).unwrap();
        assert!(registry.lookup("a", &handle).is_err());
        registry.publish(&handle, decode(&input).unwrap()).unwrap();
        assert!(registry.lookup("b", &handle).is_err());
        registry.release("b", Some(&handle));
        for (op, expected) in [
            (Operation::Sum, 1),
            (Operation::Min, -9),
            (Operation::Max, 10),
        ] {
            let result = aggregate(&registry.lookup("a", &handle).unwrap(), op).unwrap();
            assert_eq!(
                i64::from_le_bytes(result[4..12].try_into().unwrap()),
                expected
            );
        }
        registry.release("a", Some(&handle));
        assert!(registry.lookup("a", &handle).is_err());
        for _ in 0..32 {
            registry.reserve("a", 2).unwrap();
        }
        assert!(registry.reserve("a", 2).is_err());
        registry.release("a", None);
        assert!(registry.0.lock().unwrap().is_empty());
    }

    #[test]
    fn window_teardown_revokes_pending_inputs_and_releases_capacity() {
        let r = Registry::default();
        let token = r.reserve("pending", 1).unwrap();
        for _ in 0..3 {
            r.reserve("other", MAX_ROWS).unwrap();
        }
        assert!(r.reserve("other", MAX_ROWS).is_err());
        r.release("pending", None);
        assert!(r.publish(&token, decode(&[0; 8]).unwrap()).is_err());
        assert!(r.reserve("other", MAX_ROWS).is_ok());
    }
}

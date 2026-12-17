// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
use super::*;
use serde_json::{json, Value};
#[path = "../support/mod.rs"]
mod support;
use support::{fixture, refresh_recipe, tag, PlainOrder};

fn revision(model: u64) -> Revision {
    Revision {
        widget_id: "oracle".into(),
        input: 1,
        model,
        output: model,
    }
}

fn lots() -> SourceDataset {
    let (_, mut input, _, _) = fixture("legacy-all-operators");
    input.columns = ["lot_id", "symbol", "sector", "quantity"]
        .map(|id| DatasetColumn {
            id: id.into(),
            label: id.into(),
            ..Default::default()
        })
        .to_vec();
    input.rows = [
        ("A1", "Tech", json!(2)),
        ("A2", "Tech", Value::Null),
        ("B1", "Energy", json!(4)),
    ]
    .map(|(id, sector, q)| DatasetRow {
        id: id.into(),
        values: [
            ("lot_id".into(), tag(&json!(id))),
            ("sector".into(), tag(&json!(sector))),
            ("symbol".into(), tag(&json!("same"))),
            ("quantity".into(), tag(&q)),
        ]
        .into_iter()
        .collect(),
        group_path: None,
        cell_errors: None,
        cell_formats: None,
    })
    .to_vec();
    input.completeness.kind = CompletenessKind::Complete;
    input.completeness.total_row_count = Some(3);
    input.completeness.acquired_row_count = Some(3);
    input
}

fn masks(
    input: SourceDataset,
    definition: Value,
    choose: impl FnOnce(&str) -> SelectionSpec,
) -> Vec<u8> {
    let mut s = Session::new("en-US".into(), ResourceLimits::default());
    s.register(input, 1).unwrap();
    s.set_batch_rows(2).unwrap();
    let mut d = ValidatedDefinition {
        locale: "en-US".into(),
        analytical_recipe_source: None,
        definition: serde_json::from_value(definition).unwrap(),
    };
    if d.definition.analytical.is_some() {
        refresh_recipe(&mut d);
    }
    let mut send = |model, operation| {
        s.dispatch(
            CoreRequest {
                request_id: "snapshot".into(),
                revision: revision(model),
                operation,
            },
            &PlainOrder,
        )
        .result
    };
    let apply = |selection| Operation::ApplyModel {
        definition: d.clone(),
        selection,
        reconcile_missing: true,
        previous_selection_namespace: None,
        proven_absent_ids: vec![],
        runtime_params: RuntimeParams::new(),
    };
    let Response::ViewReady(ready) = send(1, apply(SelectionSpec::None)) else {
        panic!("model")
    };
    let selection = choose(ready.selection_namespace.as_deref().unwrap_or_default());
    assert!(matches!(send(2, apply(selection)), Response::ViewReady(_)));
    let mut out = vec![];
    for sequence in 0..2 {
        let transfer_id = "t".into();
        let operation = if sequence == 0 {
            Operation::SqlSnapshot { transfer_id }
        } else {
            Operation::NextSubset {
                transfer_id,
                sequence,
            }
        };
        let Response::Subset(batch) = send(2, operation) else {
            panic!("snapshot")
        };
        assert_eq!(batch.sequence, sequence);
        assert_eq!(batch.input_count, Some(3));
        assert_eq!(batch.final_batch, sequence == 1);
        out.extend(batch.masks.unwrap());
    }
    out
}
fn group(ns: &str, values: &[&str]) -> String {
    let path = values
        .iter()
        .map(|v| pivot_core::pivot::pivot_value_key(&tag(&json!(v))))
        .collect::<Vec<_>>()
        .join("\u{1f}");
    json!(["group", ns, path]).to_string()
}
fn all(_: &str) -> SelectionSpec {
    SelectionSpec::AllMatching {
        excluded_ids: vec![],
    }
}
#[test]
fn collapsed_overlap_and_exclusions() {
    let d = json!({"table":{"pivot":{"enabled":true,"grouping":["sector","lot_id"],"split":[],"expanded":{},"aggregationFns":{"quantity":"sum"}}},"search":""});
    assert_eq!(masks(lots(), d.clone(), |_| SelectionSpec::None), [1, 1, 1]);
    assert_eq!(
        masks(lots(), d.clone(), |ns| SelectionSpec::Explicit {
            ids: vec![group(ns, &["Tech"]), group(ns, &["Tech", "A2"])]
        }),
        [3, 3, 1]
    );
    assert_eq!(
        masks(lots(), d, |ns| SelectionSpec::AllMatching {
            excluded_ids: vec![group(ns, &["Energy"]), group(ns, &["Tech", "A2"])]
        }),
        [3, 1, 1]
    );
}
#[test]
fn hidden_choices_and_repeated_split_captions() {
    assert_eq!(
        masks(lots(), json!({"table":{},"search":"A1"}), |_| {
            SelectionSpec::Explicit {
                ids: vec!["A1".into(), "A2".into()],
            }
        }),
        [3, 0, 0]
    );
    let mut d = json!({"table":{"pivot":{"enabled":true,"grouping":["sector","symbol"],"split":["lot_id"],"expanded":{},"aggregationFns":{"quantity":"sum"}}},"search":""});
    assert_eq!(
        masks(lots(), d.clone(), |ns| SelectionSpec::Explicit {
            ids: vec![group(ns, &["Tech", "same"])]
        }),
        [3, 3, 1]
    );
    d["table"]["pivot"]["grouping"] = json!([]);
    assert_eq!(masks(lots(), d.clone(), all), [3, 3, 3]);
    d["search"] = json!("no-match");
    assert_eq!(masks(lots(), d, all), [0, 0, 0]);
}
fn analytical_definition() -> Value {
    json!({"table":{},"search":"","analytical":{"schemaVersion":1,"enabled":true,"params":{"promotePage":false,"filters":[]},"categories":[{"id":"s","name":"Industry","sourceFieldId":"sector","transform":"native"}],"measures":[{"id":"q","sourceFieldId":"quantity","aggregation":"sum"}],"layout":{"rows":["s"],"columns":[],"values":["q"]},"formulas":[],"checklists":[],"resultFilters":[{"id":"small","categoryId":"s","target":{"kind":"measure","id":"q"},"predicate":"lt","value":3}],"subtotals":{"grandTotal":true,"groups":true}}})
}
#[test]
fn result_filters_keep_null_contributors() {
    let mut d = analytical_definition();
    assert_eq!(masks(lots(), d.clone(), all), [3, 3, 0]);
    d["analytical"]["layout"] = json!({"rows":[],"columns":["s"],"values":["q"]});
    assert_eq!(masks(lots(), d, |_| SelectionSpec::None), [1, 1, 0]);
}

#[test]
fn duplicate_detail_identity_is_never_exported() {
    let mut input = lots();
    input.rows[1].id = input.rows[0].id.clone();
    let stored = analytical_view(&lots());
    assert_unproven(&input, &stored);
}

fn analytical_view(input: &SourceDataset) -> StoredView {
    let mut d = ValidatedDefinition {
        locale: "en-US".into(),
        analytical_recipe_source: None,
        definition: serde_json::from_value(analytical_definition()).unwrap(),
    };
    refresh_recipe(&mut d);
    let stored = prepare(
        input,
        &d,
        &all(""),
        &RuntimeParams::new(),
        &revision(1),
        &PlainOrder,
    )
    .unwrap();
    assert_eq!(selection::membership(input, &stored).unwrap(), [3, 3, 0]);
    stored
}

fn assert_unproven(input: &SourceDataset, stored: &StoredView) {
    let error = selection::membership(input, stored).unwrap_err();
    assert_eq!(error.code, "INVALID_REQUEST");
    assert_eq!(error.message, "Unproven SQL detail membership");
}

#[test]
fn rejects_mismatched_stored_detail_identity() {
    let input = lots();
    let mut stored = analytical_view(&input);
    let analytical = stored.analytical.as_mut().unwrap();
    assert!(analytical.record_ids.remove("A2"));
    analytical.record_ids.insert("other".into());
    // Preserve category proofs so only the input identity differs.
    let members = std::sync::Arc::make_mut(&mut analytical.pool.members);
    let proof = members.remove("A2").unwrap();
    members.insert("other".into(), proof);
    assert_unproven(&input, &stored);
}

#[test]
fn rejects_missing_analytical_member_key() {
    let input = lots();
    let mut stored = analytical_view(&input);
    let members = &mut stored.analytical.as_mut().unwrap().pool.members;
    let row = std::sync::Arc::make_mut(members).get_mut("A2").unwrap();
    assert!(row.get("s").is_some());
    *row = Default::default();
    assert_unproven(&input, &stored);
}

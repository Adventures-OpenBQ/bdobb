// Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
// SPDX-License-Identifier: AGPL-3.0-only
use pivot_core::{contract::*, session::*};
use pivot_wire::{decode_request, encode_response};
use serde_json::{json, Value};

fn revision() -> Value {
    json!({"widgetId":"widget","input":2,"model":3,"output":4})
}
fn envelope(mut command: Value) -> Value {
    command["requestId"] = json!("request-7");
    command["revision"] = revision();
    json!({"protocolVersion":1,"sessionId":17,"request":command})
}
fn input() -> Value {
    json!({
        "rows":[{"id":"row","values":{
            "missing":{"tag":"missing"},"null":{"tag":"null"},
            "nan":{"tag":"f64","value":"NaN"},"inf":{"tag":"f64","value":"Infinity"},
            "negativeInf":{"tag":"f64","value":"-Infinity"},"negativeZero":{"tag":"f64","value":"-0"},
            "big":{"tag":"bigint-string","value":"9007199254740993"},
            "nested":{"tag":"record","value":[["__proto__",{"tag":"array","value":[{"tag":"missing"},{"tag":"null"}]}]]}
        }}],
        "columns":[{"id":"missing","label":"Missing"}],"resultRevision":2,"outputRevision":4,
        "provenance":{"sourceWidgetId":"source","metadata":{"fiscal":{"tag":"null"}}},
        "completeness":{"kind":"partial","warnings":["bounded"],"acquiredRowCount":1,"totalRowCount":10,"totalRowCountKind":"estimated"},
        "freshness":{"availability":"available","stale":true}
    })
}
fn definition() -> Value {
    json!({"protocolVersion":1,"locale":"en-US","definition":{
        "table":{},"search":"","analytical":{
            "schemaVersion":1,"enabled":true,"params":{"promotePage":true,"filters":[]},
            "categories":[{"id":"fy","name":"Fiscal year","sourceFieldId":"date","transform":"FY",
                "fiscalBinding":{"companyFieldId":"company","dateFieldId":"date","metadataKey":"fiscal","periodKind":"FY",
                    "periodStartFieldId":"start","periodEndFieldId":"end","fiscalYearFieldId":"year","fiscalQuarterFieldId":"quarter"}}],
            "measures":[],"formulas":[{"id":"twice","name":"Twice","scope":"source","expression":"[revenue] * 2",
                "format":"number","ast":{"kind":"binary","operator":"*","left":{"kind":"reference","target":"field","id":"revenue"},"right":{"kind":"literal","value":2.0}}}],
            "layout":{"rows":["fy"],"columns":[],"values":[]},"checklists":[],"resultFilters":[],"subtotals":{"grandTotal":true,"groups":true}
        }
    }})
}
fn response(result: Response) -> CoreResponse {
    CoreResponse {
        request_id: "request-7".into(),
        revision: serde_json::from_value(revision()).unwrap(),
        completeness: serde_json::from_value(json!({"kind":"complete","warnings":[]})).unwrap(),
        diagnostics: vec![],
        model_warnings: None,
        model_warning_count: None,
        result,
    }
}

// Removing the shared request conversion or normalizing a tagged value loses source data.
#[test]
fn registered_values_roundtrip_through_the_existing_chart_payload() {
    let expected = input();
    let request = decode_request(
        &envelope(json!({"kind":"registerInput","input":expected,"inputRevision":2})).to_string(),
    )
    .unwrap();
    assert_eq!(request.request_id, "request-7");
    assert_eq!(serde_json::to_value(&request.revision).unwrap(), revision());
    let Operation::RegisterInput {
        input,
        input_revision,
    } = request.operation
    else {
        panic!("register input")
    };
    assert_eq!(input_revision, 2);
    let encoded: Value =
        serde_json::from_str(&encode_response(17, response(Response::ChartData(input))).unwrap())
            .unwrap();
    let mut payload = expected;
    for (key, value) in
        json!({"kind":"chartData","requestId":"request-7","revision":revision(),"diagnostics":[]})
            .as_object()
            .unwrap()
    {
        payload[key] = value.clone();
    }
    // Dataset completeness occupies the same field in the existing flattened response.
    assert_eq!(
        encoded,
        json!({"protocolVersion":1,"sessionId":17,"response":payload})
    );
    assert!(encoded["response"]["rows"][0]["values"]
        .get("absent")
        .is_none());
}

// Dropping definition fields during conversion would change fiscal or formula execution.
#[test]
fn formula_and_fiscal_definitions_survive_decoding() {
    let expected = definition();
    let request = decode_request(
        &envelope(json!({"kind":"previewDefinition","definition":expected})).to_string(),
    )
    .unwrap();
    let Operation::PreviewDefinition(actual) = request.operation else {
        panic!("preview definition")
    };
    assert_eq!(actual.locale, "en-US");
    assert_eq!(
        serde_json::to_value(actual.definition).unwrap(),
        expected["definition"]
    );
}

#[test]
fn formula_binding_preserves_the_draft_and_scoped_references() {
    let request = decode_request(&envelope(json!({"kind":"bindFormula","definition":definition(),
        "draft":{"id":"f","name":"F","scope":"aggregate","expression":"SUM([Revenue])","format":"number"},
        "bindings":[{"scope":"source","name":"Revenue","reference":{"kind":"reference","target":"field","id":"revenue"}}]
    })).to_string()).unwrap();
    let Operation::BindFormula {
        draft, bindings, ..
    } = request.operation
    else {
        panic!("formula binding")
    };
    assert_eq!(draft.expression, "SUM([Revenue])");
    assert!(matches!(draft.scope, FormulaScope::Aggregate));
    assert_eq!(draft.format.as_deref(), Some("number"));
    assert_eq!(bindings.len(), 1);
    assert_eq!(bindings[0].name, "Revenue");
    assert!(matches!(bindings[0].scope, FormulaScope::Source));
    assert_eq!(
        serde_json::to_value(&bindings[0].reference).unwrap(),
        json!({"kind":"reference","target":"field","id":"revenue"})
    );
}

#[test]
fn formula_draft_and_bindings_reject_unknown_fields_and_allow_omitted_format() {
    let bind = |draft: Value, binding: Value| {
        decode_request(
            &envelope(json!({"kind":"bindFormula","definition":definition(),
            "draft":draft,"bindings":[binding]}))
            .to_string(),
        )
    };
    let draft = json!({"id":"f","name":"F","scope":"aggregate","expression":"1"});
    let binding = json!({"scope":"source","name":"R","reference":{"kind":"reference","target":"field","id":"r"}});
    assert!(bind(draft.clone(), binding.clone()).is_ok());
    let mut extra = draft.clone();
    extra["extra"] = json!(1);
    assert!(bind(extra, binding.clone())
        .unwrap_err()
        .contains("unknown field `extra`"));
    let mut extra = binding.clone();
    extra["extra"] = json!(1);
    assert!(bind(draft.clone(), extra)
        .unwrap_err()
        .contains("unknown field `extra`"));
    let mut missing = draft.clone();
    missing.as_object_mut().unwrap().remove("expression");
    assert!(bind(missing, binding)
        .unwrap_err()
        .contains("missing field `expression`"));
}

// Diagnostics must retain original codes and all evidence, including optional false/zero.
#[test]
fn error_diagnostics_and_model_warnings_preserve_the_worker_envelope() {
    let diagnostic = json!({"code":"fiscal-incomplete","message":"Missing period","severity":"warning","path":"categories.fy",
        "definitionId":"fy","dependencyId":"date","key":"A","memberKeys":["FY2026"],"unmatchedCount":0,"truncated":false});
    let warning = json!({"code":"fiscal-incomplete","message":"Missing period","categoryId":"fy","periodCount":2,"origin":revision()});
    let mut value = response(Response::Error(
        serde_json::from_value(diagnostic.clone()).unwrap(),
    ));
    value.diagnostics = vec![serde_json::from_value(diagnostic.clone()).unwrap()];
    value.model_warnings = Some(vec![serde_json::from_value(warning.clone()).unwrap()]);
    value.model_warning_count = Some(2);
    let encoded: Value = serde_json::from_str(&encode_response(17, value).unwrap()).unwrap();
    assert_eq!(
        encoded,
        json!({"protocolVersion":1,"sessionId":17,"response":{
            "kind":"error","requestId":"request-7","revision":revision(),"completeness":{"kind":"complete","warnings":[]},
            "diagnostics":[diagnostic],"error":diagnostic,"modelWarnings":[warning],"modelWarningCount":2
        }})
    );
}

#[test]
fn omitted_optional_response_evidence_stays_omitted() {
    let encoded: Value =
        serde_json::from_str(&encode_response(17, response(Response::Registered)).unwrap())
            .unwrap();
    assert_eq!(
        encoded,
        json!({"protocolVersion":1,"sessionId":17,"response":{
            "kind":"registered","requestId":"request-7","revision":revision(),"completeness":{"kind":"complete","warnings":[]},"diagnostics":[]
        }})
    );
}

#[test]
fn heading_offsets_require_an_explicit_heading_read() {
    let mut q = envelope(json!({
        "kind":"rows","request":{"groupPath":["b"],"offset":0,"limit":20},
        "headingsOnly":true,"groupOffsets":[1]
    }));
    assert!(matches!(
        decode_request(&q.to_string()).unwrap().operation,
        Operation::Headings(_, Some(offsets)) if offsets == [1]
    ));
    q["request"]["headingsOnly"] = json!(false);
    assert!(decode_request(&q.to_string()).is_err());
    q["request"]["headingsOnly"] = json!(true);
    q["request"]["groupOffsets"] = json!([-1]);
    assert!(decode_request(&q.to_string()).is_err());
}

#[test]
fn invalid_protocol_and_unknown_envelope_command_and_nested_fields_fail() {
    let valid = envelope(json!({"kind":"rows","request":{"groupPath":[],"offset":0,"limit":20}}));
    assert!(matches!(
        decode_request(&valid.to_string()).unwrap().operation,
        Operation::Rows(_)
    ));
    for location in ["protocol", "envelope", "command", "revision", "rowRequest"] {
        let mut invalid = valid.clone();
        match location {
            "protocol" => invalid["protocolVersion"] = json!(2),
            "envelope" => invalid["extra"] = json!(true),
            "command" => invalid["request"]["extra"] = json!(true),
            "revision" => invalid["request"]["revision"]["extra"] = json!(true),
            _ => invalid["request"]["request"]["extra"] = json!(true),
        }
        assert!(
            decode_request(&invalid.to_string()).is_err(),
            "accepted {location}"
        );
    }
    for kind in [
        "registerInput",
        "importFile",
        "inputSchema",
        "applyModel",
        "previewDefinition",
        "bindFormula",
        "memberDomain",
        "columnProfile",
        "identityWitness",
        "selection",
        "rows",
        "facets",
        "inspect",
        "totals",
        "chartData",
        "presented",
        "nextSubset",
        "cancel",
        "dispose",
    ] {
        let invalid = envelope(json!({"kind":kind,"extra":true}));
        assert!(
            decode_request(&invalid.to_string())
                .unwrap_err()
                .contains("Unknown request field"),
            "kind {kind}"
        );
    }
    let mut invalid = definition();
    invalid["definition"]["extra"] = json!(true);
    assert!(decode_request(
        &envelope(json!({"kind":"previewDefinition","definition":invalid})).to_string()
    )
    .is_err());
}
#[test]
fn column_profile_decodes_scope_paging_and_fields() {
    let base = json!({"kind":"columnProfile","definition":definition(),"scope":"filtered","offset":2,"limit":50,"fields":["a"]});
    let q = decode_request(&envelope(base.clone()).to_string()).unwrap();
    let Operation::ColumnProfile {
        scope,
        offset,
        limit,
        fields,
        ..
    } = q.operation
    else {
        panic!("column profile")
    };
    assert_eq!(
        (scope, offset, limit, fields),
        (ProfileScope::Filtered, 2, 50, Some(vec!["a".to_string()]))
    );
    for (key, bad) in [("scope", json!("all")), ("offset", json!(-1)), ("offset", json!(1.5))] {
        let mut invalid = base.clone();
        invalid[key] = bad;
        assert!(decode_request(&envelope(invalid).to_string()).is_err(), "{key}");
    }
}

// The wrapper optimization must preserve the original sorted JSON bytes, not
// just object equivalence, including special numbers and ordered record entries.
#[test]
fn response_wrapper_preserves_exact_legacy_bytes() {
    let mut dataset: SourceDataset = serde_json::from_value(input()).unwrap();
    for (name, number) in [
        ("min", f64::MIN),
        ("max", f64::MAX),
        ("tiny", f64::from_bits(1)),
        ("signedZero", -0.0),
    ] {
        dataset.rows[0]
            .values
            .insert(name.into(), WireValue::F64(WireNumber::Finite(number)));
    }
    dataset.rows[0]
        .values
        .insert("boolean".into(), WireValue::Bool(true));
    dataset.rows[0].values.insert(
        "ordered".into(),
        WireValue::Record(vec![
            (
                "z".into(),
                WireValue::Array(vec![WireValue::Record(vec![]), WireValue::Array(vec![])]),
            ),
            ("a".into(), WireValue::Bool(false)),
        ]),
    );
    dataset.rows[0].values.insert(
        "escaped\"\\\n😀".into(),
        WireValue::String("\0\t\r😀".into()),
    );
    let batch = SubsetBatch {
        masks: None,
        input_count: None,
        transfer_id: "export\"\\😀".into(),
        sequence: u64::MAX,
        final_batch: true,
        rows: dataset.rows.clone(),
        columns: Some(dataset.columns.clone()),
        provenance: Some(dataset.provenance.clone()),
        freshness: Some(dataset.freshness.clone()),
    };
    let mut continuation = batch.clone();
    continuation.columns = None;
    continuation.provenance = None;
    continuation.freshness = None;
    let completeness = dataset.completeness.clone();
    let mut cases = vec![
        (
            "subset",
            json!(continuation),
            Response::Subset(continuation.clone()),
        ),
        ("subset", json!(batch), Response::Subset(batch)),
        ("chartData", json!(dataset), Response::ChartData(dataset)),
        ("registered", json!({}), Response::Registered),
    ];
    for variant in 0..5 {
        let mut batch = continuation.clone();
        match variant {
            0 => batch.rows[0].cell_errors = Some(Default::default()),
            1 => batch.rows[0].cell_formats = Some(Default::default()),
            2 => batch.rows[0].group_path = Some(vec![]),
            3 => batch.sequence = 0,
            _ => batch.rows.clear(),
        }
        cases.push(("subset", json!(batch), Response::Subset(batch)));
    }
    for (kind, payload, result) in cases {
        let mut value = response(result);
        value.completeness = completeness.clone();
        value.diagnostics = vec![serde_json::from_value(json!({"code":"bounded","message":"partial","severity":"warning","unmatchedCount":0,"truncated":false})).unwrap()];
        value.model_warnings = Some(vec![ModelWarning {
            code: "warning".into(),
            message: "bounded".into(),
            category_id: Some("fy".into()),
            period_count: 0,
            origin: value.revision.clone(),
        }]);
        value.model_warning_count = Some(0);
        let mut expected = json!({"kind":kind,"requestId":value.request_id,"revision":value.revision,"completeness":value.completeness,"diagnostics":value.diagnostics,"modelWarnings":value.model_warnings,"modelWarningCount":value.model_warning_count});
        expected
            .as_object_mut()
            .unwrap()
            .extend(payload.as_object().unwrap().clone());
        let expected = serde_json::to_string(&json!({"protocolVersion":pivot_core::PROTOCOL_VERSION,"sessionId":u32::MAX,"response":expected})).unwrap();
        assert_eq!(
            encode_response(u32::MAX, value).unwrap(),
            expected,
            "{kind}"
        );
    }
}

#[test]
fn raw_request_field_borrowing_preserves_duplicate_and_unknown_field_rules() {
    let text = r#"{"protocolVersion":1,"sessionId":17,"request":{"kind":"not-an-operation","kind":"inputSchema","requestId":"first","requestId":"last","revision":{"widgetId":"widget","input":2,"model":3,"output":4}}}"#;
    let decoded = decode_request(text).unwrap();
    assert_eq!(decoded.request_id, "last");
    assert!(matches!(decoded.operation, Operation::InputSchema));
    let unknown = text.replace("\"kind\":\"not-an-operation\",", "\"extra\":null,");
    assert!(decode_request(&unknown).unwrap_err().contains("Unknown request field extra"));
}

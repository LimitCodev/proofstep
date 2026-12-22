//! The JSON contract: what `dispatch` answers must have the shape of contracts.ts.
mod common;
use common::*;
use engine::{api::dispatch, rewrite::*};
use serde_json::{json, Value};

fn call(v: Value) -> Value {
    serde_json::from_slice(&dispatch(v.to_string().as_bytes())).unwrap()
}
fn logic(r: &Value) -> Value {
    json!({"trigger": r["trigger"], "components": r["components"], "canOtherRuleTrigger": r["canOtherRuleTrigger"]})
}
#[test]
fn analyze_optimized() {
    let r = logic(&created(vec![jql("project = A"), jql("labels = x"), comment("m")]));
    let out = call(json!({"op": "analyze", "logic": r, "budget": 100000}));
    assert_eq!(out["ok"], true);
    let x = &out["result"];
    assert_eq!(x["outcome"], "optimized");
    assert_eq!(x["before"]["dearest"], json!({"base": 4, "perItem": 0}));
    assert_eq!(x["after"]["dearest"], json!({"base": 2, "perItem": 0}));
    assert_eq!(x["before"]["free"], true);
    assert_eq!(x["proof"]["verdict"], "proven");
    assert_eq!(x["proof"]["assumptions"], json!(["no-concurrent-edit", "trigger-sees-same-data"]));
    assert_eq!(x["rewrites"][0]["id"], MERGE_JQL);
    assert_eq!(x["rewrites"][0]["removed"], json!([r["components"][1]["id"]]));
    assert_eq!(x["rewrites"][0]["changed"], json!([r["components"][0]["id"]]));
    assert_eq!(x["rewrites"][1]["saves"], json!({"base": 1, "perItem": 0}));
    assert!(x["logic"]["trigger"]["conditions"][0]["value"].is_string());
    assert_eq!(x["before"]["byComponent"].as_array().unwrap().len(), 4);
}
#[test]
fn a_tempting_rewrite_is_refused_with_a_case() {
    let (e, c, d) = (
        edit(&[("priority", "NAME", "High")], false),
        field("status", "EQUALS", "NAME", "Open"),
        edit(&[("duedate", "NAME", "2027-01-01")], false),
    );
    let out = call(json!({"op": "analyze", "logic": logic(&created(vec![e.clone(), c, d.clone()]))}));
    let x = &out["result"];
    assert_eq!(x["outcome"], "kept");
    assert_eq!(x["refused"][0]["id"], MERGE_EDITS);
    let p = &x["refused"][0]["proof"];
    assert_eq!(p["verdict"], "refuted");
    assert_ne!(p["witness"]["before"], p["witness"]["after"]);
    assert_eq!(x["proof"], *p);
    // side by side: another rule could react to each edit, until the caller says nobody listens
    let two = logic(&created(vec![e, d]));
    assert_eq!(call(json!({"op": "analyze", "logic": two}))["result"]["refused"][0]["proof"]["verdict"], "refuted");
    assert_eq!(call(json!({"op": "analyze", "logic": two, "quietSite": true}))["result"]["outcome"], "optimized");
}
#[test]
fn flatten_only_one_condition() {
    let run = |c: Vec<Value>| {
        call(json!({"op": "analyze", "logic": logic(&created(vec![webhook(), iff(vec![path(c, vec![comment("x")])])]))}))["result"].clone()
    };
    assert_eq!(run(vec![jql("labels = a")])["rewrites"][0]["id"], FLATTEN);
    let two = run(vec![jql("labels = a"), cmp("{{x}}", "EQUALS", "1")]);
    assert_eq!(two["outcome"], "already_minimal");
    assert!(two["skipped"].as_array().unwrap().iter().any(|s| s["id"] == FLATTEN));
}
#[test]
fn not_analyzed_and_errors() {
    let mut r = logic(&created(vec![comment("x")]));
    r["components"].as_array_mut().unwrap().push(json!({"id": "zz", "component": "HOLOGRAM", "type": "future.thing"}));
    let x = call(json!({"op": "analyze", "logic": r, "budget": 1000}))["result"].clone();
    assert_eq!(x["outcome"], "not_analyzed");
    assert!(x.get("before").is_none() && x.get("after").is_none());
    assert_eq!(x["proof"]["reason"], "UNSUPPORTED_COMPONENT");
    assert_eq!(x["proof"]["componentId"], "zz");
    assert_eq!(x["opaque"], json!([{"id": "zz", "type": "future.thing"}]));
    assert_eq!(call(json!({"op": "explain", "logic": r}))["result"]["cost"], Value::Null);
    assert_eq!(call(json!({"op": "explain", "logic": {"a": 1}})), json!({"ok": false, "error": "NOT_A_RULE"}));
    assert_eq!(call(json!({"op": "dance"})), json!({"ok": false, "error": "BAD_INPUT"}));
    assert_eq!(dispatch(b"{"), br#"{"ok":false,"error":"BAD_INPUT"}"#);
    assert_eq!(dispatch(&[b'['; 100_000]), br#"{"ok":false,"error":"BAD_INPUT"}"#);
    assert_eq!(call(json!({"op": "version"}))["result"]["pricingModel"], "2026-11-05");
}
#[test]
fn verify_through_the_contract() {
    let a = logic(&created(vec![
        edit(&[("priority", "NAME", "High")], false),
        field("priority", "EQUALS", "NAME", "High"),
        comment("paged on-call"),
    ]));
    let mut b = a.clone();
    b["components"].as_array_mut().unwrap().swap(0, 1);
    let x = call(json!({"op": "verify", "before": a, "after": b, "budget": 100000}))["result"].clone();
    assert_eq!(x["witness"]["given"], json!([{"name": "priority", "value": "any other value"}]));
    assert_eq!(x["witness"]["before"][0], "Set priority to High");
    assert_eq!(x["witness"]["after"], json!(["Nothing happens"]));
    let same = call(json!({"op": "verify", "before": a, "after": a, "budget": 100000}))["result"].clone();
    assert_eq!(same["verdict"], "proven");
    assert!(same["models"].as_u64().unwrap() >= 1);
}

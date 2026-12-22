//! Typed reasons, time-dependent values, and the promise that a refutation always shows two different runs.
mod common;
use common::*;
use engine::{
    exec::{Ctx, Reason},
    verify::*,
};
use serde_json::{json, Value};

fn reason(a: &Value, b: &Value) -> Reason {
    match verify(a, b, false) {
        Verdict::Unknown { reason, .. } => reason,
        x => panic!("{x:?}"),
    }
}
fn renamed(v: &Value) -> Value {
    // what an import does: same rule, new component ids
    match v {
        Value::Object(o) => o
            .iter()
            .map(|(k, x)| (k.clone(), if k == "id" && x.is_string() { json!(format!("n{}", x.as_str().unwrap())) } else { renamed(x) }))
            .collect(),
        Value::Array(a) => a.iter().map(renamed).collect(),
        _ => v.clone(),
    }
}
#[test]
fn now_with_other_ids_is_time_dependent() {
    for r in [
        created(vec![cmp("{{now}}", "GREATER_THAN", "{{issue.duedate}}"), comment("x")]),
        created(vec![act("jira.issue.comment", json!({"comment": "at {{now.format(\"HH:mm\")}}"}))]),
    ] {
        assert!(verify(&r, &r, false).proven());
        assert_eq!(reason(&r, &renamed(&r)), Reason::TimeDependent);
    }
    let plain = created(vec![jql("labels = a"), comment("x")]);
    assert!(verify(&plain, &renamed(&plain), false).proven(), "new ids alone change nothing");
}
#[test]
fn a_real_change_next_to_now_is_still_refuted() {
    let r = created(vec![jql("labels = a"), act("jira.issue.comment", json!({"comment": "{{now}}"}))]);
    let mut b = renamed(&r);
    b["components"].as_array_mut().unwrap().remove(0);
    let Verdict::Refuted { witness } = verify(&r, &b, false) else { panic!() };
    assert_ne!(witness.before, witness.after);
}
#[test]
fn typed_reasons() {
    let r = created(vec![jql("labels = a"), comment("x")]);
    let change = |p: &str, v: Value| {
        let mut b = r.clone();
        let (parent, key) = p.rsplit_once('/').unwrap();
        b.pointer_mut(parent).unwrap()[key] = v;
        b
    };
    assert_eq!(reason(&r, &change("/trigger/value/eventKey", json!("other"))), Reason::TriggerChanged);
    assert_eq!(reason(&r, &change("/trigger/connectionId", json!("c"))), Reason::TriggerChanged);
    assert_eq!(reason(&r, &change("/canOtherRuleTrigger", json!(true))), Reason::ScopeChanged);
    assert_eq!(reason(&r, &change("/actor", json!({"type": "ACCOUNT_ID", "value": "z"}))), Reason::ScopeChanged);
    assert_eq!(reason(&r, &change("/components/1/schemaVersion", json!(7))), Reason::UnsupportedValue);
    assert_eq!(reason(&r, &change("/components/1/component", json!("HOLOGRAM"))), Reason::UnsupportedComponent);
    assert!(verify(&r, &change("/name", json!("Another name")), false).proven());
    let many: Vec<Value> = (0..20).map(|i| iff(vec![path(vec![jql(&format!("labels = l{i}"))], vec![comment("x")])])).collect();
    let big = created(many);
    assert_eq!(reason(&big, &big), Reason::TooManyCases);
    let Verdict::Unknown { reason, .. } = verify_within(&big, &big, Ctx::default(), 100) else { panic!() };
    assert_eq!(reason, Reason::OutOfBudget);
}
#[test]
fn the_name_matters_when_the_rule_prints_it() {
    let r = created(vec![act("jira.issue.comment", json!({"comment": "by {{rule.name}}"}))]);
    let mut b = r.clone();
    b["name"] = json!("Another name");
    assert_eq!(reason(&r, &b), Reason::ScopeChanged);
}
#[test]
fn another_connection_is_a_visible_difference() {
    let r = created(vec![webhook()]);
    let mut b = r.clone();
    b["components"][0]["connectionId"] = json!("c-2");
    let Verdict::Refuted { witness } = verify(&r, &b, false) else { panic!() };
    assert_ne!(witness.before, witness.after);
}
#[test]
fn a_changed_variable_is_shown() {
    let c = act("jira.issue.comment", json!({"comment": "{{v}}"}));
    let a = created(vec![var("v", "1"), c.clone()]);
    let Verdict::Refuted { witness } = verify(&a, &with(&a, vec![var("v", "2"), c]), false) else { panic!() };
    assert_eq!(witness.before[0], "Set variable v to \"1\"");
    assert_eq!(witness.after[0], "Set variable v to \"2\"");
}
#[test]
fn assumptions_travel_with_the_proof() {
    let (x, y, m) = (jql("project = A"), jql("labels = x"), comment("m"));
    let of = |a: &Value, b: &Value| match verify(a, b, false) {
        Verdict::Proven { assumptions, .. } => assumptions,
        v => panic!("{v:?}"),
    };
    let a = created(vec![x.clone(), y.clone(), m.clone()]);
    assert_eq!(of(&a, &a), Vec::<&str>::new());
    assert_eq!(of(&a, &with(&a, vec![jql("(project = A) AND (labels = x)"), m.clone()])), [NO_EDIT]);
    let mut lifted = with(&a, vec![y.clone(), m.clone()]);
    lifted["trigger"]["conditions"] = json!([x]);
    assert_eq!(of(&a, &lifted), [TRIGGER_DATA]);
    let b = created(vec![branch("project = P", vec![y, m.clone()])]);
    assert_eq!(of(&b, &with(&b, vec![branch("(project = P) AND (labels = x)", vec![m])])), [BRANCH_ITEMS]);
}
/// `{"type": "ID", "value": "1"}` may be the priority called High, and the field called Team may be customfield_10080.
#[test]
fn a_value_named_in_another_way_is_unknown() {
    let set = |field: (&str, &str), value: (&str, &str)| {
        let mut e = edit(&[(field.1, value.0, value.1)], true);
        e["value"]["operations"][0]["field"]["type"] = json!(field.0);
        e["value"]["operations"][0]["fieldType"] = json!("select");
        created(vec![e, jql("labels = a"), comment("x")])
    };
    let a = set(("ID", "priority"), ("NAME", "High"));
    assert_eq!(reason(&a, &set(("ID", "priority"), ("ID", "1"))), Reason::UnsupportedValue);
    assert_eq!(reason(&a, &set(("NAME", "Priority"), ("NAME", "High"))), Reason::UnsupportedValue);
    let to = |ns: &str, v: &str| {
        let mut t = transition(v);
        t["value"]["destinationStatus"]["type"] = json!(ns);
        created(vec![t])
    };
    assert_eq!(reason(&to("NAME", "Done"), &to("ID", "3")), Reason::UnsupportedValue);
    // named in the same way, or with another real change next to it: still a counterexample
    for b in [set(("ID", "priority"), ("NAME", "Low")), set(("ID", "status"), ("NAME", "High")), set(("NAME", "Priority"), ("NAME", "Low"))]
    {
        assert_eq!(verify(&a, &b, false).name(), "REFUTED");
    }
    assert_eq!(verify(&to("NAME", "Done"), &to("NAME", "Open"), false).name(), "REFUTED");
    // the same edit twice, one of them renamed
    let twice = |ns, v| created(vec![edit(&[("priority", "NAME", "High")], true), comment("x"), edit(&[("priority", ns, v)], true)]);
    assert_eq!(reason(&twice("NAME", "High"), &twice("ID", "1")), Reason::UnsupportedValue);
    assert_eq!(reason(&twice("ID", "1"), &twice("NAME", "High")), Reason::UnsupportedValue);
    // conditions on fields that may hold several values are compared as text
    let when = |ns: &str, v: &str| created(vec![field("components", "EQUALS", ns, v), comment("x")]);
    assert_eq!(reason(&when("NAME", "API"), &when("ID", "10000")), Reason::UnsupportedValue);
    assert_eq!(verify(&when("NAME", "API"), &when("NAME", "Web"), false).name(), "REFUTED");
    let mut b = set(("ID", "priority"), ("ID", "1"));
    b["components"].as_array_mut().unwrap().pop();
    assert_eq!(verify(&a, &b, false).name(), "REFUTED");
}

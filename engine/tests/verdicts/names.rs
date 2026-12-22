//! The same value named in another way.
use crate::common::*;
use crate::helpers::*;
use engine::{exec::Reason, verify::*};
use serde_json::{json, Value};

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

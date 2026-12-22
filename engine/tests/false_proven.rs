//! Every pair here differs in something that Jira could act on. `proven` would be a lie.
mod common;
use common::*;
use engine::verify::verify;
use serde_json::{json, Value};

fn ok(a: &Value, b: &Value) -> bool {
    verify(a, b, false).proven()
}
fn edit_at(r: &Value, ptr: &str, v: Value) -> Value {
    let mut r = r.clone();
    let (parent, key) = ptr.rsplit_once('/').unwrap();
    r.pointer_mut(parent).unwrap()[key] = v;
    r
}
/// The rule equals itself and stops being equal when the value at `ptr` changes.
#[track_caller]
fn differs(r: &Value, ptr: &str, v: Value) {
    assert!(ok(r, r), "not even equal to itself");
    assert!(!ok(r, &edit_at(r, ptr, v)), "change at {ptr} was ignored");
}
fn sample() -> Value {
    created(vec![
        field("priority", "EQUALS", "NAME", "High"),
        iff(vec![path(vec![jql("labels = a")], vec![edit(&[("duedate", "ID", "2")], false)])]),
        branch("project = P", vec![comment("x")]),
    ])
}
#[test]
fn connection_and_schema_version() {
    let r = sample();
    for n in [
        "/trigger",
        "/components/0",
        "/components/1",
        "/components/1/children/0",
        "/components/1/children/0/children/0",
        "/components/2",
        "/components/2/children/0",
    ] {
        differs(&r, &format!("{n}/connectionId"), json!("other"));
        differs(&r, &format!("{n}/schemaVersion"), json!(99));
        differs(&r, &format!("{n}/someFutureKey"), json!({"on": true}));
    }
}
#[test]
fn values_nobody_read_before() {
    let r = sample();
    differs(&r, "/components/0/value/selectedFieldType", json!("other"));
    differs(&r, "/components/0/value/newFlag", json!(true));
    differs(&r, "/components/0/value/selectedField/newFlag", json!(true));
    differs(&r, "/components/0/value/compareValue/multiValue", json!(true));
    differs(&r, "/components/0/value/compareValue/newFlag", json!(1));
    differs(&r, "/components/1/value/newFlag", json!(1));
    differs(&r, "/components/1/children/0/value/newFlag", json!(1));
    differs(&r, "/components/1/children/0/children/0/value/operations/0/fieldType", json!("other"));
    differs(&r, "/components/1/children/0/children/0/value/operations/0/newFlag", json!(1));
    differs(&r, "/components/1/children/0/children/0/value/operations/0/field/newFlag", json!(1));
    differs(&created(vec![cmp("{{a}}", "EQUALS", "1"), comment("x")]), "/components/0/value/newFlag", json!(1));
    differs(&created(vec![refetch(), comment("x")]), "/components/0/value/delayMs", json!(5000));
    differs(&r, "/trigger/children", json!([comment("hidden")]));
}
#[test]
fn spaces_inside_jql_quotes_matter() {
    let m = comment("x");
    let a = created(vec![jql("summary ~ \"a  b\""), m.clone()]);
    assert!(!ok(&a, &with(&a, vec![jql("summary ~ \"a b\""), m.clone()])));
    assert!(ok(&a, &with(&a, vec![jql("summary   ~  \"a  b\""), m])), "spaces outside quotes do not");
}
#[test]
fn empty_inside_a_jql_list_is_not_a_name() {
    let (c, d, m) = (jql("priority in (High, EMPTY)"), jql("priority is not EMPTY"), comment("x"));
    let a = created(vec![c.clone(), d, m.clone()]);
    assert!(!ok(&a, &with(&a, vec![c, m])));
}
#[test]
fn a_field_with_many_values_can_match_twice() {
    // components ONE_OF [1] and components ONE_OF [2] can both hold: the order of the paths matters
    let (x, y) = (field("components", "ONE_OF", "ID", "[\"1\"]"), field("components", "ONE_OF", "ID", "[\"2\"]"));
    let (p, q) = (path(vec![x], vec![comment("1")]), path(vec![y], vec![comment("2")]));
    let a = created(vec![iff(vec![p.clone(), q.clone()])]);
    assert!(!ok(&a, &with(&a, vec![iff(vec![q, p])])));
}
#[test]
fn fixed_smart_value_with_live_argument() {
    // starts with `changelog`, but also reads the priority, which the web request may have changed
    let (c, w, m) = (cmp("{{changelog.status.concat(issue.priority.name)}}", "EQUALS", "x"), webhook(), comment("x"));
    let a = created(vec![c.clone(), w.clone(), again(&c), m.clone()]);
    assert!(!ok(&a, &with(&a, vec![c, w, m])));
}
#[test]
fn white_space_in_a_pattern_matters() {
    let (a, b) = (created(vec![cmp("{{x}}", "REGEX_CONTAINS", " a"), comment("x")]), "/components/0/value/second");
    differs(&a, b, json!("a"));
}
#[test]
fn numbers_written_twice_are_not_decided() {
    let r = created(vec![cmp("1", "EQUALS", "1.0"), comment("x")]);
    differs(&r, "/components/0/value/second", json!("2"));
}
#[test]
fn unknown_match_type_is_not_all() {
    let mut r = created(vec![iff(vec![path(vec![jql("labels = a")], vec![comment("x")])])]);
    let p = "/components/0/children/0/value/conditionMatchType";
    differs(&r.clone(), p, json!("NONE"));
    *r.pointer_mut(p).unwrap() = json!("NONE");
    assert!(!ok(&r, &r));
}
#[test]
fn a_variable_may_shadow_a_fixed_root() {
    let (x, y) = (var("changelog", "1"), var("changelog", "2"));
    let c = cmp("{{changelog}}", "EQUALS", "1");
    let a = created(vec![x, c.clone(), comment("x")]);
    assert!(!ok(&a, &with(&a, vec![y, c, comment("x")])));
}
#[test]
fn big_numbers_are_not_rounded() {
    let r = |n: &str| -> Value {
        let mut v = created(vec![comment("x")]);
        v["components"][0]["value"] = serde_json::from_str(&format!("{{\"id\": {n}}}")).unwrap();
        v
    };
    let a = r("123456789012345678901");
    let mut b = r("123456789012345678902");
    b["trigger"] = a["trigger"].clone();
    assert!(!ok(&a, &b));
}

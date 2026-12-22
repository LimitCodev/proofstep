//! Pairs that Jira may run differently: `resolution = Unresolved`, COPY values, project aliases, index lag, nesting.
mod common;
use common::*;
use engine::{rewrite::*, verify::*};
use serde_json::{json, Value};

#[track_caller]
fn not_proven(a: &Value, b: &Value) {
    let r = verify(a, b, false);
    assert!(!r.proven(), "{r:?}")
}
#[track_caller]
fn proven(a: &Value, b: &Value) {
    let r = verify(a, b, false);
    assert!(r.proven(), "{r:?}")
}
/// `conds` + a comment, against the same rule without the second condition.
fn drop_second(c: Value, d: Value) -> (Value, Value) {
    let m = comment("x");
    let a = created(vec![c.clone(), d, m.clone()]);
    let b = with(&a, vec![c, m]);
    (a, b)
}
fn copy_status() -> Value {
    act(
        "jira.issue.transition",
        json!({"operations": [], "advancedFields": null, "destinationStatus": {"type": "COPY", "value": "trigger"}}),
    )
}
fn related(kind: &str, k: Vec<Value>) -> Value {
    let mut b = branch("", k);
    b["value"]["relatedType"] = json!(kind);
    b
}
fn set(v: &Value, ptr: &str, x: Value) -> Value {
    let mut v = v.clone();
    let (p, k) = ptr.rsplit_once('/').unwrap();
    v.pointer_mut(p).unwrap()[k] = x;
    v
}

#[test]
fn p1_unresolved_is_empty() {
    let (a, b) = drop_second(jql("resolution = Unresolved"), jql("resolution != \"Won't Do\""));
    not_proven(&a, &b);
    assert!(optimize(&a, Profile::Strict).unwrap().applied.iter().all(|x| x.rewrite != DROP));
    let (a, b) = drop_second(jql("resolution = Unresolved"), jql("resolution is not EMPTY"));
    not_proven(&a, &b);
    let (a, b) = drop_second(jql("resolution in (Unresolved, Fixed)"), jql("resolution != Done"));
    not_proven(&a, &b);
    let (a, b) = drop_second(field("resolution", "EQUALS", "NAME", "Unresolved"), field("resolution", "NOT_EQUAL", "NAME", "Done"));
    not_proven(&a, &b);
    let a = created(vec![jql("resolution = Unresolved"), comment("x")]);
    proven(&a, &set(&a, "/components/0/value", json!("resolution is EMPTY")));
}
#[test]
fn c2_envelope_is_part_of_the_effect() {
    let a = created(vec![webhook(), branch("project = P", vec![comment("x")])]);
    let a = set(&a, "/components/0/connectionId", json!("c1"));
    for p in ["/components/0", "/components/1", "/components/1/children/0", "/trigger"] {
        for (k, v) in [("connectionId", json!("c2")), ("schemaVersion", json!(9)), ("disabled", json!(true))] {
            not_proven(&a, &set(&a, &format!("{p}/{k}"), v))
        }
    }
}
#[test]
fn p2_copy_reads_the_item() {
    let (t, r, b) = (transition("Done"), refetch(), related("subtasks", vec![copy_status()]));
    let a = created(vec![t.clone(), r, b.clone()]);
    let v = verify(&a, &with(&a, vec![t, b]), false);
    assert!(matches!(v, Verdict::Unknown { .. }), "Jira may or may not show the new status: {v:?}");
}
#[test]
fn p2_actions_that_read_the_item_by_themselves() {
    let (t, r, c) = (transition("Done"), refetch(), act("jira.issue.clone", json!({})));
    let a = created(vec![t.clone(), r, c.clone()]);
    not_proven(&a, &with(&a, vec![t, c]));
    let (e, r, b) = (edit(&[("parent", "ID", "7")], false), refetch(), related("parent", vec![comment("x")]));
    let a = created(vec![e.clone(), r, b.clone()]);
    not_proven(&a, &with(&a, vec![e, b]));
    let (e, c) = (edit(&[("priority", "NAME", "High")], false), comment("{{webhookData.x.concat(issue.priority.name)}}"));
    let r = refetch();
    let a = created(vec![e.clone(), r, c.clone()]);
    not_proven(&a, &with(&a, vec![e, c]));
}
#[test]
fn p3_project_key_and_name() {
    let (a, b) = drop_second(jql("project = LUM"), jql("project != \"Lumbra Freight\""));
    assert!(matches!(verify(&a, &b, false), Verdict::Unknown { .. }));
    let (a, b) = drop_second(field("project", "EQUALS", "NAME", "LUM"), field("project", "NOT_EQUAL", "NAME", "Lumbra Freight"));
    not_proven(&a, &b);
    let (a, b) = drop_second(jql("statusCategory = Done"), jql("statusCategory != complete"));
    not_proven(&a, &b);
    let (a, b) = drop_second(jql("project = LUM"), jql("project in (LUM, OPS)"));
    proven(&a, &b);
    let (a, b) = drop_second(jql("statusCategory = Done"), jql("statusCategory != \"To Do\""));
    proven(&a, &b);
}
#[test]
fn p4_merging_edits_needs_the_whole_export() {
    let a = created(vec![edit(&[("priority", "ID", "1")], false), edit(&[("duedate", "ID", "2")], false)]);
    assert!(optimize(&a, Profile::Strict).unwrap().applied.is_empty());
}
#[test]
fn b1_blocks_with_several_conditions_stay() {
    let (c, d, e, m) = (
        field("status", "EQUALS", "NAME", "Open"),
        field("priority", "EQUALS", "NAME", "High"),
        cmp("{{issue.a}}", "EQUALS", "u"),
        comment("x"),
    );
    let a = created(vec![iff(vec![path(vec![c.clone(), d.clone(), e.clone()], vec![m.clone()])])]); // 6 steps, or 4 if the block is billed once; unwrapped: 5
    let r = optimize(&a, Profile::Strict).unwrap();
    assert!(r.applied.is_empty(), "{:?}", r.applied);
    assert!(r.skipped.iter().any(|x| x.rewrite == FLATTEN));
    let v = verify(&a, &with(&a, vec![c, d, e, m]), false);
    assert!(matches!(v, Verdict::Proven { never_costs_more: false, .. }), "same behaviour, but maybe dearer: {v:?}");
}
#[test]
fn smart_values_inside_quotes_are_not_literals() {
    let (a, b) = drop_second(jql("status = \"{{a}}\""), jql("status != \"{{b}}\""));
    not_proven(&a, &b)
}
#[test]
fn white_space_inside_quotes_counts() {
    let a = created(vec![jql("labels = \"a  b\""), comment("x")]);
    not_proven(&a, &set(&a, "/components/0/value", json!("labels = \"a b\"")))
}
#[test]
fn constants_that_jira_may_call_equal() {
    let (c, m) = (cmp("1", "EQUALS", "1.0"), comment("x"));
    let a = created(vec![comment("first"), c, m]);
    not_proven(&a, &with(&a, vec![a["components"][0].clone()]))
}
#[test]
fn fields_with_several_values() {
    let (a, b) = drop_second(field("labels", "EQUALS", "NAME", "a"), field("labels", "NOT_EQUAL", "NAME", "b"));
    not_proven(&a, &b);
    let f = |op, v| {
        let mut n = field("customfield_1", op, "ID", v);
        n["value"]["selectedFieldType"] = json!("com.atlassian.jira.plugin.system.customfieldtypes:multiselect");
        n
    };
    let (a, b) = drop_second(f("EQUALS", "1"), f("NOT_EQUAL", "2"));
    not_proven(&a, &b);
}
#[test]
fn pointers_and_children_must_agree_with_nesting() {
    let a = created(vec![jql("labels = a"), comment("x")]);
    let mut b = a.clone();
    b["components"][1]["parentId"] = a["components"][0]["id"].clone();
    not_proven(&a, &b);
    let mut b = a.clone();
    b["trigger"]["children"] = json!([comment("y")]);
    not_proven(&a, &b);
}
#[test]
fn lifting_what_was_never_seen_in_a_trigger() {
    let (c, m) = (cmp("{{issue.x}}", "EQUALS", "1"), comment("x"));
    let a = created(vec![c.clone(), m.clone()]);
    let mut b = with(&a, vec![m]);
    b["trigger"]["conditions"] = json!([c]);
    not_proven(&a, &b);
}
#[test]
fn branch_pushdown_after_an_action() {
    let (w, m) = (transition("Done"), comment("x"));
    let a = created(vec![w.clone(), branch("project = P", vec![jql("labels = a"), m.clone()])]);
    let mut b = a["components"][1].clone();
    b["value"]["jql"] = json!("(project = P) AND (labels = a)");
    b["children"] = json!([m]);
    not_proven(&a, &with(&a, vec![w, b]));
}
#[test]
fn numbers_beyond_f64() {
    let f = |n: &str| {
        serde_json::from_str::<Value>(&format!(r#"{{"id":1,"trigger":{{"component":"TRIGGER","type":"t","value":{{}}}},"components":[{{"component":"ACTION","type":"x","value":{{"n":{n}}}}}]}}"#)).unwrap()
    };
    not_proven(&f("123456789012345678901"), &f("123456789012345678902"));
}
/// Walks every key of a rule, changes its value and expects anything but `Proven`.
#[test]
fn no_key_is_ignored() {
    fn walk(v: &Value, p: String, out: &mut Vec<String>) {
        match v {
            Value::Object(o) => {
                for (k, x) in o {
                    walk(x, format!("{p}/{k}"), out)
                }
            }
            Value::Array(a) => {
                for (i, x) in a.iter().enumerate() {
                    walk(x, format!("{p}/{i}"), out)
                }
            }
            _ => {}
        }
        out.push(p)
    }
    let mut wait = refetch();
    wait["value"] = json!({"delayMs": 5});
    let r = created(vec![
        field("status", "EQUALS", "NAME", "Open"),
        cmp("{{issue.a}}", "EQUALS", "u"),
        edit(&[("priority", "NAME", "High")], false),
        wait,
        iff(vec![path(vec![jql("labels = q")], vec![webhook()]), path(vec![], vec![log("else")])]),
        branch("project = P", vec![field("issuetype", "ONE_OF", "ID", "[\"1\",\"2\"]"), copy_status()]),
    ]);
    proven(&r, &r);
    let mut keys = vec![];
    for top in ["trigger", "components"] {
        walk(&r[top], format!("/{top}"), &mut keys)
    }
    let mut left = vec![];
    for k in keys.iter().filter(|k| !k.ends_with("/id")) {
        let x = r.pointer(k).unwrap();
        let y = match x {
            Value::String(s) => json!(format!("{s}X")),
            Value::Bool(b) => json!(!b),
            Value::Number(_) => json!(987),
            Value::Null => json!("new"),
            Value::Object(o) => {
                let mut o = o.clone();
                o.insert("unknownKey".into(), json!(1));
                Value::Object(o)
            }
            Value::Array(a) => {
                let mut a = a.clone();
                a.push(json!("new"));
                json!(a)
            }
        };
        let mut q = r.clone();
        *q.pointer_mut(k).unwrap() = y;
        if verify(&r, &q, false).proven() {
            left.push(k)
        }
    }
    assert!(left.is_empty(), "still ignored: {left:#?}");
}

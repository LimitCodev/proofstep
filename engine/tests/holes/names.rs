//! Names, quotes and several values.
use crate::common::*;
use crate::helpers::*;
use engine::{rewrite::*, verify::*};
use serde_json::json;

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
fn escapes_we_do_not_decode_are_never_read_as_letters() {
    for (a, b) in [(r#"project = "\u0041BC""#, r#"project = "u0041BC""#), (r#"summary ~ "a\nb""#, r#"summary ~ "anb""#)] {
        not_proven(&created(vec![jql(a), comment("x")]), &created(vec![jql(b), comment("x")]));
    }
    let same = created(vec![jql(r#"summary ~ "a\nb""#), comment("x")]);
    proven(&same, &same);
}

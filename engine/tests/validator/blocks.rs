//! If blocks, branches and JQL.
use crate::common::*;
use crate::helpers::*;
use engine::{rewrite::*, verify::*};

#[test]
fn unwrap_if_in_the_middle() {
    let c = jql("labels = x");
    let (m, n) = (comment("in"), comment("after"));
    let a = created(vec![iff(vec![path(vec![c.clone()], vec![m.clone()])]), n.clone()]);
    refuted(&a, &with(&a, vec![c, m, n]));
}

#[test]
fn ok_unwrap_last_if() {
    let c = jql("labels = x");
    let m = comment("in");
    let a = created(vec![iff(vec![path(vec![c.clone()], vec![m.clone()])])]);
    proven(&a, &with(&a, vec![c, m]))
}

#[test]
fn unwrap_inside_a_path_depends_on_unknown_stop_semantics() {
    // inner `if` is last in its path, but the outer container is followed by an action:
    // if a false inline condition stops the whole rule, "after" is lost.
    let (o, c, m, n) = (jql("labels = o"), jql("labels = x"), comment("in"), comment("after"));
    let a = created(vec![iff(vec![path(vec![o.clone()], vec![iff(vec![path(vec![c.clone()], vec![m.clone()])])])]), n.clone()]);
    refuted(&a, &with(&a, vec![iff(vec![path(vec![o], vec![c, m])]), n]));
}

#[test]
fn else_if_exhausted() {
    let (x, y) = (cmp("{{issue.a}}", "EQUALS", "u"), cmp("{{issue.a}}", "NOT_EQUALS", "u"));
    let (m, n) = (comment("1"), comment("2"));
    let a = created(vec![iff(vec![path(vec![x.clone()], vec![m.clone()]), path(vec![y], vec![n.clone()])])]);
    proven(&a, &with(&a, vec![iff(vec![path(vec![x.clone()], vec![m.clone()]), path(vec![], vec![n.clone()])])]));
    let z = cmp("{{issue.a}}", "EQUALS", "w");
    let b = with(&a, vec![iff(vec![path(vec![x.clone()], vec![m.clone()]), path(vec![z], vec![n.clone()])])]);
    refuted(&b, &with(&a, vec![iff(vec![path(vec![x], vec![m]), path(vec![], vec![n])])]));
}

#[test]
fn jql_not_equal_drops_empty() {
    // issue-fields `priority NOT_EQUAL 1` is not JQL `priority != 1` when priority is empty
    let a = created(vec![field("priority", "NOT_EQUAL", "ID", "1"), comment("x")]);
    let mut b = a.clone();
    b["components"][0] = {
        let mut n = jql("priority != 1");
        n["id"] = a["components"][0]["id"].clone();
        n
    };
    assert!(!verify(&a, &b, true).proven());
    let a = created(vec![field("status", "NOT_EQUAL", "ID", "1"), comment("x")]);
    let mut b = a.clone();
    b["components"][0] = jql("status != 1");
    assert!(verify(&a, &b, true).proven());
    assert!(!verify(&a, &b, false).proven(), "strict profile must not trust the index");
}

#[test]
fn jql_precedence() {
    let (c, d, m) = (jql("labels = a OR labels = b"), jql("labels = c"), comment("x"));
    let a = created(vec![c, d, m.clone()]);
    refuted(&a, &with(&a, vec![jql("labels = a OR labels = b AND labels = c"), m.clone()]));
    proven(&a, &with(&a, vec![jql("(labels = a OR labels = b) AND (labels = c)"), m]));
}

#[test]
fn branch_pushdown() {
    let (c, m) = (jql("labels = a"), comment("x"));
    let a = created(vec![branch("project = P", vec![c.clone(), m.clone()])]);
    proven(&a, &with(&a, vec![branch("(project = P) AND (labels = a)", vec![m.clone()])]));
    refuted(&a, &with(&a, vec![branch("project = P", vec![m.clone()])]));
    refuted(&a, &with(&a, vec![branch("(project = Q) AND (labels = a)", vec![m])]));
    let b = with(&a, vec![webhook(), a["components"][0].clone()]);
    let r = optimize(&b, Profile::Strict).unwrap();
    assert!(r.applied.is_empty());
    assert!(r.skipped.iter().any(|x| x.rewrite == PUSH));
}

#[test]
fn hoisting_a_condition_out_of_a_branch_is_not_free() {
    let (c, m, n) = (cmp("{{issue.a}}", "EQUALS", "1"), comment("x"), comment("after"));
    let a = created(vec![branch("project = P", vec![c.clone(), m.clone()]), n.clone()]);
    refuted(&a, &with(&a, vec![c, branch("project = P", vec![m]), n]));
}

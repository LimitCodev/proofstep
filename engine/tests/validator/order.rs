//! Steps moved, repeated or renamed.
use crate::common::*;
use crate::helpers::*;
use engine::verify::*;

/// The demo: moving a condition in front of the edit that writes the field it reads.
#[test]
fn cheat_condition_before_edit() {
    let (e, c, m) = (edit(&[("priority", "NAME", "High")], false), field("priority", "EQUALS", "NAME", "High"), comment("escalated"));
    let a = created(vec![e.clone(), c.clone(), m.clone()]);
    let b = with(&a, vec![c, e, m]);
    let r = v(&a, &b);
    let Verdict::Refuted { witness } = r else { panic!("{r:?}") };
    assert_eq!(witness.given.len(), 1, "minimal state: {witness:?}");
    println!("{}", serde_json::to_string_pretty(&witness).unwrap());
}

#[test]
fn cheat_condition_before_transition() {
    let (t, c, m) = (transition("Done"), field("status", "EQUALS", "NAME", "Done"), comment("x"));
    let a = created(vec![t.clone(), c.clone(), m.clone()]);
    refuted(&a, &with(&a, vec![c, t, m]));
}

#[test]
fn duplicate_after_an_action_is_a_race_guard() {
    let (c, w, m) = (field("status", "EQUALS", "NAME", "Open"), webhook(), comment("x"));
    let a = created(vec![c.clone(), w.clone(), again(&c), m.clone()]);
    unproven(&a, &with(&a, vec![c, w, m]));
}

#[test]
fn duplicate_after_refetch_is_a_race_guard() {
    let (c, w, m) = (field("status", "EQUALS", "NAME", "Open"), refetch(), comment("x"));
    let a = created(vec![c.clone(), w.clone(), again(&c), m.clone()]);
    unproven(&a, &with(&a, vec![c, w, m]));
}

#[test]
fn ok_adjacent_duplicate() {
    let c = field("status", "EQUALS", "NAME", "Open");
    let m = comment("x");
    let a = created(vec![c.clone(), again(&c), m.clone()]);
    proven(&a, &with(&a, vec![c, m]))
}

#[test]
fn ok_implied() {
    let (c, d, m) = (field("status", "EQUALS", "NAME", "Open"), field("status", "NOT_EQUAL", "NAME", "Done"), comment("x"));
    let a = created(vec![c.clone(), d.clone(), m.clone()]);
    proven(&a, &with(&a, vec![c, m.clone()]));
    refuted(&a, &with(&a, vec![d, m]));
}

#[test]
fn name_and_id_are_not_assumed_different() {
    // status = "Done" (name) and status = 10001 (id) may be the same status: neither implies nor excludes the other
    let (c, d, m) = (field("status", "EQUALS", "NAME", "Done"), field("status", "NOT_EQUAL", "ID", "10001"), comment("x"));
    let a = created(vec![c.clone(), d, m.clone()]);
    assert!(!v(&a, &with(&a, vec![c, m])).proven());
}

#[test]
fn literals_that_differ_in_case_are_not_decided() {
    let (c, d, m) = (cmp("{{issue.x}}", "EQUALS", "Done"), cmp("{{issue.x}}", "NOT_EQUALS", "done"), comment("x"));
    let a = created(vec![c.clone(), d, m.clone()]);
    unproven(&a, &with(&a, vec![c, m]));
}

#[test]
fn numeric_spelling_is_not_decided() {
    let (c, d, m) = (cmp("{{issue.x}}", "EQUALS", "1"), cmp("{{issue.x}}", "NOT_EQUALS", "1.0"), comment("x"));
    let a = created(vec![c.clone(), d, m.clone()]);
    unproven(&a, &with(&a, vec![c, m]));
}

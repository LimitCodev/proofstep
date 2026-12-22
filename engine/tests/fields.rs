//! Differential test, key by key: whatever changes in a component, the answer is never `proven` unless the key is on
//! the list below. And a refutation always shows two different runs.
mod common;
use common::*;
use engine::{mutate, verify::*};
use serde_json::json;

/// Where a node sits and how the editor saved it. `parentId` is checked against the nesting instead of being compared.
const PLUMBING: [&str; 5] = [" .id", " .checksum", " .optimisedIds", " .newComponent", " .optimisedIds[]"];
/// Deleting these leaves the default: one condition per path (ALL = ANY) and `multiValue: false`.
const DEFAULTS: [&str; 4] =
    [".value.conditionMatchType", "jira.condition.if.block | .value", ".multiValue", "jira.issue.refresh.issue | .value"];

#[test]
fn no_key_is_ignored() {
    let mut wait = refetch();
    wait["value"] = json!({"delayMs": 5});
    let mut r = created(vec![
        field("status", "EQUALS", "NAME", "Open"),
        empty("duedate", "NOT_EMPTY"),
        cmp("{{issue.a}}", "EQUALS", "u"),
        edit(&[("priority", "NAME", "High")], false),
        wait,
        var("v", "{{issue.b}}"),
        iff(vec![path(vec![jql("labels = q")], vec![webhook()]), path(vec![], vec![log("else {{v}}")])]),
        branch("project = P", vec![field("issuetype", "ONE_OF", "ID", "[\"1\",\"2\"]"), transition("Done")]),
        rovo(),
    ]);
    r["trigger"]["conditions"] = json!([jql("project = A")]);
    r["components"][3]["connectionId"] = json!("c1");
    r["components"][3]["checksum"] = json!("abc");
    assert!(verify(&r, &r, false).proven());
    let (mut left, mut n) = (vec![], 0);
    for m in mutate::fields(&r) {
        n += 1;
        match verify(&r, &m.rule, false) {
            Verdict::Proven { .. } => {
                let inner = m.site.split('|').nth(1).unwrap_or("");
                let allowed = PLUMBING.contains(&inner) || (m.op == "delete-key" && DEFAULTS.iter().any(|d| m.site.ends_with(d)));
                if !allowed {
                    left.push(format!("{} {}", m.op, m.site))
                }
            }
            Verdict::Refuted { witness: w } => assert_ne!(w.before, w.after, "{} {}", m.op, m.site),
            _ => {}
        }
    }
    assert!(left.is_empty(), "of {n} changes, ignored: {left:#?}");
}

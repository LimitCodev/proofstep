//! jql/tests.rs - what is understood, and what stays as raw text.
use super::*;
#[test]
fn values_and_raw() {
    assert_eq!(parse("type = 10001"), Jql::Val { field: "issuetype".into(), ns: "ID", lits: vec!["10001".into()], neg: false });
    assert!(matches!(parse("labels = x"), Jql::Raw(_)));
    assert!(matches!(parse("status changed to Done"), Jql::Raw(_)));
    assert!(matches!(parse("NOT status = Done"), Jql::Raw(_)));
    assert!(matches!(parse("project = A AND (status = X OR labels is empty)"), Jql::And(_)));
    assert!(matches!(parse("key = {{issue.key}}"), Jql::Raw(_)));
    assert!(!composable("project = A ORDER BY created"));
    assert!(!composable("a = b) OR (c = d"));
    assert!(composable("summary ~ \"x (y\" AND created > startOfDay(\"+8h\")"));
    assert!(wrappable("id in ({{a|0}},{{b|0}})"));
    assert!(!wrappable("a = 1) or (b = 2"));
}

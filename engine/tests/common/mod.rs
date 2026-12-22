#![allow(dead_code)]
//! Tiny builders. All rules here are invented for the tests.
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};
static N: AtomicU32 = AtomicU32::new(1);
fn node(component: &str, ty: &str, value: Value, conditions: Vec<Value>, children: Vec<Value>) -> Value {
    json!({"id": N.fetch_add(1, Relaxed).to_string(), "component": component, "parentId": null, "conditionParentId": null, "schemaVersion": 1, "type": ty, "value": value, "children": children, "conditions": conditions})
}
pub fn rule(t: &str, tv: Value, tc: Vec<Value>, comps: Vec<Value>) -> Value {
    json!({"id": 1, "name": "test", "state": "ENABLED", "canOtherRuleTrigger": false, "trigger": node("TRIGGER", t, tv, tc, vec![]), "components": comps, "futureField": {"kept": [1, 2.50, null]}})
}
pub fn created(comps: Vec<Value>) -> Value {
    rule("jira.issue.event.trigger:created", json!({"eventKey": "jira:issue_created"}), vec![], comps)
}
pub fn jql(s: &str) -> Value {
    node("CONDITION", "jira.jql.condition", json!(s), vec![], vec![])
}
pub fn field(f: &str, op: &str, ns: &str, v: &str) -> Value {
    node(
        "CONDITION",
        "jira.issue.condition",
        json!({"selectedField": {"type": "ID", "value": f}, "selectedFieldType": f, "comparison": op, "compareValue": {"type": ns, "modifier": null, "value": v, "multiValue": op == "ONE_OF", "source": null}}),
        vec![],
        vec![],
    )
}
pub fn empty(f: &str, op: &str) -> Value {
    node(
        "CONDITION",
        "jira.issue.condition",
        json!({"selectedField": {"type": "ID", "value": f}, "selectedFieldType": f, "comparison": op, "compareValue": null}),
        vec![],
        vec![],
    )
}
pub fn cmp(a: &str, op: &str, b: &str) -> Value {
    node("CONDITION", "jira.comparator.condition", json!({"first": a, "second": b, "operator": op}), vec![], vec![])
}
pub fn act(ty: &str, v: Value) -> Value {
    node("ACTION", ty, v, vec![], vec![])
}
pub fn comment(s: &str) -> Value {
    act("jira.issue.comment", json!({"comment": s}))
}
pub fn log(s: &str) -> Value {
    act("codebarrel.action.log", json!(s))
}
pub fn webhook() -> Value {
    act("jira.issue.outgoing.webhook", json!({"url": "https://example.invalid/hook"}))
}
pub fn refetch() -> Value {
    act("jira.issue.refresh.issue", json!({"delayMs": null}))
}
pub fn var(n: &str, v: &str) -> Value {
    act("jira.create.variable", json!({"name": {"type": "FREE", "value": n}, "query": {"type": "SMART", "value": v}}))
}
pub fn rovo() -> Value {
    act("rovo.invoke-agent.action", json!({"agentInstruction": "x"}))
}
pub fn edit(ops: &[(&str, &str, &str)], notify: bool) -> Value {
    act(
        "jira.issue.edit",
        json!({"operations": ops.iter().map(|(f, ns, v)| json!({"field": {"type": "ID", "value": f}, "fieldType": f, "type": "SET", "value": {"type": ns, "value": v}})).collect::<Vec<_>>(), "advancedFields": null, "sendNotifications": notify}),
    )
}
pub fn transition(s: &str) -> Value {
    act(
        "jira.issue.transition",
        json!({"operations": [], "advancedFields": null, "sendNotifications": false, "destinationStatus": {"type": "NAME", "value": s}}),
    )
}
pub fn path(c: Vec<Value>, k: Vec<Value>) -> Value {
    node("CONDITION_BLOCK", "jira.condition.if.block", json!({"conditionMatchType": "ALL"}), c, k)
}
pub fn iff(p: Vec<Value>) -> Value {
    node("CONDITION", "jira.condition.container.block", json!({}), vec![], p)
}
pub fn branch(j: &str, k: Vec<Value>) -> Value {
    node(
        "BRANCH",
        "jira.issue.related",
        json!({"relatedType": "jql", "jql": j, "linkTypes": [], "onlyUpdatedIssues": false, "processIssuesInBulk": false}),
        vec![],
        k,
    )
}
/// Same rule with its component list replaced (metadata and trigger untouched).
pub fn with(r: &Value, comps: Vec<Value>) -> Value {
    let mut r = r.clone();
    r["components"] = json!(comps);
    r
}
/// A copy with its own id: the validator refuses rules with duplicate ids, which would hide the real check.
pub fn again(n: &Value) -> Value {
    let mut n = n.clone();
    n["id"] = json!(N.fetch_add(1, Relaxed).to_string());
    n
}

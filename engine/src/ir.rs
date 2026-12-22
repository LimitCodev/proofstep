//! Tolerant parser and lossless IR. Every node keeps its raw JSON object; `children` and
//! `conditions` are lifted out so rewrites can move nodes without touching unknown fields.
use serde_json::{Map, Value};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Trigger,
    Condition,
    IfElse,
    IfBlock,
    Action,
    Branch,
    Opaque,
}

/// How a child list was spelled in the source, so that printing is byte-faithful.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Slot {
    Absent,
    Null,
    List,
}

#[derive(Clone, Debug)]
pub struct Node {
    raw: Value, // object without the *contents* of children/conditions (keys keep their position)
    pub kind: Kind,
    pub children: Vec<Node>,
    pub conditions: Vec<Node>,
    s_children: Slot,
    s_conditions: Slot,
}

pub const T_IF: &str = "jira.condition.container.block";
pub const T_IFBLOCK: &str = "jira.condition.if.block";
pub const T_JQL: &str = "jira.jql.condition";
pub const T_ISSUE: &str = "jira.issue.condition";
pub const T_CMP: &str = "jira.comparator.condition";
pub const T_EDIT: &str = "jira.issue.edit";
pub const T_TRANS: &str = "jira.issue.transition";
pub const T_LOG: &str = "codebarrel.action.log";
pub const T_REFETCH: &str = "jira.issue.refresh.issue";
pub const T_RELATED: &str = "jira.issue.related";

/// Keys that say where a node sits or how the editor saved it, never what it does. Anything else that is not
/// null takes part in the comparison (see `extra`).
pub const PLUMBING: [&str; 6] = ["id", "parentId", "conditionParentId", "checksum", "optimisedIds", "newComponent"];
const READ: [&str; 5] = ["component", "type", "value", "children", "conditions"];
/// Rule-level keys that do not change what a run does: identity, dates, who may see or edit the rule, labels.
/// Keep in step with `NEUTRAL` in envelope.ts.
pub const NEUTRAL: [&str; 23] = [
    "id",
    "idUuid",
    "uuid",
    "clientKey",
    "name",
    "description",
    "state",
    "created",
    "updated",
    "authorAccountId",
    "authorKey",
    "collaborators",
    "labels",
    "tags",
    "partitionId",
    "checksum",
    "currentVersionId",
    "draftId",
    "writeAccessType",
    "readAccessType",
    "editRestrictions",
    "trigger",
    "components",
];

impl Node {
    pub fn parse(v: &Value) -> Node {
        let Some(o) = v.as_object() else {
            return Node {
                raw: v.clone(),
                kind: Kind::Opaque,
                children: vec![],
                conditions: vec![],
                s_children: Slot::Absent,
                s_conditions: Slot::Absent,
            };
        };
        let mut raw = o.clone();
        let mut take = |k: &str| -> Option<(Vec<Node>, Slot)> {
            match raw.get_mut(k) {
                None => Some((vec![], Slot::Absent)),
                Some(Value::Null) => Some((vec![], Slot::Null)),
                Some(Value::Array(a)) => {
                    let l = std::mem::take(a);
                    Some((l.iter().map(Node::parse).collect(), Slot::List))
                }
                Some(_) => None, // malformed: treat whole node as opaque
            }
        };
        let (Some((children, s_children)), Some((conditions, s_conditions))) = (take("children"), take("conditions")) else {
            return Node {
                raw: v.clone(),
                kind: Kind::Opaque,
                children: vec![],
                conditions: vec![],
                s_children: Slot::Absent,
                s_conditions: Slot::Absent,
            };
        };
        let ty = o.get("type").and_then(Value::as_str).unwrap_or("");
        let kind = match o.get("component").and_then(Value::as_str) {
            Some("TRIGGER") => Kind::Trigger,
            Some("CONDITION") if ty == T_IF => Kind::IfElse,
            Some("CONDITION") => Kind::Condition,
            Some("CONDITION_BLOCK") if ty == T_IFBLOCK => Kind::IfBlock,
            Some("ACTION") => Kind::Action,
            Some("BRANCH") => Kind::Branch,
            _ => Kind::Opaque,
        };
        Node { raw: Value::Object(raw), kind, children, conditions, s_children, s_conditions }
    }
    pub fn print(&self) -> Value {
        let mut v = self.raw.clone();
        if let Value::Object(o) = &mut v {
            let mut put = |k: &str, l: &[Node], s: Slot| {
                if !l.is_empty() || s == Slot::List {
                    o.insert(k.into(), Value::Array(l.iter().map(Node::print).collect()));
                }
            };
            put("children", &self.children, self.s_children);
            put("conditions", &self.conditions, self.s_conditions);
        }
        v
    }
    pub fn ty(&self) -> &str {
        self.raw.get("type").and_then(Value::as_str).unwrap_or("")
    }
    pub fn value(&self) -> &Value {
        self.raw.get("value").unwrap_or(&Value::Null)
    }
    pub fn id(&self) -> Option<String> {
        match self.raw.get("id") {
            Some(Value::String(s)) => Some(s.clone()),
            Some(Value::Number(n)) => Some(n.to_string()),
            _ => None,
        }
    }
    pub fn raw_id(&self) -> Value {
        self.raw.get("id").cloned().unwrap_or(Value::Null)
    }
    pub fn field(&self, k: &str) -> &Value {
        self.raw.get(k).unwrap_or(&Value::Null)
    }
    pub fn set_value(&mut self, v: Value) {
        self.set("value", v)
    }
    /// Sets a key only if the source object already had it (never invents schema).
    pub fn set_if_present(&mut self, k: &str, v: Value) {
        if self.raw.get(k).is_some() {
            self.set(k, v)
        }
    }
    pub fn set(&mut self, k: &str, v: Value) {
        if let Value::Object(o) = &mut self.raw {
            o.insert(k.into(), v);
        }
    }
    /// Every key this engine does not interpret, `connectionId` and `schemaVersion` included.
    pub fn extra(&self) -> Vec<(String, String)> {
        let Some(o) = self.raw.as_object() else {
            return vec![];
        };
        o.iter()
            .filter(|(k, v)| !v.is_null() && !PLUMBING.contains(&k.as_str()) && !READ.contains(&k.as_str()))
            .map(|(k, v)| (k.clone(), canon(v)))
            .collect()
    }
    /// The node without its children, for diffs.
    pub fn own(&self) -> &Value {
        &self.raw
    }
    pub fn label(&self) -> String {
        self.id().unwrap_or_default()
    }
    pub fn has_conditions_slot(&self) -> bool {
        self.s_conditions == Slot::List
    }
    pub fn walk<'a>(&'a self, f: &mut dyn FnMut(&'a Node)) {
        f(self);
        for c in &self.conditions {
            c.walk(f)
        }
        for c in &self.children {
            c.walk(f)
        }
    }
}

#[derive(Clone, Debug)]
pub struct Rule {
    rest: Map<String, Value>,
    pub trigger: Node,
    pub components: Vec<Node>,
}

impl Rule {
    pub fn parse(v: &Value) -> Result<Rule, String> {
        let o = v.as_object().ok_or("rule is not an object")?;
        let trigger = Node::parse(o.get("trigger").ok_or("rule has no trigger")?);
        let comps = o.get("components").and_then(Value::as_array).ok_or("rule has no components array")?;
        let mut rest = o.clone();
        rest.insert("trigger".into(), Value::Null);
        rest.insert("components".into(), Value::Null);
        Ok(Rule { rest, trigger, components: comps.iter().map(Node::parse).collect() })
    }
    pub fn print(&self) -> Value {
        let mut o = self.rest.clone();
        o.insert("trigger".into(), self.trigger.print());
        o.insert("components".into(), Value::Array(self.components.iter().map(Node::print).collect()));
        Value::Object(o)
    }
    pub fn rest(&self) -> &Map<String, Value> {
        &self.rest
    }
    pub fn walk<'a>(&'a self, f: &mut dyn FnMut(&'a Node)) {
        self.trigger.walk(f);
        for c in &self.components {
            c.walk(f)
        }
    }
    /// Reasons why this rule must be left alone entirely: (component id, text). Empty = every node has a known role.
    pub fn blockers(&self) -> Vec<(String, String)> {
        let mut out = vec![];
        if self.trigger.kind != Kind::Trigger {
            out.push((self.trigger.label(), format!("trigger has unknown component kind ({})", self.trigger.ty())));
        }
        let mut ids = std::collections::HashSet::new();
        self.walk(&mut |n| {
            if n.kind == Kind::Opaque && !std::ptr::eq(n, &self.trigger) {
                out.push((n.label(), format!("opaque node ({})", n.ty())));
            }
            if let Some(i) = n.id() {
                if !ids.insert(i) {
                    out.push((n.label(), "duplicate component id".into()));
                }
            }
            let bad = match n.kind {
                Kind::IfElse => n.children.iter().any(|c| c.kind != Kind::IfBlock) || !n.conditions.is_empty(),
                Kind::Condition => !n.children.is_empty() || !n.conditions.is_empty(),
                Kind::Action => !n.children.is_empty() || !n.conditions.is_empty(),
                Kind::Branch => !n.conditions.is_empty(),
                Kind::IfBlock => n.conditions.iter().any(|c| c.kind != Kind::Condition),
                Kind::Trigger => !n.children.is_empty() || n.conditions.iter().any(|c| c.kind != Kind::Condition),
                Kind::Opaque => false,
            };
            // nesting is what the model reads; a pointer that contradicts it means the rule was misread
            let owner = n.id();
            let id = |v: &Value| v.as_str().map_or_else(|| v.to_string(), String::from);
            let astray =
                |c: &Node| ["parentId", "conditionParentId"].iter().any(|k| !c.field(k).is_null() && Some(id(c.field(k))) != owner);
            for c in n.children.iter().chain(&n.conditions).filter(|c| astray(c)) {
                out.push((c.label(), format!("parent id disagrees with nesting under {}", n.ty())));
            }
            if bad {
                out.push((n.label(), format!("unexpected nesting under {}", n.ty())));
            }
        });
        for c in std::iter::once(&self.trigger).chain(&self.components) {
            if !c.field("parentId").is_null() || !c.field("conditionParentId").is_null() {
                out.push((c.label(), "top-level component points to a parent".into()));
            }
        }
        out
    }
}

/// Canonical text for a JSON value (keys sorted), used for uninterpreted equality.
pub fn canon(v: &Value) -> String {
    match v {
        Value::Object(o) => {
            let mut k: Vec<_> = o.keys().collect();
            k.sort();
            format!("{{{}}}", k.iter().map(|x| format!("{}:{}", Value::String((*x).clone()), canon(&o[*x]))).collect::<Vec<_>>().join(","))
        }
        Value::Array(a) => format!("[{}]", a.iter().map(canon).collect::<Vec<_>>().join(",")),
        _ => v.to_string(),
    }
}

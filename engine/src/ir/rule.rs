//! ir/rule.rs - a whole rule.
use super::kind::Kind;
use super::node::Node;
use serde_json::{Map, Value};

#[derive(Clone, Debug)]
pub struct Rule {
    pub(super) rest: Map<String, Value>,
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

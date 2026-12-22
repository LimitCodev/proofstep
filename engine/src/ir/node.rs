//! ir/node.rs - one component of a rule, printed back exactly as it came.
use super::kind::{Kind, T_IF, T_IFBLOCK};
use serde_json::Value;

/// How a child list was spelled in the source, so that printing is byte-faithful.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Slot {
    Absent,
    Null,
    List,
}

#[derive(Clone, Debug)]
pub struct Node {
    pub(super) raw: Value, // object without the *contents* of children/conditions (keys keep their position)
    pub kind: Kind,
    pub children: Vec<Node>,
    pub conditions: Vec<Node>,
    pub(super) s_children: Slot,
    pub(super) s_conditions: Slot,
}

pub(super) const READ: [&str; 5] = ["component", "type", "value", "children", "conditions"];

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
}

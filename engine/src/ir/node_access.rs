//! ir/node_access.rs - reading and changing one component.
use super::canon::canon;
use super::keys::PLUMBING;
use super::node::{Node, Slot, READ};
use serde_json::Value;

impl Node {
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

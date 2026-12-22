//! mutate/paths.rs - broken versions of an If/Else.
use super::edit::flip;
use crate::ir::{Node, Rule};
use crate::rewrite::seq_mut;
use serde_json::json;

pub(super) fn paths(r: &Rule, p: &[usize], i: usize, node: &Node, add: &mut impl FnMut(&'static str, String, Rule)) {
    let s = |x: &str| format!("{p:?}[{i}]{x}");
    #[allow(clippy::needless_range_loop)] // `b` also addresses the clone being edited
    for b in 0..node.children.len() {
        for c in 0..node.children[b].conditions.len() {
            let mut q = r.clone();
            seq_mut(&mut q, p)[i].children[b].conditions.remove(c);
            add("drop-path-condition", s(&format!(".{b}.{c}")), q);
            let mut q = r.clone();
            if flip(&mut seq_mut(&mut q, p)[i].children[b].conditions[c]) {
                add("flip-path-comparator", s(&format!(".{b}.{c}")), q)
            }
        }
        if b > 0 {
            let mut q = r.clone();
            seq_mut(&mut q, p)[i].children.swap(b - 1, b);
            add("swap-paths", s(&format!(".{b}")), q)
        }
        if node.children[b].conditions.len() > 1 {
            let mut q = r.clone();
            seq_mut(&mut q, p)[i].children[b].set_value(json!({"conditionMatchType": "ANY"}));
            add("all-to-any", s(&format!(".{b}")), q)
        }
    }
}

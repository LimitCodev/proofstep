//! exec/template.rs - smart values inside a text.
use super::context::Cx;
use super::hash::digest;
use super::stop::{Reason, Res, Stop};
use super::tpl::Tpl;
use crate::ir::Node;

pub(super) const FIXED_ROOTS: [&str; 6] = ["webhookData", "fieldChange", "changelog", "baseUrl", "rule", "initiator"];

/// A path such as `changelog.status.toString`. Anything with arguments may read live data as well.
pub(super) fn plain_path(inner: &str) -> bool {
    inner.trim_start_matches(['#', '^', '/', ' ']).chars().all(|c| c.is_alphanumeric() || "_.- ".contains(c))
}

pub fn template(text: &str, cx: &Cx, n: &Node) -> Res<Tpl> {
    let mut rest = text;
    let mut out = Tpl::None;
    while let Some(i) = rest.find("{{") {
        rest = &rest[i + 2..];
        let s = rest.trim_start_matches(|c: char| "#^ (\"".contains(c));
        if s.starts_with('/') {
            continue;
        }
        let root: String = s.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
        let inner = &rest[..rest.find("}}").unwrap_or(rest.len())];
        let low = inner.to_ascii_lowercase();
        if low.contains("now") || low.contains("random") || low.contains("uuid") {
            if cx.erase {
                return Ok(Tpl::Volatile(1));
            }
            let id = n.id().ok_or_else(|| Stop::new(Reason::TimeDependent, "", "volatile smart value in a component without id"))?;
            return Ok(Tpl::Volatile(digest(&id)));
        }
        if out != Tpl::Mutable {
            out = if FIXED_ROOTS.contains(&root.as_str()) && plain_path(inner) { Tpl::Fixed } else { Tpl::Mutable };
        }
    }
    Ok(out)
}

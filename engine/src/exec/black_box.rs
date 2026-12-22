//! exec/black_box.rs - a condition we do not understand.
use super::context::Cx;
use super::reader::Reader;
use super::residue::via;
use super::stop::Res;
use super::template::template;
use super::test::Test;
use crate::ir::Node;

/// A condition with content we do not understand: equal only to an identical one.
pub(super) fn black_box(n: &Node, cx: &Cx, reader: Reader, text: String, label: String) -> Res<Test> {
    let tpl = template(&text, cx, n)?;
    Ok(Test::Atom { reader, text: format!("{text}{}", via(n)), tpl, label })
}

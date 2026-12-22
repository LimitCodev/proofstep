//! exec/cond_compare.rs - the "compare two values" condition as a test.
use super::black_box::black_box;
use super::context::Cx;
use super::names::ambiguous;
use super::reader::Reader;
use super::stop::Res;
use super::template::template;
use super::test::Test;
use super::tpl::Tpl;
use crate::ir::{canon, Node};

pub(super) fn compare_test(n: &Node, cx: &Cx) -> Res<Test> {
    let v = n.value();
    let (Some(a), Some(b), Some(op)) = (v["first"].as_str(), v["second"].as_str(), v["operator"].as_str()) else {
        return black_box(n, cx, Reader::Smart, canon(v), "comparison holds".into());
    };
    let label = format!("{a} {} {b:?}", op.to_lowercase().replace('_', " "));
    let whole = canon(&serde_json::json!([a, op, b]));
    let tpl = template(&whole, cx, n)?;
    let opaque = || Ok(Test::Atom { reader: Reader::Smart, text: whole.clone(), tpl, label: label.clone() });
    if op != "EQUALS" && op != "NOT_EQUALS" {
        return opaque();
    }
    let neg = op == "NOT_EQUALS";
    Ok(match (a.contains("{{"), b.contains("{{")) {
        (false, false) if a == b => Test::Const(!neg),
        (false, false) if ambiguous(a, b) => return opaque(),
        (false, false) => Test::Const(neg),
        (true, false) => Test::Str { text: a.into(), lits: vec![b.into()], neg, tpl },
        (false, true) => Test::Str { text: b.into(), lits: vec![a.into()], neg, tpl },
        _ => {
            let (x, y) = if a <= b { (a, b) } else { (b, a) };
            if x == y && !matches!(tpl, Tpl::Volatile(_)) {
                Test::Const(!neg)
            } else {
                Test::Same { a: x.into(), b: y.into(), neg, tpl }
            }
        }
    })
}

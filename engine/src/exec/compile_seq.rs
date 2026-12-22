//! exec/compile_seq.rs - a list of components as steps.
use super::compile_action::compile_action;
use super::cond::cond_test;
use super::context::Cx;
use super::hash::digest;
use super::jql_test::member_test;
use super::prog::X;
use super::residue::{residue_text, via};
use super::stop::{Reason, Res, Stop};
use super::template::template;
use super::test::Test;
use super::tpl::Tpl;
use crate::ir::{canon, Kind, Node, T_RELATED};
use serde_json::Value;

pub(super) fn compile_seq(ns: &[Node], cx: &Cx) -> Res<Vec<X>> {
    ns.iter()
        .map(|n| {
            Ok(match n.kind {
                Kind::Condition => X::Cond(cond_test(n, cx)?),
                Kind::Action => compile_action(n, cx)?,
                Kind::IfElse => {
                    let paths = n
                        .children
                        .iter()
                        .map(|b| {
                            let any = match &b.value()["conditionMatchType"] {
                                Value::String(s) if s == "ALL" => false,
                                Value::String(s) if s == "ANY" => true,
                                Value::Null if b.conditions.len() < 2 => false,
                                _ => return Err(Stop::new(Reason::UnsupportedValue, b.label(), "unknown conditionMatchType")),
                            };
                            Ok((
                                any,
                                b.conditions.iter().map(|c| cond_test(c, cx)).collect::<Res<Vec<_>>>()?,
                                compile_seq(&b.children, cx)?,
                            ))
                        })
                        .collect::<Res<_>>()?;
                    let odd: Vec<String> = std::iter::once(n)
                        .chain(&n.children)
                        .enumerate()
                        .filter_map(|(i, x)| residue_text(x, cx.base).map(|t| format!("{i}:{t}")))
                        .collect();
                    X::If(paths, (cx.strict && !odd.is_empty()).then(|| digest(&odd.join(";"))))
                }
                Kind::Branch => {
                    let mut v = n.value().clone();
                    let mut member = Test::Const(true);
                    if n.ty() == T_RELATED && v["relatedType"] == "jql" && v["jql"].is_string() {
                        let j = v["jql"].as_str().unwrap_or("").to_string();
                        // `(raw) AND (cond)` keeps the base text as one uninterpreted atom when it has smart values
                        member = member_test(&j, cx, n)?;
                        v["jql"] = Value::Null;
                    }
                    let mut label = format!("{} {}{}", n.ty(), canon(&v), via(n));
                    if cx.strict {
                        if let Some(t) = residue_text(n, cx.base) {
                            label += &format!(" [{t}]")
                        }
                    }
                    let nice = match v["relatedType"].as_str() {
                        Some("jql") => "For each work item found by the branch JQL".to_string(),
                        Some(t) => format!("For each work item in branch \"{t}\""),
                        None => "For each work item of the branch".into(),
                    };
                    // parent, sub-tasks, links... are looked up from the trigger item, fresh or not
                    let by_jql = n.ty() == T_RELATED && v["relatedType"] == "jql";
                    let tpl = match template(&label, cx, n)? {
                        Tpl::None | Tpl::Fixed if !by_jql => Tpl::Mutable,
                        t => t,
                    };
                    X::Branch { key: digest(&label), tpl, label: nice, member, body: compile_seq(&n.children, cx)? }
                }
                _ => return Err(Stop::new(Reason::UnsupportedComponent, n.label(), format!("opaque component {}", n.ty()))),
            })
        })
        .collect()
}

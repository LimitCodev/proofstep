//! exec/compile.rs - a rule as a program.
use super::compile_seq::compile_seq;
use super::cond::cond_test;
use super::context::{Base, Ctx, Cx};
use super::hash::digest;
use super::jql_test::member_test;
use super::prog::Prog;
use super::reader::Reader;
use super::stop::{Reason, Res, Stop};
use super::template::FIXED_ROOTS;
use super::test::Test;
use super::tpl::Tpl;
use crate::ir::{canon, lifts, Node, Rule, T_ISSUE, T_JQL};
use serde_json::Value;

pub const PRICING_MODEL: &str = "2026-11-05";

pub fn compile(r: &Rule, ctx: impl Into<Ctx>) -> Res<Prog> {
    let ctx = ctx.into();
    compile_with(r, &Cx { link: ctx.link, strict: false, erase: false, events: !ctx.quiet_site, base: &Base::of(&[r]) })
}
pub fn compile_with(r: &Rule, cx: &Cx) -> Res<Prog> {
    let b = r.blockers();
    if let Some((id, _)) = b.first() {
        return Err(Stop::new(Reason::UnsupportedComponent, id.clone(), b.iter().map(|x| x.1.as_str()).collect::<Vec<_>>().join("; ")));
    }
    let mut shadow = None;
    r.walk(&mut |n| {
        if n.ty().starts_with("jira.create.") {
            if let Some(x) = n.value()["name"]["value"].as_str() {
                if FIXED_ROOTS.iter().any(|f| f.eq_ignore_ascii_case(x.trim())) {
                    shadow = Some(n.label())
                }
            }
        }
    });
    if let Some(id) = shadow {
        return Err(Stop::new(Reason::UnsupportedValue, id, "a variable has the name of a built-in smart value"));
    }
    let t = &r.trigger;
    let mut gate = vec![];
    let mut tv = t.value().clone();
    let search = trigger_jql(t);
    let many = search.is_some();
    if let Some(j) = search {
        gate.push(member_test(&j, cx, t)?);
        tv["jql"] = Value::Null;
    }
    let mut unseen = vec![];
    for c in &t.conditions {
        // smart values, other condition types and triggers never seen with a condition: not known to mean the same as the
        // same check one step later
        if lifts(t.ty()) && [T_JQL, T_ISSUE].contains(&c.ty()) && !canon(c.value()).contains("{{") {
            gate.push(cond_test(c, cx)?);
        } else {
            unseen.push(format!("{} {} {:?}", c.ty(), canon(c.value()), c.extra()));
        }
    }
    if !unseen.is_empty() {
        let text = format!("in trigger: {}", unseen.join("; "));
        gate.push(Test::Atom { reader: Reader::Jql, label: "the trigger's own conditions match".into(), text, tpl: Tpl::None });
    }
    let mut extra = t.extra();
    extra.sort();
    Ok(Prog { many, gate, unseen, body: compile_seq(&r.components, cx)?, trigger: digest(&format!("{} {} {extra:?}", t.ty(), canon(&tv))) })
}
/// JQL that selects the work items a scheduled rule runs on, one run context per item.
pub fn trigger_jql(t: &Node) -> Option<String> {
    let v = t.value();
    if t.ty() == "jira.jql.scheduled" && v["executionMode"] == "jql" {
        v["jql"].as_str().filter(|s| !s.trim().is_empty()).map(String::from)
    } else {
        None
    }
}

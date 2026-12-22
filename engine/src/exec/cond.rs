//! exec/cond.rs - a condition as a test.
use super::black_box::black_box;
use super::cond_compare::compare_test;
use super::cond_issue::issue_test;
use super::context::Cx;
use super::jql_test::jql_test;
use super::reader::Reader;
use super::residue::residue_text;
use super::stop::Res;
use super::test::Test;
use crate::ir::{canon, Node, T_CMP, T_ISSUE, T_JQL};
use crate::jql;

pub(super) fn cond_test(n: &Node, cx: &Cx) -> Res<Test> {
    let v = n.value();
    if !n.field("connectionId").is_null() {
        return black_box(n, cx, Reader::Jql, format!("{} {}", n.ty(), canon(v)), format!("{} matches", n.ty()));
    }
    if cx.strict {
        if let Some(t) = residue_text(n, cx.base) {
            return black_box(n, cx, Reader::Jql, format!("{} {} {t}", n.ty(), canon(v)), format!("{} matches", n.ty()));
        }
    }
    match n.ty() {
        T_JQL => match v.as_str() {
            Some(s) => jql_test(&jql::parse(s), cx, n),
            None => black_box(n, cx, Reader::Jql, canon(v), "JQL condition matches".into()),
        },
        T_ISSUE => issue_test(n, cx),
        T_CMP => compare_test(n, cx),
        t => black_box(n, cx, Reader::Jql, format!("{t} {}", canon(v)), format!("{t} matches")), // reads arbitrary Jira state
    }
}

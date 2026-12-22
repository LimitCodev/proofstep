//! exec/cond_issue.rs - the "issue fields" condition as a test.
use super::black_box::black_box;
use super::context::Cx;
use super::names::{field_ref, ns_of, single_valued};
use super::reader::Reader;
use super::stop::Res;
use super::test::{Null, Test};
use super::values::val_test;
use crate::ir::{canon, Node};
use crate::jql;

pub(super) fn issue_test(n: &Node, cx: &Cx) -> Res<Test> {
    let v = n.value();
    let cv = &v["compareValue"];
    let label = || {
        format!(
            "{} {} {}",
            v["selectedField"]["value"].as_str().unwrap_or("field"),
            v["comparison"].as_str().unwrap_or("?").to_lowercase().replace('_', " "),
            cv["value"].as_str().unwrap_or("")
        )
        .trim()
        .to_string()
    };
    let full = || black_box(n, cx, Reader::Issue, format!("issue_condition {}", canon(v)), label());
    let (Some(f), Some(c)) = (field_ref(&v["selectedField"]), v["comparison"].as_str()) else {
        return full();
    };
    if !f.starts_with(|c: char| c.is_alphabetic()) {
        return full();
    }
    if c == "EMPTY" || c == "NOT_EMPTY" {
        return Ok(Test::Empty { reader: Reader::Issue, field: f, neg: c == "NOT_EMPTY" });
    }
    let (ns, val) = (cv["type"].as_str().unwrap_or(""), cv["value"].as_str().unwrap_or("{{"));
    if !matches!(ns, "ID" | "NAME") || !cv["modifier"].is_null() || !cv["source"].is_null() || val.contains("{{") {
        return full();
    }
    if !single_valued(&f, &v["selectedFieldType"]) {
        return full();
    }
    let lits: Vec<String> = match c {
        "EQUALS" | "NOT_EQUAL" => vec![val.to_string()],
        "ONE_OF" => match serde_json::from_str::<Vec<String>>(val) {
            Ok(l) => l,
            Err(_) => return full(),
        },
        _ => return full(),
    };
    let null = if jql::NEVER_EMPTY.contains(&f.as_str()) { Null::Impossible } else { Null::UnknownNeq };
    let (declared, ns) = (ns, lits.first().map_or("ID", |l| ns_of(ns, l)));
    if lits.iter().any(|l| ns_of(declared, l) != ns) {
        return full();
    }
    if lits.iter().any(|l| jql::no_value(&f, l)) {
        return full();
    }
    Ok(val_test(Reader::Issue, &f, ns, lits, c == "NOT_EQUAL", null))
}

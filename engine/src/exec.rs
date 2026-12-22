//! Executable abstract semantics: cost model + effect trace, over a lazily enumerated finite state.
//!
//! Every read asks the `Oracle` for the value of an abstract variable. The first time a variable is
//! read, exploration forks over its finite domain. Unknown things are uninterpreted: two reads agree
//! only if they have the same text, the same reader and the same *version* of the world.
use crate::ir::*;
use crate::jql::{self, Jql};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};

pub const PRICING_MODEL: &str = "2026-11-05";

/// Who reads the issue. We do not know which readers see fresh data after an edit, so each one is
/// a parameter of the semantics and proofs must hold for all combinations.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reader {
    Jql = 0,
    Issue = 1,
    Smart = 2,
}

#[derive(Clone, Copy, Debug)]
pub struct Sem {
    /// reader sees edits made earlier in the same run without a re-fetch
    pub live: [bool; 3],
    /// a false condition inside an if/else path stops the whole rule (true) or only that path (false)
    pub stop_rule: bool,
    /// after any mutating action, live data may have changed in any way (other rules, users, scripts)
    pub havoc: bool,
    /// JQL index and issue fields agree on issuetype/status/project/priority (extended profile only)
    pub link: bool,
}
impl Sem {
    pub fn all(havoc: bool, link: bool) -> Vec<Sem> {
        (0..16).map(|i| Sem { live: [i & 1 != 0, i & 2 != 0, i & 4 != 0], stop_rule: i & 8 != 0, havoc, link }).collect()
    }
    /// Only the variants that can matter for these programs. If nothing mutates before the last read, stale = live;
    /// if no condition sits inside a path, the stop semantics are the same.
    pub fn relevant(havoc: bool, link: bool, ps: &[&Prog]) -> Vec<Sem> {
        fn go(b: &[X], in_path: bool, f: &mut (bool, bool, bool)) {
            for x in b {
                match x {
                    // (mutates, read after mutation, condition in path)
                    X::Act { role, .. } => f.0 |= matches!(role, Role::Act | Role::Refetch),
                    X::Cond(_) => {
                        f.1 |= f.0;
                        f.2 |= in_path
                    }
                    X::If(bs, _) => {
                        f.1 |= f.0;
                        for (_, _, k) in bs {
                            go(k, true, f)
                        }
                    }
                    X::Branch { body, .. } => {
                        f.1 |= f.0;
                        go(body, false, f);
                        f.0 = true
                    }
                }
                if let X::Act { tpl: Tpl::Mutable | Tpl::Volatile(_), .. } = x {
                    f.1 |= f.0
                }
            }
        }
        let mut f = (false, false, false);
        for p in ps {
            let mut g = (false, false, false);
            go(&p.body, false, &mut g);
            f.1 |= g.1;
            f.2 |= g.2
        }
        if havoc && !f.1 {
            return vec![];
        } // identical to the quiet world
        #[cfg(feature = "bug_stale_only")]
        return Sem::all(false, link).into_iter().filter(|s| s.live == [false; 3]).collect();
        #[cfg(feature = "bug_path_stop")]
        return Sem::all(havoc, link).into_iter().filter(|s| !s.stop_rule).collect();
        #[allow(unreachable_code)]
        Sem::all(havoc, link).into_iter().filter(|s| (f.1 || s.live == [false; 3]) && (f.2 || !s.stop_rule)).collect()
    }
    /// Plain-English reading of Jira used by a witness. `n` = how many readings were relevant for the pair.
    pub fn describe(&self, n: usize) -> String {
        if n <= 1 {
            return "every reading of Jira we check".into();
        }
        let l = |b| {
            if b {
                "right away"
            } else {
                "only after a re-fetch"
            }
        };
        let see = if self.live == [self.live[0]; 3] {
            format!("later components see edits {}", l(self.live[0]))
        } else {
            format!(
                "edits are seen by JQL {}, by field conditions {}, by smart values {}",
                l(self.live[0]),
                l(self.live[1]),
                l(self.live[2])
            )
        };
        format!("{see}; a false condition inside a path stops {}", if self.stop_rule { "the whole rule" } else { "that path" })
    }
}

/// Separates a variable's name from the detail shown only when two variables share a name.
pub const SEP: char = '\u{1}';
const OTHER: &str = "any other value";
fn seen_by(r: Reader) -> &'static str {
    match r {
        Reader::Jql => "as JQL sees it",
        Reader::Issue => "as field conditions see it",
        Reader::Smart => "as smart values see it",
    }
}
pub fn fnv(s: &str) -> u64 {
    s.bytes().fold(0xcbf29ce484222325, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3))
}
fn mix(a: u64, b: u64) -> u64 {
    (a ^ b.rotate_left(23)).wrapping_mul(0x9E3779B97F4A7C15).rotate_left(31) ^ a
}

// ---------- compiled form ----------
#[derive(Clone, Debug)]
pub enum Test {
    /// value variable `key` (reader, field) is one of `lits`; `neg` flips. `sql_null`: empty never matches.
    Val {
        reader: Reader,
        field: String,
        lits: Vec<String>,
        neg: bool,
        null: Null,
    },
    Empty {
        reader: Reader,
        field: String,
        neg: bool,
    },
    /// uninterpreted predicate over the world
    Atom {
        reader: Reader,
        text: String,
        tpl: Tpl,
        label: String,
    },
    /// rendered smart value (or constant) compared with literals
    Str {
        text: String,
        lits: Vec<String>,
        neg: bool,
        tpl: Tpl,
    },
    /// equality between two rendered smart values
    Same {
        a: String,
        b: String,
        neg: bool,
        tpl: Tpl,
    },
    Const(bool),
    And(Vec<Test>),
    Or(Vec<Test>),
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Null {
    Impossible,
    NeverMatches,
    UnknownNeq,
}

/// How a text with smart values depends on the world.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tpl {
    None,
    Fixed,
    Mutable,
    Volatile(u64),
}

#[derive(Clone, Debug)]
pub enum Write {
    Lit(String, String),
    Unknown(String),
    All,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Role {
    Act,
    Log,
    Context,
    Refetch,
}

#[derive(Clone, Debug)]
pub enum X {
    Act { role: Role, steps: u32, acts: bool, eff: Vec<Eff>, tpl: Tpl, writes: Vec<Write>, event: bool, mark: Option<u64> },
    Cond(Test),
    If(Vec<Path>, Option<u64>),
    Branch { key: u64, label: String, member: Test, tpl: Tpl, body: Vec<X> },
}
/// (match ANY, conditions, body)
pub type Path = (bool, Vec<Test>, Vec<X>);
/// One observable effect: identity, exact text and readable text.
#[derive(Clone, Debug)]
pub struct Eff {
    pub h: u64,
    pub raw: String,
    pub nice: String,
    /// smart value that a free action defines
    pub var: String,
}

/// Why the engine gives no answer. Same names as `UnknownReason` in contracts.ts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Reason {
    UnsupportedComponent,
    UnsupportedValue,
    TooManyCases,
    OutOfBudget,
    TriggerChanged,
    ScopeChanged,
    TimeDependent,
}
#[derive(Clone, Debug)]
pub struct Stop {
    pub reason: Reason,
    pub component: String,
    pub detail: String,
}
impl Stop {
    pub fn new(reason: Reason, component: impl Into<String>, detail: impl Into<String>) -> Stop {
        Stop { reason, component: component.into(), detail: detail.into() }
    }
}
type Res<T> = Result<T, Stop>;

#[derive(Clone, Debug)]
pub struct Prog {
    /// one run covers every work item that the scheduled search finds
    pub many: bool,
    pub gate: Vec<Test>,
    pub body: Vec<X>,
    pub trigger: u64,
    /// trigger conditions whose meaning is not known
    pub unseen: Vec<String>,
}

const FIXED_ROOTS: [&str; 6] = ["webhookData", "fieldChange", "changelog", "baseUrl", "rule", "initiator"];

/// A path such as `changelog.status.toString`. Anything with arguments may read live data as well.
fn plain_path(inner: &str) -> bool {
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
            return Ok(Tpl::Volatile(fnv(&id)));
        }
        if out != Tpl::Mutable {
            out = if FIXED_ROOTS.contains(&root.as_str()) && plain_path(inner) { Tpl::Fixed } else { Tpl::Mutable };
        }
    }
    Ok(out)
}

/// What a node says that is not modelled is compared against the most common spelling in the two rules.
#[derive(Clone, Debug, Default)]
pub struct Base(HashMap<String, String>);
impl Base {
    pub fn of(rules: &[&Rule]) -> Base {
        let mut m: HashMap<String, String> = HashMap::new();
        let mut see = |k: String, v: String| {
            let e = m.entry(k).or_insert_with(|| v.clone());
            if v < *e {
                *e = v
            }
        };
        for r in rules {
            r.walk(&mut |n| {
                see(format!("version {}", n.ty()), canon(n.field("schemaVersion")));
                if n.ty() == T_ISSUE {
                    let v = n.value();
                    see(format!("field {}", canon(&v["selectedField"])), canon(&v["selectedFieldType"]));
                }
            })
        }
        Base(m)
    }
    fn odd(&self, k: String, v: &Value) -> bool {
        self.0.get(&k).is_some_and(|x| *x != canon(v))
    }
}
/// Compilation settings. `strict` turns every uninterpreted key into something observable; `erase` forgets which
/// component asked for the time, so that copies with new ids can be told apart from real differences.
pub struct Cx<'a> {
    pub link: bool,
    pub strict: bool,
    pub erase: bool,
    pub events: bool,
    pub base: &'a Base,
}

fn others(v: &Value, known: &[&str]) -> bool {
    v.as_object().is_some_and(|o| o.iter().any(|(k, x)| !x.is_null() && !known.contains(&k.as_str())))
}
/// Uninterpreted content of a node: unknown keys, an unusual schema version, values the model does not use.
pub fn residue(n: &Node, base: &Base) -> Vec<(String, String)> {
    let v = n.value();
    let mut out: Vec<_> = n.extra().into_iter().filter(|(k, _)| k != "schemaVersion" && k != "connectionId").collect();
    let free = n.kind == Kind::Action && (n.ty() == T_REFETCH || role_of(n.ty()) == Role::Context);
    if n.kind == Kind::Trigger
        || n.kind == Kind::Branch
        || (n.kind == Kind::Action && !free)
        || base.odd(format!("version {}", n.ty()), n.field("schemaVersion"))
    {
        out.push(("schemaVersion".into(), canon(n.field("schemaVersion"))));
    }
    let mut add = |k: &str, x: &Value| out.push((k.to_string(), canon(x)));
    match (n.kind, n.ty()) {
        (Kind::Condition, T_ISSUE) => {
            let cv = &v["compareValue"];
            let c = v["comparison"].as_str().unwrap_or("");
            if others(v, &["selectedField", "selectedFieldType", "comparison", "compareValue"])
                || others(&v["selectedField"], &["type", "value"])
                || others(cv, &["type", "value", "modifier", "source", "multiValue"])
            {
                add("value", v)
            }
            if base.odd(format!("field {}", canon(&v["selectedField"])), &v["selectedFieldType"]) {
                add("selectedFieldType", &v["selectedFieldType"])
            }
            if cv.is_object() && cv["multiValue"].as_bool().unwrap_or(false) != matches!(c, "ONE_OF" | "CONTAINS_ANY") {
                add("multiValue", &cv["multiValue"])
            }
            if matches!(c, "EMPTY" | "NOT_EMPTY") && !cv.is_null() {
                add("compareValue", cv)
            }
        }
        (Kind::Condition, T_CMP) if others(v, &["first", "second", "operator"]) => add("value", v),
        (Kind::IfElse, _) if !v.is_null() && *v != serde_json::json!({}) => add("value", v),
        (Kind::IfBlock, _) if others(v, &["conditionMatchType"]) || !(v.is_null() || v.is_object()) => add("value", v),
        (Kind::Action, T_REFETCH) if !v.is_null() && (others(v, &[]) || !v.is_object()) => add("value", v),
        _ => {}
    }
    // the connection of a container or of a free action is not part of any effect text
    if (free || matches!(n.kind, Kind::IfElse | Kind::IfBlock)) && !n.field("connectionId").is_null() {
        out.push(("connectionId".into(), canon(n.field("connectionId"))))
    }
    out
}
fn residue_text(n: &Node, base: &Base) -> Option<String> {
    let r = residue(n, base);
    (!r.is_empty()).then(|| r.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join(","))
}
fn via(n: &Node) -> String {
    let c = n.field("connectionId");
    if c.is_null() {
        String::new()
    } else {
        format!(" via connection {}", canon(c))
    }
}

/// Namespaces in which a literal for a field can be written. Two literals are known to be different values only
/// inside one namespace: exports do contain `"type":"ID","value":"Epic"`, which may be the same type as id 10000.
const NS: [&str; 4] = ["NAME", "ID", "NAME#", "ID#"];
fn ns_of(declared: &str, lit: &str) -> &'static str {
    let num = !lit.is_empty() && lit.bytes().all(|c| c.is_ascii_digit());
    if cfg!(feature = "bug_one_namespace") {
        return if declared == "ID" { "ID" } else { "NAME" };
    }
    match (declared == "ID", num) {
        (true, true) => "ID#",
        (true, false) => "ID",
        (false, true) => "NAME#",
        _ => "NAME",
    }
}
fn field_ref(v: &Value) -> Option<String> {
    if others(v, &["type", "value"]) {
        return None;
    }
    let o = v.as_object()?;
    let t = o.get("type")?.as_str()?;
    let f = o.get("value")?.as_str()?;
    Some(if t == "ID" { f.to_string() } else { format!("{}:{}", t, f) })
}

/// Fields that hold one value, so that two different values exclude each other. `components` or `labels` do not.
fn single_valued(field: &str, declared: &Value) -> bool {
    const SYS: [&str; 12] = [
        "issuetype",
        "status",
        "project",
        "statuscategory",
        "priority",
        "resolution",
        "assignee",
        "reporter",
        "creator",
        "duedate",
        "summary",
        "security",
    ];
    const CUSTOM: [&str; 9] =
        [":select", ":radiobuttons", ":float", ":textfield", ":datepicker", ":datetime", ":userpicker", ":url", ":vp-origin"];
    let t = declared.as_str().unwrap_or("");
    SYS.contains(&field) || CUSTOM.iter().any(|c| t.ends_with(c))
}

/// Two names of a project (key and name) or of a status category can be the same value: each gets its own variable,
/// so neither equality nor difference between them is assumed.
fn val_test(reader: Reader, f: &str, ns: &str, lits: Vec<String>, neg: bool, null: Null) -> Test {
    let known = |l: &str| ["To Do", "In Progress", "Done"].contains(&l);
    let alias = |l: &String| !ns.ends_with('#') && (f == "project" || (f == "statuscategory" && !known(l)));
    let (own, rest): (Vec<_>, Vec<_>) = lits.into_iter().partition(alias);
    let mut v: Vec<Test> =
        own.into_iter().map(|l| Test::Val { reader, field: format!("{f}/{ns}/{l}"), lits: vec![l], neg, null }).collect();
    if v.is_empty() || !rest.is_empty() {
        v.push(Test::Val { reader, field: format!("{f}/{ns}"), lits: rest, neg, null })
    }
    if v.len() == 1 {
        v.remove(0)
    } else if neg {
        Test::And(v)
    } else {
        Test::Or(v)
    }
}

fn cond_test(n: &Node, cx: &Cx) -> Res<Test> {
    let v = n.value();
    let atom = |reader, text: String, label: String| -> Res<Test> {
        let tpl = template(&text, cx, n)?;
        Ok(Test::Atom { reader, text: format!("{text}{}", via(n)), tpl, label })
    };
    // a condition with content we do not understand is a black box, equal only to an identical one
    if !n.field("connectionId").is_null() {
        return atom(Reader::Jql, format!("{} {}", n.ty(), canon(v)), format!("{} matches", n.ty()));
    }
    if cx.strict {
        if let Some(t) = residue_text(n, cx.base) {
            return atom(Reader::Jql, format!("{} {} {t}", n.ty(), canon(v)), format!("{} matches", n.ty()));
        }
    }
    match n.ty() {
        T_JQL => match v.as_str() {
            Some(s) => jql_test(&jql::parse(s), cx, n),
            None => atom(Reader::Jql, canon(v), "JQL condition matches".into()),
        },
        T_ISSUE => {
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
            let full = || atom(Reader::Issue, format!("issue_condition {}", canon(v)), label());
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
        T_CMP => {
            let (Some(a), Some(b), Some(op)) = (v["first"].as_str(), v["second"].as_str(), v["operator"].as_str()) else {
                return atom(Reader::Smart, canon(v), "comparison holds".into());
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
        t => atom(Reader::Jql, format!("{t} {}", canon(v)), format!("{t} matches")), // reads arbitrary Jira state
    }
}
/// Texts that Jira might or might not treat as the same value.
fn ambiguous(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
        || a.trim() == b.trim()
        || matches!((a.trim().parse::<f64>(), b.trim().parse::<f64>()), (Ok(x), Ok(y)) if x == y)
}

fn jql_test(j: &Jql, cx: &Cx, n: &Node) -> Res<Test> {
    let r = if cx.link { Reader::Issue } else { Reader::Jql };
    let all = |v: &[Jql]| v.iter().map(|x| jql_test(x, cx, n)).collect::<Res<Vec<_>>>();
    Ok(match j {
        Jql::True => Test::Const(true),
        Jql::And(v) => Test::And(all(v)?),
        Jql::Or(v) => Test::Or(all(v)?),
        Jql::Val { field, ns, lits, neg } => {
            let null = if jql::NEVER_EMPTY.contains(&field.as_str()) { Null::Impossible } else { Null::NeverMatches };
            val_test(r, field, if *ns == "ID" { "ID#" } else { "NAME" }, lits.clone(), *neg, null)
        }
        Jql::Empty { field, neg } => Test::Empty { reader: r, field: field.clone(), neg: *neg },
        Jql::Raw(t) => Test::Atom { reader: Reader::Jql, text: format!("jql {t}"), tpl: template(t, cx, n)?, label: format!("JQL: {t}") },
    })
}

/// Exempt from billing per Atlassian's page; Rovo/agents spend credits instead of steps.
pub fn action_steps(ty: &str) -> u32 {
    match ty {
        T_LOG | "jira.create.variable" | "jira.create.mapping-variable" | T_REFETCH | "jira.lookup.issues" => 0,
        t if t.starts_with("rovo.") => 0,
        _ => 1,
    }
}

fn role_of(ty: &str) -> Role {
    match ty {
        T_LOG => Role::Log,
        T_REFETCH => Role::Refetch,
        _ if action_steps(ty) == 0 && !ty.starts_with("rovo.") => Role::Context,
        _ => Role::Act,
    }
}

/// `{"type": "SET", "value": {"type": "NAME", "value": "High"}}` -> `High`
fn simple_literal(v: &Value) -> Option<(&str, &str)> {
    if others(v, &["type", "value"]) {
        return None;
    }
    match (v["type"].as_str(), v["value"].as_str()) {
        (Some(ns @ ("ID" | "NAME")), Some(l)) if !l.contains("{{") && !jql::no_value("resolution", l) => Some((ns, l)),
        _ => None,
    }
}
/// Readable text of an action. May lose detail: the exact text decides, this one is shown.
fn readable(n: &Node) -> String {
    let v = n.value();
    let q = |x: &Value| x.as_str().map_or_else(|| canon(x), |s| format!("{s:?}"));
    match n.ty() {
        "jira.issue.comment" if v["comment"].is_string() => {
            format!("Add comment {}", q(&v["comment"]))
        }
        T_TRANS => format!("Transition to {}", v["destinationStatus"]["value"].as_str().unwrap_or("another status")),
        T_LOG => format!("Log {}", q(v)),
        T_REFETCH => "Re-fetch work item data".into(),
        "jira.create.variable" => format!("Set variable {} to {}", v["name"]["value"].as_str().unwrap_or("?"), q(&v["query"]["value"])),
        "jira.issue.outgoing.webhook" => format!("Send web request to {}", v["url"].as_str().unwrap_or("a URL")),
        "jira.issue.assign" => "Assign work item".into(),
        "jira.issue.create" => "Create work item".into(),
        "jira.issue.outgoing.email" => "Send email".into(),
        t => format!("Run {t}"),
    }
}
/// Actions whose JSON says all they do. Any other one (clone, web request, e-mail, apps) may read the item by itself,
/// and so does `{"type": "COPY", "value": "trigger"}`.
fn reads(n: &Node, text: &str, cx: &Cx) -> Res<Tpl> {
    const SELF_CONTAINED: [&str; 5] = ["jira.issue.comment", "jira.create.variable", T_EDIT, T_TRANS, T_LOG];
    fn copies(v: &Value) -> bool {
        const PLAIN: [&str; 7] = ["ID", "NAME", "FREE", "SMART", "SET", "ADD", "REMOVE"];
        match v {
            Value::Object(o) => o.get("type").and_then(Value::as_str).is_some_and(|t| !PLAIN.contains(&t)) || o.values().any(copies),
            Value::Array(a) => a.iter().any(copies),
            _ => false,
        }
    }
    Ok(match template(text, cx, n)? {
        Tpl::None | Tpl::Fixed if n.ty() != T_REFETCH && (copies(n.value()) || !SELF_CONTAINED.contains(&n.ty())) => Tpl::Mutable,
        t => t,
    })
}

fn compile_action(n: &Node, cx: &Cx) -> Res<X> {
    let ty = n.ty();
    let v = n.value();
    let steps = action_steps(ty);
    let role = role_of(ty);
    let text = canon(v);
    let tpl = reads(n, &text, cx)?;
    let tail = via(n);
    let rest = residue_text(n, cx.base);
    // free actions leave no trace of their own, so what we do not understand about them becomes a visible mark
    let mark = if matches!(role, Role::Context | Role::Refetch) && cx.strict {
        rest.as_ref().map(|r| fnv(&format!("{ty} {text} {r}")))
    } else {
        None
    };
    let suffix = if cx.strict { format!("{tail}{}", rest.map(|r| format!(" [{r}]")).unwrap_or_default()) } else { tail };
    let mut writes = vec![];
    let mut eff: Vec<(String, String)> = vec![];
    let mut event = false;
    if ty == T_EDIT || ty == T_TRANS {
        let ops = v["operations"].as_array().cloned().unwrap_or_default();
        // everything of the edit except its operations is part of each effect
        let mut o = v.as_object().cloned().unwrap_or_default();
        o.shift_remove("operations");
        let options = canon(&Value::Object(o));
        for o in &ops {
            let f = field_ref(&o["field"]).unwrap_or_else(|| canon(&o["field"]));
            let lit = simple_literal(&o["value"]).filter(|_| o["type"] == "SET");
            let known = !others(o, &["field", "fieldType", "fieldId", "type", "value"]);
            writes.push(match lit {
                Some((ns, l)) if known => Write::Lit(format!("{f}/{}", ns_of(ns, l)), l.to_string()),
                _ => Write::Unknown(f.clone()),
            });
            if ty == T_EDIT {
                let name = f.trim_start_matches("NAME:");
                let nice = match lit {
                    Some((_, l)) => format!("Set {name} to {l}"),
                    None => format!("Edit {name}: {} {}", o["type"].as_str().unwrap_or("?"), canon(&o["value"])),
                };
                eff.push((format!("edit {} with {options}", canon(o)), nice));
            }
        }
        if ty == T_TRANS {
            writes.push(match simple_literal(&v["destinationStatus"]) {
                Some((ns, l)) => Write::Lit(format!("status/{}", ns_of(ns, l)), l.to_string()),
                None => Write::Unknown("status".into()),
            });
            eff.push((format!("transition {text}"), readable(n)));
        } else {
            if ops.is_empty() || !v["advancedFields"].is_null() {
                eff.push((format!("edit* {options}"), "Edit work item with advanced fields".into()));
            }
            event = cx.events || v["sendNotifications"] != Value::Bool(false);
        }
        if !v["advancedFields"].is_null() {
            writes.push(Write::All)
        }
    } else {
        eff.push((format!("{ty} {text}"), readable(n)));
    }
    let var = match ty {
        "jira.lookup.issues" => "lookupIssues".to_string(),
        _ => v["name"]["value"].as_str().or(v["name"].as_str()).unwrap_or("").trim().to_string(),
    };
    let eff = eff
        .into_iter()
        .map(|(raw, nice)| {
            let raw = raw + &suffix;
            Eff { h: fnv(&raw), raw, nice, var: var.clone() }
        })
        .collect();
    Ok(X::Act { role, steps, acts: role == Role::Act, eff, tpl, writes, event, mark })
}

fn compile_seq(ns: &[Node], cx: &Cx) -> Res<Vec<X>> {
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
                    X::If(paths, (cx.strict && !odd.is_empty()).then(|| fnv(&odd.join(";"))))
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
                    X::Branch { key: fnv(&label), tpl, label: nice, member, body: compile_seq(&n.children, cx)? }
                }
                _ => return Err(Stop::new(Reason::UnsupportedComponent, n.label(), format!("opaque component {}", n.ty()))),
            })
        })
        .collect()
}

/// Membership predicate of a JQL branch/trigger. Splits a top-level `(A) AND (B)` even when A has smart values.
fn member_test(j: &str, cx: &Cx, n: &Node) -> Res<Test> {
    if j.contains("{{") {
        if let Some((a, b)) = split_paren_and(j) {
            return Ok(Test::And(vec![member_test(a, cx, n)?, member_test(b, cx, n)?]));
        }
    }
    jql_test(&jql::parse(j), cx, n)
}
fn split_paren_and(j: &str) -> Option<(&str, &str)> {
    let j = j.trim();
    if !j.starts_with('(') || !j.ends_with(')') {
        return None;
    }
    let (mut d, mut q, mut esc) = (0, None, false);
    for (i, c) in j.char_indices() {
        if esc {
            esc = false;
            continue;
        }
        match (q, c) {
            (_, '\\') => esc = true,
            (Some(x), c) if x == c => q = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => q = Some(c),
            (None, '(') => d += 1,
            (None, ')') => {
                d -= 1;
                if d == 0 {
                    let rest = j[i + 1..].strip_prefix(" AND (")?;
                    let b = &rest[..rest.len() - 1];
                    return if jql::wrappable(&j[1..i]) && jql::wrappable(b) { Some((&j[1..i], b)) } else { None };
                }
            }
            _ => {}
        }
    }
    None
}

/// Facts the caller knows about the site.
#[derive(Clone, Copy, Debug, Default)]
pub struct Ctx {
    /// extended profile: JQL index and item fields agree
    pub link: bool,
    /// no other enabled rule reacts to edits made by rules (computed from the whole export). Default: unknown = false
    pub quiet_site: bool,
}
impl From<bool> for Ctx {
    fn from(link: bool) -> Ctx {
        Ctx { link, quiet_site: false }
    }
}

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
        if crate::rewrite::lifts(t.ty()) && [T_JQL, T_ISSUE].contains(&c.ty()) && !canon(c.value()).contains("{{") {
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
    Ok(Prog { many, gate, unseen, body: compile_seq(&r.components, cx)?, trigger: fnv(&format!("{} {} {extra:?}", t.ty(), canon(&tv))) })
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

// ---------- abstract state ----------
#[derive(Default)]
pub struct Domains {
    pub vals: BTreeMap<String, Vec<String>>,
}
impl Domains {
    /// Finite domain of each value variable: every literal either rule compares with or writes.
    pub fn collect(progs: &[&Prog]) -> Res<Domains> {
        let mut d = Domains::default();
        for p in progs {
            for t in &p.gate {
                d.test(t)
            }
            d.seq(&p.body);
        }
        for (k, l) in &d.vals {
            for i in 0..l.len() {
                for j in 0..i {
                    if ambiguous(&l[i], &l[j]) {
                        return Err(Stop::new(
                            Reason::UnsupportedValue,
                            "",
                            format!("ambiguous literals for {k}: {:?} vs {:?}", l[i], l[j]),
                        ));
                    }
                }
            }
        }
        Ok(d)
    }
    fn add(&mut self, k: String, l: &[String]) {
        let e = self.vals.entry(k).or_default();
        for x in l {
            if !e.contains(x) {
                e.push(x.clone())
            }
        }
    }
    fn test(&mut self, t: &Test) {
        match t {
            Test::Val { field, lits, .. } => self.add(field.clone(), lits),
            Test::Str { text, lits, .. } => self.add(format!("str {text}"), lits),
            Test::And(v) | Test::Or(v) => {
                for x in v {
                    self.test(x)
                }
            }
            _ => {}
        }
    }
    fn seq(&mut self, b: &[X]) {
        for x in b {
            match x {
                X::Cond(t) => self.test(t),
                X::If(bs, _) => {
                    for (_, c, k) in bs {
                        for t in c {
                            self.test(t)
                        }
                        self.seq(k)
                    }
                }
                X::Branch { member, body, .. } => {
                    self.test(member);
                    self.seq(body)
                }
                X::Act { writes, .. } => {
                    for w in writes {
                        if let Write::Lit(f, l) = w {
                            self.add(f.clone(), std::slice::from_ref(l))
                        }
                    }
                }
            }
        }
    }
    fn of(&self, k: &str) -> &[String] {
        self.vals.get(k).map(|v| v.as_slice()).unwrap_or(&[])
    }
}

#[derive(Clone, Debug)]
pub struct Choice {
    pub key: u64,
    pub name: String,
    pub n: usize,
    pub pick: usize,
    pub shown: String,
}

/// Depth-first enumeration by replay: a run reads variables, unseen ones are appended with pick 0.
#[derive(Default)]
pub struct Oracle {
    pub stack: Vec<Choice>,
}
impl Oracle {
    fn get(&mut self, key: u64, n: usize, name: impl FnOnce() -> String, show: impl Fn(usize) -> String) -> usize {
        if let Some(c) = self.stack.iter_mut().find(|c| c.key == key) {
            if c.shown.is_empty() {
                c.shown = show(c.pick)
            }
            return c.pick;
        }
        self.stack.push(Choice { key, name: name(), n, pick: 0, shown: show(0) });
        0
    }
    /// Move to the next leaf. False when the space is exhausted.
    pub fn advance(&mut self) -> bool {
        while let Some(c) = self.stack.last_mut() {
            if c.pick + 1 < c.n {
                c.pick += 1;
                c.shown.clear();
                return true;
            }
            self.stack.pop();
        }
        false
    }
    pub fn weight(&self) -> f64 {
        self.stack.iter().map(|c| 1.0 / c.n as f64).product()
    }
}

/// A field value that a run read, kept only in text mode to tell possible states from impossible ones.
#[derive(Clone, Debug)]
pub struct Fact {
    pub scope: u64,
    pub when: u64,
    pub field: String,
    pub reader: Reader,
    /// literals the value was compared with, and the one it has (`len` = another value, `None` = empty)
    pub lits: Vec<String>,
    pub pick: Option<usize>,
}
/// (field, namespace, alias)
fn split_field(f: &str) -> (&str, &str, Option<&str>) {
    let mut p = f.splitn(3, '/');
    (p.next().unwrap_or(f), p.next().unwrap_or(""), p.next())
}
impl Fact {
    /// Can one real work item give both answers? Unknown when they name the value in different ways.
    pub fn clashes(&self, o: &Fact) -> bool {
        let ((f, ns, alias), (g, ms, blias)) = (split_field(&self.field), split_field(&o.field));
        if self.scope != o.scope || self.when != o.when || f != g || (self.reader == o.reader && self.field == o.field) {
            return false;
        }
        match (self.pick, o.pick) {
            (None, None) => false,
            (Some(a), Some(b)) if ns == ms && (alias.is_some() || blias.is_some()) && alias != blias => {
                a < self.lits.len() && b < o.lits.len()
            }
            (Some(a), Some(b)) if ns == ms => a != b,
            _ => true,
        }
    }
}

#[derive(Clone, Default, Debug)]
pub struct Out {
    pub trace: Vec<u64>,
    pub text: Vec<String>,
    pub raw: Vec<String>,
    /// text mode: exact effects, and variables as (name, text)
    pub fx: Vec<(Option<String>, String)>,
    pub facts: Vec<Fact>,
    /// steps outside / inside branches (inside: for ONE arbitrary item that the branch could select)
    pub steps: u32,
    pub item_steps: u32,
    /// of those, the 2nd, 3rd... condition of one path: Atlassian's page may count the whole block as one step
    pub extra: u32,
    pub item_extra: u32,
    pub acted: bool,
    pub item_acted: bool,
    pub ran: bool,
}
impl Out {
    /// Billed steps when every branch selects `n` items like this one. A run without actions is free.
    pub fn billed(&self, n: u32) -> u32 {
        if !self.ran || !(self.acted || (n > 0 && self.item_acted)) {
            0
        } else {
            1 + self.steps + n * self.item_steps
        }
    }
    /// Steps spent on one item, billed or not: another item of the same run may be the one that acts.
    pub fn of_item(&self, many: bool) -> [u32; 2] {
        let (steps, extra) = if many { (self.steps, self.extra) } else { (0, 0) };
        [steps + self.item_steps, (steps + self.item_steps).saturating_sub(extra + self.item_extra)]
    }
    /// The same run if a block of conditions is billed once.
    pub fn billed_by_block(&self, n: u32) -> u32 {
        self.billed(n).saturating_sub(self.extra + n * self.item_extra)
    }
}

#[derive(Clone)]
struct World {
    scope: u64,
    live: u64,
    snap: u64,
    flive: u64,
    fsnap: u64,
    ctx: u64,
    over: Vec<(String, Result<String, u64>)>,
    snap_over: Vec<(String, Result<String, u64>)>,
}

pub struct Machine<'a> {
    pub sem: Sem,
    pub dom: &'a Domains,
    pub or: &'a mut Oracle,
    pub out: Out,
    pub text: bool,
    in_branch: bool,
}

enum Flow {
    Go,
    StopPath,
    StopRule,
}

impl<'a> Machine<'a> {
    pub fn new(sem: Sem, dom: &'a Domains, or: &'a mut Oracle, text: bool) -> Self {
        Machine { sem, dom, or, out: Out::default(), text, in_branch: false }
    }

    fn pay(&mut self, n: u32) {
        if self.in_branch {
            self.out.item_steps += n
        } else {
            self.out.steps += n
        }
    }
    fn ver(&self, w: &World, r: Reader) -> u64 {
        mix(w.scope, if self.sem.live[r as usize] { w.live } else { w.snap })
    }
    /// version for plain field reads: without havoc, an edit changes only the fields it writes
    fn fver(&self, w: &World, r: Reader) -> u64 {
        mix(w.scope, if self.sem.live[r as usize] { w.flive } else { w.fsnap })
    }
    fn tver(&self, w: &World, r: Reader, t: Tpl) -> u64 {
        match t {
            Tpl::Fixed => 1,
            Tpl::Volatile(id) => mix(id, mix(w.ctx, self.ver(w, r))),
            Tpl::None if r != Reader::Smart => self.ver(w, r),
            Tpl::None => 1,
            Tpl::Mutable => mix(w.ctx, self.ver(w, r)),
        }
    }
    fn over<'b>(&self, w: &'b World, r: Reader, f: &str) -> Option<&'b Result<String, u64>> {
        if self.sem.havoc {
            return None;
        }
        let o = if self.sem.live[r as usize] { &w.over } else { &w.snap_over };
        let general = f.match_indices('/').nth(1).map_or(f, |(i, _)| &f[..i]); // `project/NAME/LUM` -> `project/NAME`
        o.iter().rev().find(|(k, _)| k == general).map(|x| &x.1)
    }
    fn boolean(&mut self, key: u64, name: impl FnOnce() -> String) -> bool {
        self.or.get(key, 2, name, |p| (p == 0).to_string()) == 0
    }

    /// 0..lits = literal, lits = "other value", lits+1 = empty
    fn val(&mut self, w: &World, r: Reader, field: &str, null: Null) -> Option<String> {
        let mut key = mix(fnv(field), mix(self.fver(w, r), r as u64 + 11));
        let mut tag = "";
        match self.over(w, r, field) {
            // another name written to a field whose names may be aliases says nothing about this one
            Some(Ok(l)) if field.matches('/').count() == 2 && !field.ends_with(&format!("/{l}")) => {
                key = mix(key, fnv(l));
                tag = ", after an edit";
            }
            Some(Ok(l)) => return Some(l.clone()),
            Some(Err(k)) => {
                key = mix(key, *k);
                tag = ", after an edit";
            }
            None => {}
        }
        let d = self.dom;
        let lits = d.of(field);
        let n = lits.len() + 1 + (null != Null::Impossible && !cfg!(feature = "bug_no_empty")) as usize;
        let sc = w.scope;
        let late = self.fver(w, r) != mix(w.scope, if sc == 1 { 7 } else { w.fsnap });
        let show = |p: usize| {
            if p < lits.len() {
                lits[p].clone()
            } else if p == lits.len() {
                OTHER.into()
            } else {
                "empty".into()
            }
        };
        let p = self.or.get(
            key,
            n,
            || {
                let (f, ns) = field.split_once('/').unwrap_or((field, ""));
                format!(
                    "{}{f}{}{}{tag}, {}{}",
                    if sc == 1 { "" } else { "branch item " },
                    SEP,
                    if late { "later" } else { "at first" },
                    seen_by(r),
                    if ns.starts_with("ID") { ", by id" } else { "" }
                )
            },
            show,
        );
        if self.text {
            let pick = (p <= lits.len()).then_some(p);
            self.out.facts.push(Fact { scope: w.scope, when: self.fver(w, r), field: field.into(), reader: r, lits: lits.to_vec(), pick });
        }
        if p == lits.len() + 1 {
            None
        } else {
            Some(show(p))
        }
    }
    fn t(&mut self, w: &World, t: &Test) -> bool {
        match t {
            Test::Const(b) => *b,
            Test::And(v) => v.iter().all(|x| self.t(w, x)),
            Test::Or(v) => v.iter().any(|x| self.t(w, x)),
            Test::Val { reader, field, lits, neg, null } => match self.val(w, *reader, field, *null) {
                Some(v) => lits.contains(&v) != *neg,
                None => {
                    *neg && *null == Null::UnknownNeq
                        && self.boolean(mix(fnv(field), 77), || {
                            format!("\"not equal\" matches an empty {}", field.split('/').next().unwrap_or(field))
                        })
                }
            },
            Test::Empty { reader, field, neg } => {
                // tie emptiness to one namespace of the field when that variable exists; otherwise a free predicate
                let k = NS.iter().map(|ns| format!("{field}/{ns}")).find(|k| self.dom.vals.contains_key(k));
                let e = match k {
                    Some(k) => {
                        let null = if jql::NEVER_EMPTY.contains(&field.as_str()) { Null::Impossible } else { Null::NeverMatches };
                        self.val(w, *reader, &k, null).is_none()
                    }
                    None => {
                        let key = mix(fnv(field), mix(self.ver(w, *reader), 90 + *reader as u64));
                        self.boolean(key, || format!("{field} is empty{SEP}{}", seen_by(*reader)))
                    }
                };
                e != *neg
            }
            Test::Atom { reader, text, tpl, label } => {
                let mut k = mix(fnv(text), self.tver(w, *reader, *tpl));
                if *tpl != Tpl::None {
                    k = mix(k, self.ver(w, *reader))
                }
                self.boolean(k, || if w.scope == 1 { label.clone() } else { format!("branch item: {label}") })
            }
            Test::Str { text, lits, neg, tpl } => {
                let k = mix(fnv(text), self.tver(w, Reader::Smart, *tpl));
                let d = self.dom;
                let all = d.of(&format!("str {text}"));
                let p = self.or.get(k, all.len() + 1, || text.clone(), |p| all.get(p).map(|s| format!("{s:?}")).unwrap_or(OTHER.into()));
                all.get(p).is_some_and(|v| lits.contains(v)) != *neg
            }
            Test::Same { a, b, neg, tpl } => {
                let k = mix(mix(fnv(a), fnv(b)), self.tver(w, Reader::Smart, *tpl));
                self.boolean(k, || format!("{a} equals {b}")) != *neg
            }
        }
    }
    fn emit(&mut self, h: u64, e: &Eff) {
        self.out.trace.push(h);
        if self.text {
            self.out.fx.push((None, e.raw.clone()))
        }
        self.say(&e.nice, &e.raw)
    }
    fn say(&mut self, nice: &str, raw: &str) {
        if self.text {
            self.out.text.push(nice.into());
            self.out.raw.push(raw.into())
        }
    }

    fn seq(&mut self, w: &mut World, b: &[X]) -> Flow {
        for x in b {
            match x {
                X::Cond(t) => {
                    self.pay(1);
                    if !self.t(w, t) {
                        return if self.sem.stop_rule { Flow::StopRule } else { Flow::StopPath };
                    }
                }
                X::Act { role, steps, acts, eff, tpl, writes, event, mark } => {
                    self.pay(*steps);
                    if let Some(m) = mark {
                        self.out.trace.push(mix(*m, w.scope))
                    }
                    if *acts {
                        if self.in_branch {
                            self.out.item_acted = true
                        } else {
                            self.out.acted = true
                        }
                    }
                    let argv = if matches!(tpl, Tpl::None | Tpl::Fixed) { 1 } else { self.tver(w, Reader::Smart, *tpl) };
                    match role {
                        Role::Log => {
                            for e in eff {
                                self.emit(mix(mix(e.h, argv), w.scope), e)
                            }
                        }
                        Role::Context => {
                            for e in eff {
                                w.ctx = mix(w.ctx, mix(e.h, argv));
                                if self.text {
                                    self.out.fx.push((Some(e.var.clone()), e.raw.clone()))
                                }
                                self.say(&e.nice, &e.raw)
                            }
                        }
                        Role::Refetch => {
                            for e in eff {
                                self.say(&e.nice, &e.raw)
                            }
                            if self.sem.havoc {
                                w.live = mix(w.live, 0x7efe7c4);
                                w.flive = w.live
                            }
                            w.snap = w.live;
                            w.fsnap = w.flive;
                            w.snap_over = w.over.clone();
                        }
                        Role::Act => {
                            for x in eff {
                                let e = mix(mix(x.h, argv), w.scope);
                                self.emit(e, x);
                                w.ctx = mix(w.ctx, e);
                                if self.sem.havoc || !writes.is_empty() {
                                    w.live = mix(w.live, e)
                                }
                                if self.sem.havoc {
                                    w.flive = w.live
                                }
                            }
                            for wr in writes {
                                let (f, v) = match wr {
                                    Write::Lit(f, l) => (f.clone(), Ok(l.clone())),
                                    Write::Unknown(f) => (f.clone(), Err(w.live)),
                                    Write::All => {
                                        w.flive = mix(w.flive, w.live);
                                        w.over.clear();
                                        continue;
                                    }
                                };
                                // the same field spelled in another namespace becomes unknown, not unchanged
                                let base = f.split('/').next().unwrap_or(&f).to_string();
                                for ns in NS {
                                    w.over.push((format!("{base}/{ns}"), Err(w.live)))
                                }
                                if v.is_ok() {
                                    w.over.push((f, v));
                                }
                            }
                            if *event {
                                self.out.trace.push(mix(3, w.scope));
                                if self.text {
                                    self.out.fx.push((None, "event".into()))
                                }
                                self.say("Jira announces \"work item updated\"", "event")
                            }
                        }
                    }
                }
                X::If(blocks, mark) => {
                    self.pay(1);
                    if let Some(m) = mark {
                        self.out.trace.push(mix(*m, w.scope))
                    }
                    for (any, cs, body) in blocks {
                        let mut ok = cs.is_empty() || !*any;
                        for (i, c) in cs.iter().enumerate() {
                            self.pay(1);
                            if i > 0 {
                                *(if self.in_branch { &mut self.out.item_extra } else { &mut self.out.extra }) += 1
                            }
                            let r = self.t(w, c);
                            if r == *any {
                                ok = r;
                                break;
                            }
                        }
                        if ok {
                            if let Flow::StopRule = self.seq(w, body) {
                                return Flow::StopRule;
                            }
                            break;
                        }
                    }
                }
                X::Branch { key, label, member, tpl, body } => {
                    self.pay(1);
                    let mut iw = w.clone();
                    let k = mix(mix(*key, w.ctx), self.tver(w, Reader::Smart, *tpl));
                    iw.scope = mix(w.scope, k);
                    iw.snap = w.live;
                    iw.fsnap = w.flive;
                    iw.snap_over = vec![];
                    iw.over = vec![]; // items are loaded when the branch starts
                                      // after an earlier action the search index may lag: what the JQL saw is not what a condition inside sees
                    let mut found = iw.clone();
                    if self.sem.havoc && w.live != 7 {
                        let lag = mix(w.live, 0x1a6);
                        (found.live, found.snap, found.flive, found.fsnap) = (lag, lag, lag, lag);
                    }
                    let outer = std::mem::replace(&mut self.in_branch, true);
                    if self.t(&found, member) {
                        let (n, m) = (self.out.trace.len(), self.out.text.len());
                        let f = self.out.fx.len();
                        let _ = self.seq(&mut iw, body);
                        if self.out.fx.len() > f {
                            self.out.fx.insert(f, (None, format!("branch {key}")))
                        }
                        let tr: Vec<u64> = self.out.trace.drain(n..).collect();
                        if !tr.is_empty() {
                            let h = tr.iter().fold(mix(k, 5), |a, b| mix(a, *b));
                            self.out.trace.push(h);
                        }
                        if self.text && self.out.text.len() > m {
                            let (l, r) = (self.out.text.split_off(m), self.out.raw.split_off(m));
                            self.say(&format!("{label}: {}", l.join("; ")), &format!("{key} {}", r.join("; ")))
                        }
                    }
                    self.in_branch = outer;
                    // the branch as a whole is one event for whatever runs after it (its body may have edited this very item)
                    let e = mix(*key, body_hash(body));
                    w.ctx = mix(w.ctx, e);
                    w.live = mix(w.live, e);
                    w.flive = mix(w.flive, e);
                    w.over.clear();
                }
            }
        }
        Flow::Go
    }
    pub fn run(mut self, p: &Prog) -> Out {
        let mut w = World { scope: 1, live: 7, snap: 7, flive: 7, fsnap: 7, ctx: 7, over: vec![], snap_over: vec![] };
        let gate = p.gate.iter().all(|t| self.t(&w, t));
        if gate {
            self.out.ran = true;
            let _ = self.seq(&mut w, &p.body);
        }
        self.out
    }
}
/// Identity of a branch for its successors: its actions only, so removing a proven-redundant condition keeps it.
fn body_hash(b: &[X]) -> u64 {
    b.iter().fold(9, |h, x| match x {
        X::Act { eff, .. } => eff.iter().fold(h, |a, e| mix(a, e.h)),
        X::If(bs, _) => bs.iter().fold(h, |a, b| mix(a, body_hash(&b.2))),
        X::Branch { body, .. } => mix(h, body_hash(body)),
        X::Cond(_) => h,
    })
}

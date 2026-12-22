//! rewrite/report.rs - what a search for shorter versions returns.
use crate::verify::{PathCost, Verdict};
use serde::Serialize;
use serde_json::Value;

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
pub enum Profile {
    /// only shapes seen in real exports, no index-consistency assumption
    Strict,
    /// + condition in any single-item issue trigger, + issue-fields condition -> JQL, assumes JQL index = item fields
    Extended,
}

/// Component ids touched by a rewrite, in the order of the rule.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Diff {
    pub removed: Vec<String>,
    pub added: Vec<String>,
    pub changed: Vec<String>,
}
#[derive(Clone, Debug, Serialize)]
pub struct Applied {
    pub rewrite: &'static str,
    pub site: String,
    pub diff: Diff,
    pub saves: PathCost,
    pub assumptions: Vec<&'static str>,
    pub verdict: Verdict,
}
/// A cheaper candidate that the validator did not prove.
#[derive(Clone, Debug, Serialize)]
pub struct Refused {
    pub rewrite: &'static str,
    pub site: String,
    pub touches: Vec<String>,
    pub proof: Verdict,
}
/// A rewrite that was not even tried, and why.
#[derive(Clone, Debug, Serialize)]
pub struct Skipped {
    pub rewrite: &'static str,
    pub site: String,
    pub touches: Vec<String>,
    pub reason: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct Report {
    pub after: Value,
    pub applied: Vec<Applied>,
    pub refused: Vec<Refused>,
    pub skipped: Vec<Skipped>,
    pub blockers: Vec<(String, String)>,
    pub end_to_end: Option<Verdict>,
}

pub const LIFT: &str = "lift-condition";
pub const MERGE_JQL: &str = "merge-jql";
pub const PUSH: &str = "push-to-branch-jql";
pub const MERGE_EDITS: &str = "merge-edits";
pub const DROP: &str = "drop-redundant";
pub const FLATTEN: &str = "flatten-if";

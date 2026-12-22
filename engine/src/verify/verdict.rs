//! verify/verdict.rs - the three answers of the checker.
use super::path_cost::PathCost;
use crate::exec::{Reason, Stop};
use serde::Serialize;

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Given {
    pub name: String,
    pub value: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct Witness {
    pub given: Vec<Given>,
    pub before: Vec<String>,
    pub after: Vec<String>,
    pub model: String,
}

/// Serialises to `Proof` of contracts.ts.
#[derive(Clone, Debug, Serialize)]
#[serde(tag = "verdict", rename_all = "lowercase")]
pub enum Verdict {
    /// `cases` = leaves of the decision tree summed over all `models` (readings of Jira).
    Proven {
        cases: usize,
        models: usize,
        assumptions: Vec<&'static str>,
        #[serde(skip)]
        never_costs_more: bool,
        #[serde(skip)]
        saves: PathCost,
    },
    Refuted {
        witness: Witness,
    },
    Unknown {
        reason: Reason,
        #[serde(rename = "componentId", skip_serializing_if = "String::is_empty")]
        component: String,
        detail: String,
    },
}
impl Verdict {
    pub fn proven(&self) -> bool {
        matches!(self, Verdict::Proven { .. })
    }
    pub fn name(&self) -> &'static str {
        match self {
            Verdict::Proven { .. } => "PROVEN",
            Verdict::Refuted { .. } => "REFUTED",
            Verdict::Unknown { .. } => "UNKNOWN",
        }
    }
}
impl From<Stop> for Verdict {
    fn from(s: Stop) -> Verdict {
        Verdict::Unknown { reason: s.reason, component: s.component, detail: s.detail }
    }
}
pub(super) fn unknown(reason: Reason, component: impl Into<String>, detail: impl Into<String>) -> Verdict {
    Stop::new(reason, component, detail).into()
}

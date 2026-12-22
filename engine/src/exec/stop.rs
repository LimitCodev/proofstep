//! exec/stop.rs - why the checker can't tell.
use serde::Serialize;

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
pub(super) type Res<T> = Result<T, Stop>;

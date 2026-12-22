//! verify/limits.rs - how much work one check may do, and the names of its assumptions.

/// Decision-tree leaves allowed per reading of Jira. Above it the answer is "unknown", never "proven".
pub const STATE_CAP: usize = 20_000;
/// Leaves one verification or one optimisation may consume when the caller sets no budget.
pub const FUEL: u64 = 3_000_000;

pub const NO_EDIT: &str = "no-concurrent-edit";
pub const TRIGGER_DATA: &str = "trigger-sees-same-data";
pub const BRANCH_ITEMS: &str = "branch-items-stable";
pub const EDITS_OK: &str = "edits-succeed";
/// Only the extended profile needs it; the app never turns that profile on.
pub const FRESH_INDEX: &str = "jql-index-fresh";

thread_local! { pub(super) static LEAVES: std::cell::Cell<u64> = const { std::cell::Cell::new(0) }; }
/// Leaves explored so far on this thread; used as deterministic fuel instead of a clock.
pub fn leaves() -> u64 {
    LEAVES.with(|c| c.get())
}

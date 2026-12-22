//! looks for versions of a rule with fewer steps.
mod diff;
mod drop;
mod flatten;
mod lift;
mod merge_edits;
mod merge_jql;
mod optimize;
mod push;
mod push_trigger;
mod report;
mod sites;
mod text;
pub use diff::diff;
pub use optimize::{optimize, optimize_in};
pub use report::{Applied, Diff, Profile, Refused, Report, Skipped, DROP, FLATTEN, LIFT, MERGE_EDITS, MERGE_JQL, PUSH};
pub use sites::{seq_mut, sequences};

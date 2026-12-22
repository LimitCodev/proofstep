//! the rule as Jira exports it.
mod canon;
mod keys;
mod kind;
mod node;
mod node_access;
mod rule;
mod triggers;
pub use canon::canon;
pub use keys::{NEUTRAL, PLUMBING};
pub use kind::{Kind, T_CMP, T_EDIT, T_IF, T_IFBLOCK, T_ISSUE, T_JQL, T_LOG, T_REFETCH, T_RELATED, T_TRANS};
pub use node::Node;
pub use rule::Rule;
pub use triggers::{lifts, EXTENDED, OBSERVED};

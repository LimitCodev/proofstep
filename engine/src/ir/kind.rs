//! ir/kind.rs - what each component of a rule is, and the type names Jira gives them.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Trigger,
    Condition,
    IfElse,
    IfBlock,
    Action,
    Branch,
    Opaque,
}

pub const T_IF: &str = "jira.condition.container.block";
pub const T_IFBLOCK: &str = "jira.condition.if.block";
pub const T_JQL: &str = "jira.jql.condition";
pub const T_ISSUE: &str = "jira.issue.condition";
pub const T_CMP: &str = "jira.comparator.condition";
pub const T_EDIT: &str = "jira.issue.edit";
pub const T_TRANS: &str = "jira.issue.transition";
pub const T_LOG: &str = "codebarrel.action.log";
pub const T_REFETCH: &str = "jira.issue.refresh.issue";
pub const T_RELATED: &str = "jira.issue.related";

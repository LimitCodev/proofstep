//! ir/triggers.rs - triggers that may hold a condition.

/// Triggers for which a condition inside the trigger was observed in a real export.
pub const OBSERVED: [&str; 4] =
    ["jira.issue.field.changed", "jira.multiple.issue.event", "jira.issue.event.trigger:transitioned", "jira.issue.event.trigger:created"];
pub const EXTENDED: [&str; 5] = [
    "jira.issue.event.trigger:commented",
    "jira.issue.event.trigger:updated",
    "jira.issue.event.trigger:assigned",
    "jira.issue.event.trigger:moved",
    "jira.issue.event.trigger:comment_edited",
];

/// Was a condition ever seen inside this trigger type?
pub fn lifts(ty: &str) -> bool {
    OBSERVED.contains(&ty) || EXTENDED.contains(&ty)
}

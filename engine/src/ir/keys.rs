//! ir/keys.rs - keys of a rule that do not change what it does.

/// Keys that say where a node sits or how the editor saved it, never what it does. Anything else that is not
/// null takes part in the comparison (see `extra`).
pub const PLUMBING: [&str; 6] = ["id", "parentId", "conditionParentId", "checksum", "optimisedIds", "newComponent"];

/// Rule-level keys that do not change what a run does: identity, dates, who may see or edit the rule, labels.
/// Keep in step with `NEUTRAL` in envelope.ts.
pub const NEUTRAL: [&str; 23] = [
    "id",
    "idUuid",
    "uuid",
    "clientKey",
    "name",
    "description",
    "state",
    "created",
    "updated",
    "authorAccountId",
    "authorKey",
    "collaborators",
    "labels",
    "tags",
    "partitionId",
    "checksum",
    "currentVersionId",
    "draftId",
    "writeAccessType",
    "readAccessType",
    "editRestrictions",
    "trigger",
    "components",
];

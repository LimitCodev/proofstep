//! verify/path_cost.rs - the steps of one path.
use crate::exec::Out;
use serde::Serialize;

/// Billed steps of one path. `per_item` is multiplied by the items a branch selects.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct PathCost {
    pub base: u32,
    #[serde(rename = "perItem")]
    pub per_item: u32,
}

pub(super) fn path_cost(o: &Out) -> PathCost {
    if o.billed(1) == 0 {
        PathCost::default()
    } else {
        PathCost { base: 1 + o.steps, per_item: o.item_steps }
    }
}

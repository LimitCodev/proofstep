//! exec/tpl.rs - how a text depends on the world.

/// How a text with smart values depends on the world.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tpl {
    None,
    Fixed,
    Mutable,
    Volatile(u64),
}

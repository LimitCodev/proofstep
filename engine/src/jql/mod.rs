//! reads the part of JQL the checker understands.
mod clause;
mod fields;
mod lex;
mod operand;
mod operator;
mod parser;
mod safe;
mod spaces;
mod tree;
pub use fields::{no_value, norm_field, NEVER_EMPTY};
pub use parser::parse;
pub use safe::{composable, wrappable};
pub use tree::Jql;

#[cfg(test)]
mod tests;

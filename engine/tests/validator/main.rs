//! Attempts to fool the validator. Every pair here is wrong on purpose unless the name says `ok_`.
mod blocks;
#[path = "../common/mod.rs"]
mod common;
mod helpers;
mod hidden_reads;
mod order;
mod rewrites;

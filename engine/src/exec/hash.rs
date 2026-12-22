//! exec/hash.rs - short fingerprints of what a run did.
use std::hash::{DefaultHasher, Hasher};

/// SipHash with a fixed key, so the same text gives the same value in every run. With a simpler hash (FNV), two
/// different texts with the same value can be written on purpose, and that would be a false "proven".
pub fn digest(s: &str) -> u64 {
    let mut h = DefaultHasher::new();
    h.write(s.as_bytes());
    h.finish()
}
pub(super) fn mix(a: u64, b: u64) -> u64 {
    (a ^ b.rotate_left(23)).wrapping_mul(0x9E3779B97F4A7C15).rotate_left(31) ^ a
}

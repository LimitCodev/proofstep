//! exec/out.rs - what one run did, and what it cost.
use super::reader::Reader;

/// A field value that a run read, kept only in text mode to tell possible states from impossible ones.
#[derive(Clone, Debug)]
pub struct Fact {
    pub scope: u64,
    pub when: u64,
    pub field: String,
    pub reader: Reader,
    /// literals the value was compared with, and the one it has (`len` = another value, `None` = empty)
    pub lits: Vec<String>,
    pub pick: Option<usize>,
}
/// (field, namespace, alias)
pub(super) fn split_field(f: &str) -> (&str, &str, Option<&str>) {
    let mut p = f.splitn(3, '/');
    (p.next().unwrap_or(f), p.next().unwrap_or(""), p.next())
}
impl Fact {
    /// Can one real work item give both answers? Unknown when they name the value in different ways.
    pub fn clashes(&self, o: &Fact) -> bool {
        let ((f, ns, alias), (g, ms, blias)) = (split_field(&self.field), split_field(&o.field));
        if self.scope != o.scope || self.when != o.when || f != g || (self.reader == o.reader && self.field == o.field) {
            return false;
        }
        match (self.pick, o.pick) {
            (None, None) => false,
            (Some(a), Some(b)) if ns == ms && (alias.is_some() || blias.is_some()) && alias != blias => {
                a < self.lits.len() && b < o.lits.len()
            }
            (Some(a), Some(b)) if ns == ms => a != b,
            _ => true,
        }
    }
}

#[derive(Clone, Default, Debug)]
pub struct Out {
    pub trace: Vec<u64>,
    pub text: Vec<String>,
    pub raw: Vec<String>,
    /// text mode: exact effects, and variables as (name, text)
    pub fx: Vec<(Option<String>, String)>,
    pub facts: Vec<Fact>,
    /// steps outside / inside branches (inside: for ONE arbitrary item that the branch could select)
    pub steps: u32,
    pub item_steps: u32,
    /// of those, the 2nd, 3rd... condition of one path: Atlassian's page may count the whole block as one step
    pub extra: u32,
    pub item_extra: u32,
    pub acted: bool,
    pub item_acted: bool,
    pub ran: bool,
}
impl Out {
    /// Billed steps when every branch selects `n` items like this one. A run without actions is free.
    pub fn billed(&self, n: u32) -> u32 {
        if !self.ran || !(self.acted || (n > 0 && self.item_acted)) {
            0
        } else {
            1 + self.steps + n * self.item_steps
        }
    }
    /// Steps spent on one item, billed or not: another item of the same run may be the one that acts.
    pub fn of_item(&self, many: bool) -> [u32; 2] {
        let (steps, extra) = if many { (self.steps, self.extra) } else { (0, 0) };
        [steps + self.item_steps, (steps + self.item_steps).saturating_sub(extra + self.item_extra)]
    }
    /// The same run if a block of conditions is billed once.
    pub fn billed_by_block(&self, n: u32) -> u32 {
        self.billed(n).saturating_sub(self.extra + n * self.item_extra)
    }
}

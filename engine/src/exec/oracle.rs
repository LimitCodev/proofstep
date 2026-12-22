//! exec/oracle.rs - walks every combination of choices, one run at a time.

#[derive(Clone, Debug)]
pub struct Choice {
    pub key: u64,
    pub name: String,
    pub n: usize,
    pub pick: usize,
    pub shown: String,
}

/// Depth-first enumeration by replay: a run reads variables, unseen ones are appended with pick 0.
#[derive(Default)]
pub struct Oracle {
    pub stack: Vec<Choice>,
}
impl Oracle {
    pub(super) fn get(&mut self, key: u64, n: usize, name: impl FnOnce() -> String, show: impl Fn(usize) -> String) -> usize {
        if let Some(c) = self.stack.iter_mut().find(|c| c.key == key) {
            if c.shown.is_empty() {
                c.shown = show(c.pick)
            }
            return c.pick;
        }
        self.stack.push(Choice { key, name: name(), n, pick: 0, shown: show(0) });
        0
    }
    /// Move to the next leaf. False when the space is exhausted.
    pub fn advance(&mut self) -> bool {
        while let Some(c) = self.stack.last_mut() {
            if c.pick + 1 < c.n {
                c.pick += 1;
                c.shown.clear();
                return true;
            }
            self.stack.pop();
        }
        false
    }
    pub fn weight(&self) -> f64 {
        self.stack.iter().map(|c| 1.0 / c.n as f64).product()
    }
}

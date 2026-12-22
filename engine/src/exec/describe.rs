//! exec/describe.rs - a reading of Jira in plain English, for a counterexample.
use super::reader::Reader;
use super::sem::Sem;

pub(super) fn seen_by(r: Reader) -> &'static str {
    match r {
        Reader::Jql => "as JQL sees it",
        Reader::Issue => "as field conditions see it",
        Reader::Smart => "as smart values see it",
    }
}

impl Sem {
    /// Plain-English reading of Jira used by a witness. `n` = how many readings were relevant for the pair.
    pub fn describe(&self, n: usize) -> String {
        if n <= 1 {
            return "every reading of Jira we check".into();
        }
        let l = |b| {
            if b {
                "right away"
            } else {
                "only after a re-fetch"
            }
        };
        let see = if self.live == [self.live[0]; 3] {
            format!("later components see edits {}", l(self.live[0]))
        } else {
            format!(
                "edits are seen by JQL {}, by field conditions {}, by smart values {}",
                l(self.live[0]),
                l(self.live[1]),
                l(self.live[2])
            )
        };
        format!("{see}; a false condition inside a path stops {}", if self.stop_rule { "the whole rule" } else { "that path" })
    }
}

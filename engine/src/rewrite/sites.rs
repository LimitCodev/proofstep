//! rewrite/sites.rs - the places of a rule where a rewrite can apply.
use super::report::Skipped;
use crate::ir::{Kind, Node, Rule};

pub(super) type Path = Vec<usize>;
pub(super) struct Cand {
    pub(super) rewrite: &'static str,
    pub(super) site: String,
    pub(super) rule: Rule,
    pub(super) assume: Vec<&'static str>,
}

pub fn seq_mut<'a>(r: &'a mut Rule, p: &[usize]) -> &'a mut Vec<Node> {
    let mut s = &mut r.components;
    for i in p {
        s = &mut s[*i].children;
    }
    s
}
pub(super) fn seq<'a>(r: &'a Rule, p: &[usize]) -> &'a Vec<Node> {
    let mut s = &r.components;
    for i in p {
        s = &s[*i].children;
    }
    s
}
/// Every list of components that runs in sequence.
pub fn sequences(r: &Rule) -> Vec<Path> {
    fn go(s: &[Node], p: &Path, out: &mut Vec<Path>) {
        out.push(p.clone());
        for (i, n) in s.iter().enumerate() {
            let mut q = p.clone();
            q.push(i);
            match n.kind {
                Kind::Branch => go(&n.children, &q, out),
                Kind::IfElse => {
                    for (b, bl) in n.children.iter().enumerate() {
                        let mut k = q.clone();
                        k.push(b);
                        go(&bl.children, &k, out)
                    }
                }
                _ => {}
            }
        }
    }
    let mut out = vec![];
    go(&r.components, &vec![], &mut out);
    out
}
pub(super) fn at(p: &[usize], i: usize) -> String {
    let mut s = String::from("components");
    for x in p {
        s += &format!("[{x}]");
    }
    s + &format!("[{i}]")
}

pub(super) fn skip(skipped: &mut Vec<Skipped>, rewrite: &'static str, site: String, touches: Vec<String>, why: &str) {
    skipped.push(Skipped { rewrite, site, touches, reason: why.into() })
}

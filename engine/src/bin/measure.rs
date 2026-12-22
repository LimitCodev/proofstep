//! Reads [[repo, rule], ...] and prints one JSON line per rule.
use engine::{ir::*, mutate, rewrite::*, verify::*};
use serde_json::{json, Value};
use std::{io::Write, time::Instant};

fn main() {
    let path = std::env::args().nth(1).expect("usage: measure corpus.json [--mutants]");
    let mut pairs: Option<std::fs::File> =
        std::env::args().skip_while(|a| a != "--pairs").nth(1).map(|p| std::fs::File::create(p).unwrap());
    let quiet = std::env::args().any(|a| a == "--quiet-site");
    let muts = std::env::args().any(|a| a == "--mutants");
    // cases per verification; the default is the one of the app
    let budget: u64 = std::env::args().skip_while(|a| a != "--budget").nth(1).map_or(FUEL, |b| b.parse().unwrap());
    let all: Vec<(String, Value)> = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    if std::env::args().any(|a| a == "--fields") {
        return fields(&all);
    }
    for (i, (repo, rule)) in all.iter().enumerate() {
        let text = rule.to_string();
        let parsed = Rule::parse(rule);
        let mut o = json!({"i": i, "repo": repo, "roundtrip": parsed.as_ref().map(|r| byte_equal(&r.print(), &text)).unwrap_or(false), "bytes": text.len()});
        o["blockers"] = json!(parsed.as_ref().map(|r| r.blockers()).unwrap_or_else(|e| vec![(String::new(), e.clone())]));
        if let Ok(r) = &parsed {
            let mut n = 0;
            r.walk(&mut |_| n += 1);
            o["nodes"] = json!(n);
        }
        o["self"] = json!(verify(rule, rule, false));
        for (k, p, l) in [("strict", Profile::Strict, false), ("extended", Profile::Extended, true)] {
            let t = Instant::now();
            let r = optimize_in(rule, p, quiet, budget).unwrap();
            let us = t.elapsed().as_secs_f64() * 1e6;
            if let (Some(f), false) = (&mut pairs, r.applied.is_empty()) {
                writeln!(f, "{}", json!({"i": i, "op": k, "quiet": quiet, "verdict": "PROVEN", "before": rule, "after": r.after})).unwrap();
            }
            o[k] = json!({"us": us, "before": cost(rule, l).ok(), "after": cost(&r.after, l).ok(), "end": r.end_to_end, "refused": r.refused, "skipped": r.skipped,
                "applied": r.applied.iter().map(|a| json!([a.rewrite, a.site])).collect::<Vec<_>>()});
        }
        if muts {
            let t = Instant::now();
            o["mutants"] = json!(mutate::mutants(rule)
                .iter()
                .map(|m| {
                    let v = verify_within(rule, &m.rule, engine::exec::Ctx { link: false, quiet_site: quiet }, budget);
                    if let Some(f) = &mut pairs {
                        writeln!(
                            f,
                            "{}",
                            json!({"i": i, "op": m.op, "site": m.site, "verdict": v.name(), "before": rule, "after": m.rule})
                        )
                        .unwrap();
                    }
                    json!([
                        m.op,
                        m.site,
                        v.name(),
                        match &v {
                            Verdict::Unknown { reason, detail, .. } => format!("{reason:?}: {detail}"),
                            _ => String::new(),
                        }
                    ])
                })
                .collect::<Vec<_>>());
            o["mutants_us"] = json!(t.elapsed().as_secs_f64() * 1e6);
        }
        println!("{o}");
    }
}

/// One line per single-key change, four threads: [rule, op, site, verdict, reason, same texts?].
fn fields(all: &[(String, Value)]) {
    std::thread::scope(|s| {
        for t in 0..4 {
            s.spawn(move || {
                for (i, (_, rule)) in all.iter().enumerate().filter(|(i, _)| i % 4 == t) {
                    let Verdict::Proven { cases, .. } = verify(rule, rule, false) else { continue };
                    // the few rules with a huge tree are sampled
                    for m in mutate::fields(rule).into_iter().step_by(1 + cases / 2_000) {
                        let v = verify(rule, &m.rule, false);
                        let (reason, same) = match &v {
                            Verdict::Unknown { reason, .. } => (format!("{reason:?}"), false),
                            Verdict::Refuted { witness: w } => (String::new(), w.before == w.after),
                            _ => (String::new(), false),
                        };
                        println!("{}", json!([i, m.op, m.site, v.name(), reason, same]));
                    }
                }
            });
        }
    });
}

/// Same bytes, key order included (`Value` equality ignores it).
fn byte_equal(v: &Value, text: &str) -> bool {
    let printed = v.to_string();
    printed == text
}

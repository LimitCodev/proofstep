//! JSON in, JSON out: the calls that the app can make.
mod analyze;
mod cost;
mod warnings;

use self::analyze::analyze;
use self::cost::cost;
use self::warnings::opaque;
use crate::exec::{Ctx, PRICING_MODEL};
use crate::ir::Rule;
use crate::verify::{verify_within, FUEL};
use serde_json::{json, Value};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn dispatch(input: &[u8]) -> Vec<u8> {
    let out = match serde_json::from_slice::<Value>(input) {
        Ok(v) => handle(&v),
        Err(_) => Err("BAD_INPUT"),
    };
    match out {
        Ok(result) => json!({"ok": true, "version": VERSION, "result": result}),
        Err(error) => json!({"ok": false, "error": error}),
    }
    .to_string()
    .into_bytes()
}

pub(super) fn handle(v: &Value) -> Result<Value, &'static str> {
    let budget = match &v["budget"] {
        Value::Null => FUEL,
        b => b.as_u64().ok_or("BAD_INPUT")?.min(10 * FUEL),
    };
    let quiet = match &v["quietSite"] {
        Value::Null => false,
        b => b.as_bool().ok_or("BAD_INPUT")?,
    };
    let rule = |k: &str| {
        if v[k].is_object() && Rule::parse(&v[k]).is_ok() {
            Ok(&v[k])
        } else {
            Err("NOT_A_RULE")
        }
    };
    match v["op"].as_str() {
        Some("version") => Ok(json!({"engine": VERSION, "pricingModel": PRICING_MODEL})),
        Some("verify") => Ok(json!(verify_within(rule("before")?, rule("after")?, Ctx { link: false, quiet_site: quiet }, budget))),
        Some("explain") => {
            let l = rule("logic")?;
            Ok(json!({"cost": cost(l, budget).map_err(|_| ()).ok(), "opaque": opaque(l)}))
        }
        Some("analyze") => analyze(rule("logic")?, quiet, budget),
        _ => Err("BAD_INPUT"),
    }
}

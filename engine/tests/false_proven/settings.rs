//! Settings that were once not compared.
use crate::common::*;
use crate::helpers::*;
use serde_json::json;

#[test]
fn connection_and_schema_version() {
    let r = sample();
    for n in [
        "/trigger",
        "/components/0",
        "/components/1",
        "/components/1/children/0",
        "/components/1/children/0/children/0",
        "/components/2",
        "/components/2/children/0",
    ] {
        differs(&r, &format!("{n}/connectionId"), json!("other"));
        differs(&r, &format!("{n}/schemaVersion"), json!(99));
        differs(&r, &format!("{n}/someFutureKey"), json!({"on": true}));
    }
}

#[test]
fn values_nobody_read_before() {
    let r = sample();
    differs(&r, "/components/0/value/selectedFieldType", json!("other"));
    differs(&r, "/components/0/value/newFlag", json!(true));
    differs(&r, "/components/0/value/selectedField/newFlag", json!(true));
    differs(&r, "/components/0/value/compareValue/multiValue", json!(true));
    differs(&r, "/components/0/value/compareValue/newFlag", json!(1));
    differs(&r, "/components/1/value/newFlag", json!(1));
    differs(&r, "/components/1/children/0/value/newFlag", json!(1));
    differs(&r, "/components/1/children/0/children/0/value/operations/0/fieldType", json!("other"));
    differs(&r, "/components/1/children/0/children/0/value/operations/0/newFlag", json!(1));
    differs(&r, "/components/1/children/0/children/0/value/operations/0/field/newFlag", json!(1));
    differs(&created(vec![cmp("{{a}}", "EQUALS", "1"), comment("x")]), "/components/0/value/newFlag", json!(1));
    differs(&created(vec![refetch(), comment("x")]), "/components/0/value/delayMs", json!(5000));
    differs(&r, "/trigger/children", json!([comment("hidden")]));
}

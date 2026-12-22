import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import { Vault } from '../shared/vault';
import { pair } from '../shared/same';
import { toLogic } from '../shared/envelope';
const rules=JSON.parse(readFileSync('fixtures/sample-export.json','utf8')).rules;
test('mask twice = mask once, unmask restores',()=>{for(const r of rules){const v=new Vault(),a=v.mask(toLogic(r)),b=v.mask(a);assert.deepEqual(b,a);assert.deepEqual(v.unmask(a),toLogic(r))}});
test('token inside a comment is hidden and restored',()=>{const v=new Vault();const c={comment:'call with Bearer abc123def456ghi and {{issue.key}} token=s3cr3tvalue99 ok'};const m=JSON.stringify(v.mask(c));assert.ok(!m.includes('abc123def456ghi')&&!m.includes('s3cr3tvalue99')&&m.includes('{{issue.key}}')&&m.includes('call with'));assert.deepEqual(v.unmask(v.mask(c)),c)});
test('plain text untouched',()=>{const v=new Vault();const c={comment:'Merged: {{pullRequest.title}} key decisions, basic plan'};assert.deepEqual(v.mask(c),c)});
test('a different token is a different text',()=>{const v=new Vault();assert.notDeepEqual(v.mask({c:'Bearer abc123def456ghi'}),v.mask({c:'Bearer abc123def456ghj'}))});
test('token glued to a smart value is restored',()=>{const v=new Vault();const c={comment:'Bearer abc123def456ghi{{issue.key}} and Bearer abc123def456ghi{{now}}'};const m=v.mask(c);assert.ok(!JSON.stringify(m).includes('abc123'));assert.deepEqual(v.unmask(m),c)});

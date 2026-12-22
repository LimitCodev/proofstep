// src/index.ts - the handlers named in manifest.yml
import Resolver from '@forge/resolver';
import { handlers } from './resolvers';

const resolvers = new Resolver();
for (const [name, run] of Object.entries(handlers())) resolvers.define(name, run);

export const resolver = resolvers.getDefinitions();
export { explainCost, optimizeRule, verifyRule } from './actions';
export { reviewRule } from './actions/review-rule';

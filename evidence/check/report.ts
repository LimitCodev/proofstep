// evidence/check/report.ts - what a batch finds.
import type { Logic } from '../../shared/contracts';
import type { Reading, World } from '../interpreter/types';

export interface Problem { kind: 'FALSE PROVEN' | 'UNSOUND REWRITE' | 'WRONG COST' | 'DEARER REWRITE' | 'NOT SYMMETRIC' | 'NOT DETERMINISTIC' | 'SELF REFUTED'; seed: number; detail: string; before?: Logic; after?: Logic; quietSite?: boolean; world?: World; reading?: Reading }
export type Counts = Record<string, number>;
export interface Report { counts: Counts; problems: Problem[]; unconfirmed: number[] }

/** Cases per call. The product allows ten times more; some generated rules would then take 20 s each. */
export const BUDGET = 300_000;

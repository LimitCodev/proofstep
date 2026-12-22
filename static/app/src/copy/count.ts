// Numbers as people read them.
export const n = (x: number) => x.toLocaleString('en-US');
export const rules = (x: number) => `${n(x)} ${x === 1 ? 'rule' : 'rules'}`;

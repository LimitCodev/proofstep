// Every text a person can read is in this folder. These two write the numbers in it.
export const n = (x: number) => x.toLocaleString('en-US');
export const rules = (x: number) => `${n(x)} ${x === 1 ? 'rule' : 'rules'}`;

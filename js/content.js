// 内蔵問題の置き場所（Lemma と同じ形の差し込み口）。ARCHIMEDA の問題はすべて data/ から読むので、ここは空
export const FILE_VERSION = '0.1.0';
export const SUBJECTS = [];
export const UNITS = [];
export const LEVELS = {};
export const CARDS = [];
export const PROBLEMS = [];
export const cardById = {};
export const problemById = {};
export const unitById = {};
export const subjectById = {};
export function problemsFor() { return []; }
export function unitOf() { return null; }
export function subjectOf() { return null; }

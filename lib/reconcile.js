import { toRecord, assemblePersonaBlock } from './format.js';
import { parsePersonaBlock } from './parse.js';

/** Native text wins. An excluded section the native text no longer carries is kept (and stays excluded). */
export function reconcile(previous, nativeText) {
    const text = String(nativeText ?? '');
    if (previous && assemblePersonaBlock(previous) === text) {
        return { record: toRecord(previous), nativeText: text };
    }
    const parsed = parsePersonaBlock(text);
    const prev = previous ? toRecord(previous) : null;
    const record = { ...parsed };
    for (const [key, flag] of [['relationships', 'relationshipsExcluded'], ['history', 'historyExcluded']]) {
        if (prev && prev[flag] && prev[key] && !parsed[key]) {
            record[key] = prev[key];
            record[flag] = true;
        } else if (parsed[key]) {
            record[flag] = false;
        } else {
            record[key] = '';
            record[flag] = false;
        }
    }
    const final = toRecord(record);
    return { record: final, nativeText: assemblePersonaBlock(final) };
}

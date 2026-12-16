import { toRecord, assemblePersonaBlock, isLegacyRecord, SECTIONS, LEGACY_SECTIONS, STORE_ONLY_FIELDS } from './format.js';
import { parsePersonaBlock, parseLegacyBlock, isCurrentLayout, fromLegacy } from './parse.js';

/** Native text wins. An excluded section the native text no longer carries is kept (and stays excluded). */
export function reconcile(previous, nativeText) {
    const text = String(nativeText ?? '');
    if (isLegacyRecord(previous) && !isCurrentLayout(text)) return convertLegacy(previous, text);
    if (previous && assemblePersonaBlock(previous) === text) {
        return { record: toRecord(previous), nativeText: text };
    }
    const parsed = parsePersonaBlock(text);
    const prev = previous ? toRecord(previous) : null;
    const record = { ...parsed };
    for (const { key, flag } of SECTIONS) {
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
    // Subbot settings aren't in the native text, so they always carry over.
    if (prev) for (const key of STORE_ONLY_FIELDS) record[key] = prev[key];
    const final = toRecord(record);
    return { record: final, nativeText: assemblePersonaBlock(final) };
}

/**
 * A persona whose store and native text are both pre-2026-12-15: read the old layout with the old record's
 * excluded sections (as above), then convert (old Description -> Personality, old Appearance -> Description).
 * Works with or without an Appearance block in the text; an excluded Appearance comes from the store, so it
 * isn't lost (it moves into Description, which has no Exclude).
 */
function convertLegacy(previous, text) {
    const parsed = parseLegacyBlock(text);
    const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');
    const old = { ...parsed };
    for (const { key, flag } of LEGACY_SECTIONS) {
        const keep = Boolean(previous[flag]) && trimmed(previous[key]) && !parsed[key];
        old[key] = keep ? trimmed(previous[key]) : (parsed[key] ?? '');
        old[flag] = Boolean(keep);
    }
    const record = fromLegacy(old);
    // An excluded Appearance becomes the (always included) Description; the other sections keep their flags.
    for (const key of STORE_ONLY_FIELDS) record[key] = previous[key];
    const final = toRecord(record);
    return { record: final, nativeText: assemblePersonaBlock(final) };
}

import { toRecord, SECTIONS, NOTES_SECTIONS, STORE_ONLY_FIELDS } from './format.js';
import { readNotes, joinDistinct } from './notes.js';
import { isOldLayout, hasOldTags } from './oldLayout.js';
import { parsePersonaText } from './parse.js';

/** A stored record from before 2026-12-15 has `appearance` and no `personality`; its text may predate the tags. */
const isLegacyStore = (stored) => Object.hasOwn(stored, 'appearance') && !Object.hasOwn(stored, 'personality');

/** A stored record in today's fields. Before 2026-12-30 there was a Description, which is now Appearance. */
export function upgradeStored(stored) {
    if (!stored) return null;
    if (Object.hasOwn(stored, 'other')) return toRecord(stored);
    if (isLegacyStore(stored)) return toRecord({ ...stored, personality: stored.description });
    return toRecord({ ...stored, appearance: stored.description });
}

/** What our store says a Notes section holds. Before 2.2 only an excluded section was missing from the text. */
function storedNotes(stored, prev, { key, flag }) {
    if (!stored) return '';
    if (Object.hasOwn(stored, flag)) return prev[flag] ? '' : prev[key];
    return stored[`${key}Excluded`] ? prev[key] : '';
}

/**
 * The persona's record, read from its text and MuseBox Notes: they win, wherever they were edited. Only what those
 * can't carry comes from the store: the excluded Room (kept while the text has none) and the store-only fields.
 * Reading never changes the text or the Notes.
 * @param {string|null} [notes] null when they aren't known: the store's copy is used
 * @param {{ repairName?: string }} [options] see parsePersonaText
 */
export function reconcile(stored, text, notes = null, options = {}) {
    const legacy = Boolean(stored) && isLegacyStore(stored);
    const before2612 = legacy && !/\[\{\{user\}\}'s (DESCRIPTION|PERSONALITY)\]/.test(text);
    // The old version could bury a section in the text while the player retyped and excluded it: both are kept, newest first.
    const converting = options.repairName !== undefined || needsConversion(stored, text);
    const record = parsePersonaText(text, { ...options, before2612 });
    const prev = upgradeStored(stored);
    const kept = notes === null ? null : readNotes(notes);
    for (const section of SECTIONS) {
        const { key, flag, inNotes } = section;
        if (!inNotes) {
            if (prev?.[flag] && prev[key] && (converting || !record[key])) {
                record[key] = joinDistinct(prev[key], record[key]);
                record[flag] = true;
            }
        } else if (record[flag]) {
            if (converting && !prev?.notesReady) record[key] = joinDistinct(storedNotes(stored, prev, section), record[key]);
        } else {
            // A section Notes doesn't have yet only counts until this persona has been moved there.
            const own = storedNotes(stored, prev, section);
            record[key] = !kept ? own : prev?.notesReady ? kept[key] : joinDistinct(own, kept[key]);
            // Ticked before anything was written: it stays ticked.
            record[flag] = Boolean(prev?.[flag]) && !record[key];
        }
    }
    record.notesReady = prev ? prev.notesReady : true;
    if (!prev) return toRecord(record);
    // The old Appearance could be excluded; it can't any more, so its text comes back.
    if (legacy && stored.appearanceExcluded && (before2612 || !record.appearance)) record.appearance = joinDistinct(prev.appearance, record.appearance);
    for (const key of STORE_ONLY_FIELDS) record[key] = prev[key];
    return toRecord(record);
}

/** Still in a layout from before 2.2: old tags, or the three sections in the persona text by default. */
export function needsConversion(stored, text) {
    return isOldLayout(text) || Boolean(stored && !stored.notesReady);
}

/** Leaves the three sections out of the active persona, which is the default since 2.2. */
export function moveToNotes(record) {
    return { ...record, notesReady: true, ...Object.fromEntries(NOTES_SECTIONS.map(({ flag }) => [flag, false])) };
}

/** Still old, or with leftovers of old tags that are too broken for the automatic conversion. */
export function needsRepair(stored, text, name) {
    return needsConversion(stored, text) || hasOldTags(text, name);
}

/** The persona in today's layout, however much of the old one is left. */
export function repair(stored, text, notes, name) {
    const record = reconcile(stored, text, notes, { repairName: name });
    // A section only the repair finds in the text: Notes may have one as well, and saving would replace it.
    const plain = parsePersonaText(text);
    const kept = readNotes(notes ?? '');
    for (const { key, flag } of NOTES_SECTIONS) if (record[flag] && !plain[flag]) record[key] = joinDistinct(record[key], kept[key]);
    return moveToNotes(record);
}

export const MODULE_NAME = 'Weyland-Persona';
export const AGE_MIN = 19;
export const AGE_MAX = 90;
/** Subbot roster summary limit, in characters. */
export const SUMMARY_MAX = 100;
/** Subbot roster Room / Location limit: the roster line is in every prompt. */
export const LOCATION_MAX = 100;

export const EMPTY_RECORD = Object.freeze({
    fullName: '', age: null, gender: '', pronouns: '', species: '', degree: '', description: '',
    appearance: '', appearanceExcluded: false, room: '', roomExcluded: false,
    relationships: '', relationshipsExcluded: false, history: '', historyExcluded: false,
    // Subbot-only: never part of the persona block.
    subbot: false, subbotLocation: '', subbotSummary: '',
});

const RULE = '='.repeat(20);
export const END_MARKER = `${RULE}\nEnd {{user}}'s Character Info\n${RULE}`;
export const SECRETS_BLOCK = "PROTECT {{user}}'s SECRETS!\n- {{char}} and other NPCs do not know everything about {{user}}.\n- Refer to {{user}}'s relationships (if defined) for guidance on who knows what about {{user}}.\n- Let {{user}} choose when and how much to reveal about themselves.";
export const APPEARANCE_OPEN = "[{{user}}'s APPEARANCE]";
export const APPEARANCE_CLOSE = "[END {{user}}'s APPEARANCE]";
export const ROOM_OPEN = "[{{user}}'s ROOM]";
export const ROOM_CLOSE = "[END {{user}}'s ROOM]";
export const RELATIONSHIPS_OPEN = "[{{user}}'s RELATIONSHIPS]";
export const RELATIONSHIPS_CLOSE = "[END {{user}}'s RELATIONSHIPS]";
export const HISTORY_OPEN = "[{{user}}'s HISTORY]";
export const HISTORY_CLOSE = "[END {{user}}'s HISTORY]";

/** Optional bracketed sections, in block order (after Description). Each has an Exclude flag. */
export const SECTIONS = Object.freeze([
    { key: 'appearance', flag: 'appearanceExcluded', open: APPEARANCE_OPEN, close: APPEARANCE_CLOSE },
    { key: 'room', flag: 'roomExcluded', open: ROOM_OPEN, close: ROOM_CLOSE },
    { key: 'relationships', flag: 'relationshipsExcluded', open: RELATIONSHIPS_OPEN, close: RELATIONSHIPS_CLOSE },
    { key: 'history', flag: 'historyExcluded', open: HISTORY_OPEN, close: HISTORY_CLOSE },
].map(Object.freeze));

/** Fields that live only in the store: the persona block never carries them, so read-back can't recover them. */
export const STORE_ONLY_FIELDS = Object.freeze(['subbot', 'subbotLocation', 'subbotSummary']);

const STRING_FIELDS = [
    'fullName', 'gender', 'pronouns', 'species', 'degree', 'description', ...SECTIONS.map(s => s.key),
    'subbotLocation', 'subbotSummary',
];

/** Merge a partial record over EMPTY_RECORD: strings trimmed, flags boolean, age an integer in range or null. */
export function toRecord(partial) {
    const merged = { ...EMPTY_RECORD, ...(partial ?? {}) };
    for (const key of STRING_FIELDS) {
        merged[key] = typeof merged[key] === 'string' ? merged[key].trim() : '';
    }
    const { age } = merged;
    merged.age = Number.isInteger(age) && age >= AGE_MIN && age <= AGE_MAX ? age : null;
    for (const { flag } of SECTIONS) merged[flag] = Boolean(merged[flag]);
    merged.subbot = Boolean(merged.subbot);
    // Roster fields share one line in the roster: line breaks become spaces.
    const oneLine = (text) => text.replace(/\s*[\r\n]+\s*/g, ' ');
    merged.subbotSummary = oneLine(merged.subbotSummary).slice(0, SUMMARY_MAX).trim();
    merged.subbotLocation = oneLine(merged.subbotLocation).slice(0, LOCATION_MAX).trim();
    return merged;
}

/**
 * Assemble the single persona text block from a record.
 * @param {{ location?: boolean }} [options] location: add ROOM/LOCATION under DEGREE (subbots only, never native)
 */
export function assemblePersonaBlock(record, { location = false } = {}) {
    const r = toRecord(record);
    const parts = [];

    const header = [];
    if (r.fullName) header.push(`FULL NAME: ${r.fullName}`);
    if (r.age !== null) header.push(`AGE: {{getvar::${r.age}YO}} ({{getvar::MCY}})`);
    if (r.gender) header.push(r.pronouns ? `GENDER: ${r.gender} (${r.pronouns})` : `GENDER: ${r.gender}`);
    else if (r.pronouns) header.push(`PRONOUNS: ${r.pronouns}`);
    if (r.species) header.push(`SPECIES: ${r.species}`);
    if (r.degree) header.push(`DEGREE: ${r.degree}`);
    if (location && r.subbotLocation) header.push(`ROOM/LOCATION: ${r.subbotLocation}`);
    if (header.length) parts.push(header.join('\n'));

    if (r.description) parts.push(r.description);
    for (const { key, flag, open, close } of SECTIONS) {
        if (r[key] && !r[flag]) parts.push(`${open}\n${r[key]}\n${close}`);
    }
    // The secrets reminder belongs to History, which is the last section.
    if (r.history && !r.historyExcluded) parts.push(SECRETS_BLOCK);
    if (parts.length) parts.push(END_MARKER);
    return parts.join('\n\n');
}

/** Parse the age input. Blank is valid (null); otherwise an integer in [AGE_MIN, AGE_MAX]. */
export function normalizeAge(raw) {
    const text = String(raw ?? '').trim();
    if (text === '') return { ok: true, value: null };
    if (!/^\d+$/.test(text)) return { ok: false };
    const value = Number(text);
    return value >= AGE_MIN && value <= AGE_MAX ? { ok: true, value } : { ok: false };
}

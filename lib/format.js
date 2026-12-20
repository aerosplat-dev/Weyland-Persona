export const MODULE_NAME = 'Weyland-Persona';
export const AGE_MIN = 19;
export const AGE_MAX = 90;
/** Subbot roster summary limit, in characters. */
export const SUMMARY_MAX = 100;
/** Subbot roster Room / Location limit: the roster line is in every prompt. */
export const LOCATION_MAX = 100;

export const EMPTY_RECORD = Object.freeze({
    fullName: '', age: null, gender: '', pronouns: '', species: '', degree: '', description: '',
    personality: '', personalityExcluded: false, room: '', roomExcluded: false,
    relationships: '', relationshipsExcluded: false, history: '', historyExcluded: false,
    // Subbot-only: never part of the persona block.
    subbot: false, subbotLocation: '', subbotSummary: '',
    // Expression sets (spec §10): show the active persona in the right-hand side-character slot.
    sideExpressions: false,
});

const RULE = '='.repeat(20);
export const END_MARKER = `${RULE}\nEnd {{user}}'s Character Info\n${RULE}`;
export const SECRETS_BLOCK = "PROTECT {{user}}'s SECRETS!\n- {{char}} and other NPCs do not know everything about {{user}}.\n- Refer to {{user}}'s relationships (if defined) for guidance on who knows what about {{user}}.\n- Let {{user}} choose when and how much to reveal about themselves.";
export const DESCRIPTION_OPEN = "[{{user}}'s DESCRIPTION]";
export const DESCRIPTION_CLOSE = "[END {{user}}'s DESCRIPTION]";
export const PERSONALITY_OPEN = "[{{user}}'s PERSONALITY]";
export const PERSONALITY_CLOSE = "[END {{user}}'s PERSONALITY]";
export const ROOM_OPEN = "[{{user}}'s ROOM]";
export const ROOM_CLOSE = "[END {{user}}'s ROOM]";
export const RELATIONSHIPS_OPEN = "[{{user}}'s RELATIONSHIPS]";
export const RELATIONSHIPS_CLOSE = "[END {{user}}'s RELATIONSHIPS]";
export const HISTORY_OPEN = "[{{user}}'s HISTORY]";
export const HISTORY_CLOSE = "[END {{user}}'s HISTORY]";

const ROOM = { key: 'room', flag: 'roomExcluded', open: ROOM_OPEN, close: ROOM_CLOSE };
const RELATIONSHIPS = { key: 'relationships', flag: 'relationshipsExcluded', open: RELATIONSHIPS_OPEN, close: RELATIONSHIPS_CLOSE };
const HISTORY = { key: 'history', flag: 'historyExcluded', open: HISTORY_OPEN, close: HISTORY_CLOSE };

/** Optional bracketed sections, in block order (after Description). Each has an Exclude flag. */
export const SECTIONS = Object.freeze([
    { key: 'personality', flag: 'personalityExcluded', open: PERSONALITY_OPEN, close: PERSONALITY_CLOSE },
    ROOM, RELATIONSHIPS, HISTORY,
].map(Object.freeze));

/**
 * The pre-2026-12-15 layout, read only to convert it: Description unwrapped, then an Appearance block where
 * Personality now sits. Its Description became Personality and its Appearance became Description.
 */
export const LEGACY_APPEARANCE_OPEN = "[{{user}}'s APPEARANCE]";
export const LEGACY_APPEARANCE_CLOSE = "[END {{user}}'s APPEARANCE]";
export const LEGACY_SECTIONS = Object.freeze([
    { key: 'appearance', flag: 'appearanceExcluded', open: LEGACY_APPEARANCE_OPEN, close: LEGACY_APPEARANCE_CLOSE },
    ROOM, RELATIONSHIPS, HISTORY,
].map(Object.freeze));

/**
 * A stored record from before 2026-12-15: it still has `appearance` and no `personality`. Retired keys only
 * survive in records nothing has rewritten since, so this is how the store marks an unconverted persona.
 */
export function isLegacyRecord(record) {
    return Boolean(record) && Object.hasOwn(record, 'appearance') && !Object.hasOwn(record, 'personality');
}

/** Fields that live only in the store: the persona block never carries them, so read-back can't recover them. */
export const STORE_ONLY_FIELDS = Object.freeze(['subbot', 'subbotLocation', 'subbotSummary', 'sideExpressions']);

const STRING_FIELDS = [
    'fullName', 'gender', 'pronouns', 'species', 'degree', 'description', ...SECTIONS.map(s => s.key),
    'subbotLocation', 'subbotSummary',
];

/**
 * Merge a partial record over EMPTY_RECORD: strings trimmed, flags boolean, age an integer in range or null.
 * Only EMPTY_RECORD's keys are kept, so retired fields (e.g. `appearance`) drop out of stored records.
 */
export function toRecord(partial) {
    const source = partial ?? {};
    const merged = Object.fromEntries(Object.keys(EMPTY_RECORD).map(key => [key, Object.hasOwn(source, key) ? source[key] : EMPTY_RECORD[key]]));
    for (const key of STRING_FIELDS) {
        merged[key] = typeof merged[key] === 'string' ? merged[key].trim() : '';
    }
    const { age } = merged;
    merged.age = Number.isInteger(age) && age >= AGE_MIN && age <= AGE_MAX ? age : null;
    for (const { flag } of SECTIONS) merged[flag] = Boolean(merged[flag]);
    merged.subbot = Boolean(merged.subbot);
    merged.sideExpressions = Boolean(merged.sideExpressions);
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

    if (r.description) parts.push(`${DESCRIPTION_OPEN}\n${r.description}\n${DESCRIPTION_CLOSE}`);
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

export const MODULE_NAME = 'Weyland-Persona';
export const AGE_MIN = 19;
export const AGE_MAX = 90;
/** Subbot roster summary limit, in characters. */
export const SUMMARY_MAX = 100;
/** Subbot roster Room / Location limit: the roster line is in every prompt. */
export const LOCATION_MAX = 100;

export const EMPTY_RECORD = Object.freeze({
    fullName: '', age: null, gender: '', pronouns: '', species: '', degree: '',
    // Free text that fits no other field (persona text can be edited freely in MuseBox).
    other: '',
    room: '', roomExcluded: false,
    // Kept in MuseBox's Notes and only sent as a subbot, unless included in the active persona.
    personality: '', personalityIncluded: false, relationships: '', relationshipsIncluded: false,
    history: '', historyIncluded: false,
    // False until this persona's three sections were moved to Notes (records from before 2.2).
    notesReady: false,
    // Shared with MuseBox, which owns the outfit: we only read that one.
    appearance: '', outfit: '',
    // Subbot-only: never part of the persona block.
    subbot: false, subbotLocation: '', subbotSummary: '',
    // Expression sets (spec §10): show the active persona in the right-hand side-character slot.
    sideExpressions: false,
});


/**
 * `[Section]` headers, in block order, the way MuseBox writes them (a header line, no end tag). `flag` leaves a
 * section out of the persona text, or puts it in for the ones that live in Notes (`inNotes`).
 */
export const SECTIONS = Object.freeze([
    { key: 'personality', flag: 'personalityIncluded', header: '[Personality]', inNotes: true },
    { key: 'room', flag: 'roomExcluded', header: '[Room Description]' },
    { key: 'relationships', flag: 'relationshipsIncluded', header: '[Relationships]', inNotes: true },
    { key: 'history', flag: 'historyIncluded', header: '[History]', inNotes: true },
].map(Object.freeze));
export const NOTES_SECTIONS = Object.freeze(SECTIONS.filter(s => s.inNotes));
/** MuseBox adds these two after its Persona text, always last and in this order. */
export const APPEARANCE_HEADER = '[Appearance]';
export const OUTFIT_HEADER = '[Outfit]';

/** Fields that live only in the store: the persona block never carries them, so read-back can't recover them. */
export const STORE_ONLY_FIELDS = Object.freeze(['subbot', 'subbotLocation', 'subbotSummary', 'sideExpressions']);

const STRING_FIELDS = [
    'fullName', 'gender', 'pronouns', 'species', 'degree', 'other', ...SECTIONS.map(s => s.key), 'appearance', 'outfit',
    'subbotLocation', 'subbotSummary',
];

/**
 * Merge a partial record over EMPTY_RECORD: strings trimmed, flags boolean, age an integer in range or null.
 * Only EMPTY_RECORD's keys are kept, so retired fields (e.g. `description`) drop out of stored records.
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
    merged.notesReady = Boolean(merged.notesReady);
    merged.subbot = Boolean(merged.subbot);
    merged.sideExpressions = Boolean(merged.sideExpressions);
    // Roster fields share one line in the roster: line breaks become spaces.
    const oneLine = (text) => text.replace(/\s*[\r\n]+\s*/g, ' ');
    merged.subbotSummary = oneLine(merged.subbotSummary).slice(0, SUMMARY_MAX).trim();
    merged.subbotLocation = oneLine(merged.subbotLocation).slice(0, LOCATION_MAX).trim();
    return merged;
}

/**
 * MuseBox's Persona text: the header lines, then free text, then our sections. Appearance and Outfit are not
 * part of it; MuseBox keeps those separately.
 * @param {{ subbot?: boolean }} [options] subbot: with ROOM/LOCATION under DEGREE and every section kept in Notes
 */
export function assembleBase(record, { subbot = false } = {}) {
    const r = toRecord(record);
    const parts = [];

    const header = [];
    if (r.fullName) header.push(`FULL NAME: ${r.fullName}`);
    if (r.age !== null) header.push(`AGE: {{getvar::${r.age}YO}} ({{getvar::MCY}})`);
    if (r.gender) header.push(r.pronouns ? `GENDER: ${r.gender} (${r.pronouns})` : `GENDER: ${r.gender}`);
    else if (r.pronouns) header.push(`PRONOUNS: ${r.pronouns}`);
    if (r.species) header.push(`SPECIES: ${r.species}`);
    if (r.degree) header.push(`DEGREE: ${r.degree}`);
    if (subbot && r.subbotLocation) header.push(`ROOM/LOCATION: ${r.subbotLocation}`);
    if (header.length) parts.push(header.join('\n'));

    if (r.other) parts.push(r.other);
    for (const { key, flag, header: open, inNotes } of SECTIONS) {
        if (r[key] && (inNotes ? subbot || r[flag] : !r[flag])) parts.push(`${open}\n${r[key]}`);
    }
    return parts.join('\n\n');
}

/** Joins the three pieces exactly like MuseBox's describe(). Nothing may follow the outfit: MuseBox finds its own fields by the end of the text. */
export function joinPersonaText({ base, appearance, outfit }) {
    return [base, appearance && `${APPEARANCE_HEADER}\n${appearance}`, outfit && `${OUTFIT_HEADER}\n${outfit}`]
        .filter(Boolean).join('\n\n');
}

/** The whole persona text of a record. */
export function assemblePersonaText(record, options) {
    const { appearance, outfit } = toRecord(record);
    return joinPersonaText({ base: assembleBase(record, options), appearance, outfit });
}

/** Parse the age input. Blank is valid (null); otherwise an integer in [AGE_MIN, AGE_MAX]. */
export function normalizeAge(raw) {
    const text = String(raw ?? '').trim();
    if (text === '') return { ok: true, value: null };
    if (!/^\d+$/.test(text)) return { ok: false };
    const value = Number(text);
    return value >= AGE_MIN && value <= AGE_MAX ? { ok: true, value } : { ok: false };
}

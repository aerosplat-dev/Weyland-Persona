export const MODULE_NAME = 'Weyland-Persona';
export const AGE_MIN = 19;
export const AGE_MAX = 90;

export const EMPTY_RECORD = Object.freeze({
    fullName: '', age: null, gender: '', pronouns: '', species: '', description: '',
    relationships: '', relationshipsExcluded: false, history: '', historyExcluded: false,
});

const RULE = '='.repeat(20);
export const END_MARKER = `${RULE}\nEnd {{user}}'s Character Info\n${RULE}`;
export const SECRETS_BLOCK = "PROTECT {{user}}'s SECRETS!\n- {{char}} and other NPCs do not know everything about {{user}}.\n- Refer to {{user}}'s relationships (if defined) for guidance on who knows what about {{user}}.\n- Let {{user}} choose when and how much to reveal about themselves.";
export const RELATIONSHIPS_OPEN = "[{{user}}'s RELATIONSHIPS]";
export const RELATIONSHIPS_CLOSE = "[END {{user}}'s RELATIONSHIPS]";
export const HISTORY_OPEN = "[{{user}}'s HISTORY]";
export const HISTORY_CLOSE = "[END {{user}}'s HISTORY]";

const STRING_FIELDS = ['fullName', 'gender', 'pronouns', 'species', 'description', 'relationships', 'history'];

/** Merge a partial record over EMPTY_RECORD: strings trimmed, flags boolean, age an integer in range or null. */
export function toRecord(partial) {
    const merged = { ...EMPTY_RECORD, ...(partial ?? {}) };
    for (const key of STRING_FIELDS) {
        merged[key] = typeof merged[key] === 'string' ? merged[key].trim() : '';
    }
    const { age } = merged;
    merged.age = Number.isInteger(age) && age >= AGE_MIN && age <= AGE_MAX ? age : null;
    merged.relationshipsExcluded = Boolean(merged.relationshipsExcluded);
    merged.historyExcluded = Boolean(merged.historyExcluded);
    return merged;
}

/** Assemble the single persona text block from a record. */
export function assemblePersonaBlock(record) {
    const r = toRecord(record);
    const parts = [];

    const header = [];
    if (r.fullName) header.push(`FULL NAME: ${r.fullName}`);
    if (r.age !== null) header.push(`AGE: {{getvar::${r.age}YO}} ({{getvar::MCY}})`);
    if (r.gender) header.push(r.pronouns ? `GENDER: ${r.gender} (${r.pronouns})` : `GENDER: ${r.gender}`);
    else if (r.pronouns) header.push(`PRONOUNS: ${r.pronouns}`);
    if (r.species) header.push(`SPECIES: ${r.species}`);
    if (header.length) parts.push(header.join('\n'));

    if (r.description) parts.push(r.description);
    if (r.relationships && !r.relationshipsExcluded) {
        parts.push(`${RELATIONSHIPS_OPEN}\n${r.relationships}\n${RELATIONSHIPS_CLOSE}`);
    }
    const hasHistory = Boolean(r.history) && !r.historyExcluded;
    if (hasHistory) {
        parts.push(`${HISTORY_OPEN}\n${r.history}\n${HISTORY_CLOSE}`);
        parts.push(SECRETS_BLOCK);
    }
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

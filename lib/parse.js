import {
    AGE_MIN, AGE_MAX, END_MARKER, SECRETS_BLOCK, HISTORY_OPEN, HISTORY_CLOSE, SECTIONS, LEGACY_SECTIONS,
    LEGACY_APPEARANCE_OPEN, DESCRIPTION_OPEN, DESCRIPTION_CLOSE, PERSONALITY_OPEN, toRecord,
} from './format.js';

const AGE_LINE = /^AGE: \{\{getvar::(\d+)YO\}\} \(\{\{getvar::MCY\}\}\)$/;

function stripSuffix(text, suffix) {
    return text.endsWith(suffix) ? text.slice(0, -suffix.length).trim() : text;
}

/** Strip a trailing open..close block; returns { text, body } (body null when no block). */
function stripBlock(text, open, close) {
    if (!text.endsWith(close)) return { text, body: null };
    const needle = open + '\n';
    let at = text.lastIndexOf(needle);
    while (at !== -1 && !(at === 0 || text.slice(at - 2, at) === '\n\n')) {
        at = at === 0 ? -1 : text.lastIndexOf(needle, at - 1);
    }
    if (at === -1 || at + needle.length > text.length - close.length) return { text, body: null };
    const body = text.slice(at + needle.length, text.length - close.length).trim();
    return { text: text.slice(0, at).trim(), body };
}

/**
 * Read assembled persona text back into a record (excluded flags are always false).
 * Text in the pre-2026-12-15 layout (it has an Appearance block) is converted on the way in: its Description
 * becomes Personality and its Appearance becomes Description. Current text never has that block, so a
 * converted persona can't be swapped back.
 */
export function parsePersonaBlock(text) {
    const normalized = normalize(text);
    if (normalized.includes(LEGACY_APPEARANCE_OPEN)) {
        const legacy = parseLayout(normalized, LEGACY_SECTIONS, false);
        if (legacy.appearance) return fromLegacy(legacy);
    }
    return toRecord(parseLayout(normalized, SECTIONS, true));
}

/** Raw old-layout fields (`appearance` and all), for converting a persona whose store is still old. */
export function parseLegacyBlock(text) {
    return parseLayout(normalize(text), LEGACY_SECTIONS, false);
}

/** True when the text is in the current layout (it has a Description or Personality block). */
export function isCurrentLayout(text) {
    const t = normalize(text);
    return t.includes(DESCRIPTION_OPEN) || t.includes(PERSONALITY_OPEN);
}

/** Old fields to current: Description becomes Personality, Appearance becomes Description. */
export function fromLegacy({ appearance = '', description = '', appearanceExcluded, ...rest }) {
    return toRecord({ ...rest, description: appearance, personality: description });
}

// Lone CRs too: core reads the textarea back through jQuery val(), which drops every CR.
function normalize(text) {
    return String(text ?? '').replace(/\r\n?/g, '\n').trim();
}

/** The raw fields of one layout: `sections` in block order, History last; `wrapped` = Description in tags. */
function parseLayout(text, sections, wrapped) {
    let rest = stripSuffix(text, END_MARKER);

    const record = {};
    // The secrets block is ours only right after a History block; a hand-written one stays in Description.
    const withoutSecrets = stripSuffix(rest, SECRETS_BLOCK);
    const beforeSecrets = stripBlock(withoutSecrets, HISTORY_OPEN, HISTORY_CLOSE);
    const history = withoutSecrets !== rest && beforeSecrets.body !== null
        ? beforeSecrets
        : stripBlock(rest, HISTORY_OPEN, HISTORY_CLOSE);
    rest = history.text;
    if (history.body !== null) record.history = history.body;
    // The remaining sections, last to first (History is always last and was handled above).
    for (const { key, open, close } of sections.filter(s => s.key !== 'history').reverse()) {
        const block = stripBlock(rest, open, close);
        rest = block.text;
        if (block.body !== null) record[key] = block.body;
    }
    let wrappedDescription = '';
    if (wrapped) {
        const block = stripBlock(rest, DESCRIPTION_OPEN, DESCRIPTION_CLOSE);
        rest = block.text;
        if (block.body !== null) wrappedDescription = block.body;
    }

    const split = rest.indexOf('\n\n');
    const first = split === -1 ? rest : rest.slice(0, split);
    const header = parseHeader(first);
    if (header) {
        Object.assign(record, header);
        rest = split === -1 ? '' : rest.slice(split + 2);
    }
    // Untagged text (hand-written, or around the tags) still counts as Description.
    record.description = [rest.trim(), wrappedDescription].filter(Boolean).join('\n\n');
    return record;
}
/** A header paragraph exactly as assemblePersonaBlock writes it, or null (it then stays in Description). */
function parseHeader(paragraph) {
    if (!paragraph) return null;
    const out = {};
    const seen = new Set();
    for (const line of paragraph.split('\n')) {
        let m;
        let label;
        if ((m = /^FULL NAME: (.+)$/.exec(line))) {
            label = 'FULL NAME';
            out.fullName = m[1];
        } else if ((m = AGE_LINE.exec(line))) {
            const age = Number(m[1]);
            if (age < AGE_MIN || age > AGE_MAX) return null;
            label = 'AGE';
            out.age = age;
        } else if ((m = /^GENDER: (.+?)(?: \((.+)\))?$/.exec(line))) {
            label = 'GENDER';
            out.gender = m[1];
            if (m[2] !== undefined) out.pronouns = m[2];
        } else if ((m = /^PRONOUNS: (.+)$/.exec(line))) {
            label = 'PRONOUNS';
            out.pronouns = m[1];
        } else if ((m = /^SPECIES: (.+)$/.exec(line))) {
            label = 'SPECIES';
            out.species = m[1];
        } else if ((m = /^DEGREE: (.+)$/.exec(line))) {
            label = 'DEGREE';
            out.degree = m[1];
        } else return null;
        // A repeated label would lose a value; GENDER and PRONOUNS together are never assembled either.
        if (seen.has(label)) return null;
        seen.add(label);
    }
    if (seen.has('GENDER') && seen.has('PRONOUNS')) return null;
    return out;
}

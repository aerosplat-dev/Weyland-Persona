import {
    AGE_MIN, AGE_MAX, END_MARKER, SECRETS_BLOCK, RELATIONSHIPS_OPEN, RELATIONSHIPS_CLOSE,
    HISTORY_OPEN, HISTORY_CLOSE, toRecord,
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

/** Read assembled persona text back into a record (excluded flags are always false). */
export function parsePersonaBlock(text) {
    let rest = String(text ?? '').replace(/\r\n/g, '\n').trim();
    rest = stripSuffix(rest, END_MARKER);
    rest = stripSuffix(rest, SECRETS_BLOCK);

    const record = {};
    const history = stripBlock(rest, HISTORY_OPEN, HISTORY_CLOSE);
    rest = history.text;
    if (history.body !== null) record.history = history.body;
    const rels = stripBlock(rest, RELATIONSHIPS_OPEN, RELATIONSHIPS_CLOSE);
    rest = rels.text;
    if (rels.body !== null) record.relationships = rels.body;

    const split = rest.indexOf('\n\n');
    const first = split === -1 ? rest : rest.slice(0, split);
    const header = parseHeader(first);
    if (header) {
        Object.assign(record, header);
        rest = split === -1 ? '' : rest.slice(split + 2);
    }
    record.description = rest.trim();
    return toRecord(record);
}

function parseHeader(paragraph) {
    if (!paragraph) return null;
    const out = {};
    for (const line of paragraph.split('\n')) {
        let m;
        if ((m = /^FULL NAME: (.+)$/.exec(line))) out.fullName = m[1];
        else if ((m = AGE_LINE.exec(line))) {
            const age = Number(m[1]);
            if (age < AGE_MIN || age > AGE_MAX) return null;
            out.age = age;
        } else if ((m = /^GENDER: (.+?)(?: \((.+)\))?$/.exec(line))) {
            out.gender = m[1];
            if (m[2] !== undefined) out.pronouns = m[2];
        } else if ((m = /^PRONOUNS: (.+)$/.exec(line))) out.pronouns = m[1];
        else if ((m = /^SPECIES: (.+)$/.exec(line))) out.species = m[1];
        else return null;
    }
    return out;
}

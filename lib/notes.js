// Personality, Relationships and History inside MuseBox's private Notes. Everything else in Notes belongs to the
// user: it stays exactly as it is and is never shown, stored or sent by us.

import { NOTES_SECTIONS } from './format.js';

/** Any line starting with a [Header] ends the section above it, so a private "[Plot Ideas] …" never becomes part of History. */
const HEADER_LINE = /^\[[^\]\n]+\]/;
const KEYS = new Map(NOTES_SECTIONS.map(({ key, header }) => [header.toLowerCase(), key]));

// A field's own text may have such a line too. One space in front keeps it from ending the section.
const escape = (text) => text.replace(/^ *\[[^\]\n]+\]/gm, ' $&');
const unescape = (text) => text.replace(/^ ( *\[[^\]\n]+\])/gm, '$1');

/** Both texts; one of them when it already says everything. */
export const joinDistinct = (a, b) => (!b || a.includes(b) ? a : a ? `${a}\n\n${b}` : b);

/** Notes cut at the header lines: pieces that add up to the original. `key` is null for the user's own. */
function split(notes) {
    const chunks = [{ key: null, raw: '' }];
    for (const line of notes.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
        if (HEADER_LINE.test(line)) chunks.push({ key: KEYS.get(line.trim().toLowerCase()) ?? null, raw: line });
        else chunks.at(-1).raw += line;
    }
    return chunks;
}

const bodyOf = ({ raw }) => unescape(raw.slice(raw.indexOf('\n') + 1 || raw.length).replace(/\r\n?/g, '\n')).trim();

/** @returns {{ personality: string, relationships: string, history: string }} */
export function readNotes(notes) {
    const out = Object.fromEntries(NOTES_SECTIONS.map(({ key }) => [key, '']));
    for (const chunk of split(String(notes ?? ''))) {
        if (chunk.key) out[chunk.key] = joinDistinct(out[chunk.key], bodyOf(chunk));
    }
    return out;
}

/**
 * Notes with the record's sections in them, except those included in the active persona: a section is in one place.
 * @param {Set<string>} inText sections the persona text had until now. If Notes has one of those as well, it is a
 *   second text we never showed, so it is kept next to ours instead of replaced.
 */
export function writeNotes(notes, record, inText = new Set()) {
    const chunks = split(String(notes ?? ''));
    const before = readNotes(notes);
    let changed = false;
    NOTES_SECTIONS.forEach(({ key, flag, header }, order) => {
        const value = record[flag] ? '' : record[key];
        if (inText.has(key) ? !value || before[key].includes(value) : value === before[key]) return;
        changed = true;
        let at = chunks.findIndex(chunk => chunk.key === key);
        if (!inText.has(key)) {
            for (let i = chunks.length - 1; i > 0; i--) if (chunks[i].key === key) chunks.splice(i, 1);
        }
        if (!value) return;
        const later = NOTES_SECTIONS.slice(order + 1).map(s => s.key);
        if (at < 0) at = chunks.findIndex(chunk => later.includes(chunk.key));
        chunks.splice(at < 0 ? chunks.length : at, 0, { key, raw: `${header}\n${escape(value)}\n\n` });
    });
    if (!changed) return String(notes ?? '');
    return chunks.reduce((text, { raw }) => (text.trim() ? `${text.trimEnd()}\n\n${raw}` : raw), '').trimEnd();
}

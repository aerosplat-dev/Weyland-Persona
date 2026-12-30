import { AGE_MIN, AGE_MAX, SECTIONS, NOTES_SECTIONS, APPEARANCE_HEADER, OUTFIT_HEADER, toRecord } from './format.js';
import { isOldLayout, hasOldTags, tidyOldTags, readOldLayout } from './oldLayout.js';

// Lone CRs too: core reads the textarea back through jQuery val(), which drops every CR.
function normalize(text) {
    return String(text ?? '').replace(/\r\n?/g, '\n').trim();
}

/** Header text (lower case) to field. People type these in MuseBox, so case is ignored and [Room] works too. */
const HEADERS = new Map([
    ...SECTIONS.map(({ key, header }) => [header.toLowerCase(), key]),
    ['[room]', 'room'],
    [APPEARANCE_HEADER.toLowerCase(), 'appearance'],
    [OUTFIT_HEADER.toLowerCase(), 'outfit'],
]);

/**
 * Read persona text into a record: nothing excluded, and a Notes section found here is an included one. Text is never lost: a `[Header]` we don't
 * know stays in the section it sits in, and anything before the first section that isn't a header line is `other`.
 * @param {{ before2612?: boolean, repairName?: string }} [options] see readOldLayout; with the persona's name in
 *   `repairName`, broken old tags count too
 */
export function parsePersonaText(text, options = {}) {
    let normalized = normalize(text);
    const repair = options.repairName !== undefined && hasOldTags(normalized, options.repairName);
    if (repair) normalized = tidyOldTags(normalized, options.repairName).trim();
    const record = toRecord(repair || isOldLayout(normalized) ? readOldLayout(normalized, readCurrent, options) : readCurrent(normalized));
    for (const { key, flag } of NOTES_SECTIONS) record[flag] = Boolean(record[key]);
    return record;
}

function readCurrent(text) {
    const chunks = [{ key: null, lines: [] }];
    for (const line of text.split('\n')) {
        const key = HEADERS.get(line.trim().toLowerCase());
        if (key) chunks.push({ key, header: line, lines: [] });
        else chunks.at(-1).lines.push(line);
    }
    // MuseBox's outfit is always last. An [Outfit] with one of our sections after it was typed into the text.
    for (let i = chunks.length - 2; i > 0; i--) {
        if (chunks[i].key !== 'outfit') continue;
        chunks[i - 1].lines.push(chunks[i].header, ...chunks[i].lines);
        chunks.splice(i, 1);
    }
    const record = {};
    for (const { key, lines } of chunks.slice(1)) {
        record[key] = [record[key], lines.join('\n').trim()].filter(Boolean).join('\n\n');
    }
    return { ...record, ...readTop(chunks[0].lines.join('\n').trim()) };
}

const LABELS = new Map([['full name', 'fullName'], ['pronouns', 'pronouns'], ['species', 'species'], ['degree', 'degree']]);

/** One header line's fields; null when it isn't one, {} for a label with nothing after it. */
function readHeaderLine(line) {
    const m = /^\s*(full name|age|gender|pronouns|species|degree)\s*:\s*(.*?)\s*$/i.exec(line);
    if (!m) return null;
    const [, label, value] = m;
    if (!value) return {};
    if (/^age$/i.test(label)) {
        const age = Number(/^(?:\{\{getvar::(\d+)YO\}\}(?:\s*\(\{\{getvar::MCY\}\}\))?|(\d+))$/.exec(value)?.slice(1).find(Boolean) ?? NaN);
        return age >= AGE_MIN && age <= AGE_MAX ? { age } : null;
    }
    if (/^gender$/i.test(label)) {
        const [, gender, pronouns] = /^(.+?)(?: \((.+)\))?$/.exec(value);
        return pronouns === undefined ? { gender } : { gender, pronouns };
    }
    return { [LABELS.get(label.toLowerCase())]: value };
}

/**
 * The text above the first section. Header lines are read one by one, from the top until a paragraph without any,
 * so a line added by hand (say "HEIGHT: 6'3\"") stays in `other` and doesn't take its neighbours with it.
 */
function readTop(text) {
    const out = {};
    const kept = [];
    const paragraphs = text.split(/\n{2,}/);
    while (paragraphs.length) {
        const lines = paragraphs[0].split('\n').map(line => ({ line, fields: readHeaderLine(line) }));
        if (!lines.some(({ fields }) => fields)) break;
        paragraphs.shift();
        const rest = [];
        for (const { line, fields } of lines) {
            // A repeated label would lose a value, so the second one stays as text.
            if (fields && !Object.keys(fields).some(key => key in out)) Object.assign(out, fields);
            else rest.push(line);
        }
        if (rest.length) kept.push(rest.join('\n'));
    }
    out.other = [...kept, ...paragraphs].join('\n\n').trim();
    return out;
}

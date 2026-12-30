// The persona block this extension wrote before 2026-12-30: `[{{user}}'s SECTION] … [END {{user}}'s SECTION]`
// tags, a secrets reminder and an end marker. Read only, to convert it.

import { AGE_MIN, AGE_MAX } from './format.js';
import { joinDistinct } from './notes.js';

const RULE = '='.repeat(20);
export const END_MARKER = `${RULE}\nEnd {{user}}'s Character Info\n${RULE}`;

export const SECRETS_BLOCK = "PROTECT {{user}}'s SECRETS!\n- {{char}} and other NPCs do not know everything about {{user}}.\n- Refer to {{user}}'s relationships (if defined) for guidance on who knows what about {{user}}.\n- Let {{user}} choose when and how much to reveal about themselves.";

/** Old tag names to fields. Before 2026-12-15 APPEARANCE sat where PERSONALITY did, and the text above it was what is now Personality. */
const FIELDS = Object.freeze({
    DESCRIPTION: 'appearance', PERSONALITY: 'personality', APPEARANCE: 'appearance',
    ROOM: 'room', RELATIONSHIPS: 'relationships', HISTORY: 'history',
});
const NAMES = Object.keys(FIELDS);
const open = (name) => `[{{user}}'s ${name}]`;
const close = (name) => `[END {{user}}'s ${name}]`;

const AGE_LINE = /^AGE: \{\{getvar::(\d+)YO\}\} \(\{\{getvar::MCY\}\}\)$/;

/** Text with our old tags or end marker anywhere in it, including text MuseBox has since added to. */
export function isOldLayout(text) {
    const t = String(text ?? '').replace(/\r\n?/g, '\n');
    return t.includes(END_MARKER) || NAMES.some(name => t.includes(`${open(name)}\n`) && t.includes(close(name)));
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Old tags as an edit may have left them: one of a pair, another case, on a line with text, or with the persona's name filled in. */
function loosePatterns(name) {
    const owners = ['{{user}}', name].filter(Boolean).map(escapeRegex).join('|');
    return {
        tag: new RegExp(`\\[\\s*(END\\s+)?(${owners})['’]s\\s+(${NAMES.join('|')})\\s*\\]`, 'gi'),
        end: new RegExp(`^[ \\t]*End (?:${owners})['’]s Character Info[ \\t]*$`, 'gim'),
        secrets: new RegExp(escapeRegex(SECRETS_BLOCK).replaceAll("'", "['’]").replaceAll(escapeRegex('{{user}}'), () => `(?:${owners})`), 'gi'),
    };
}

// With a name instead of {{user}}, only capitals are ours: "[Kit's History]" is a heading anyone could write.
const isOurs = (owner, section) => owner.toLowerCase() === '{{user}}' || section === section.toUpperCase();

/** Any trace of the old layout, for the repair the user asks for. Needs the persona's name. */
export function hasOldTags(text, name) {
    const t = String(text ?? '').replace(/\r\n?/g, '\n');
    const { tag, end } = loosePatterns(name);
    return end.test(t) || [...t.matchAll(tag)].some(([, , owner, section]) => isOurs(owner, section));
}

/** The same text with every trace written as the old version did, each on lines of its own. */
export function tidyOldTags(text, name) {
    const { tag, end, secrets } = loosePatterns(name);
    return text
        .replace(secrets, '')
        .replace(tag, (all, ending, owner, section) => (isOurs(owner, section)
            ? `\n${(ending ? close : open)(section.toUpperCase())}\n` : all))
        .replace(/^[ \t]*={20}[ \t]*$/gm, '')
        .replace(end, () => END_MARKER);
}

/** A header paragraph exactly as the old block wrote it, or null (it then stays in the free text). */
function parseHeader(paragraph) {
    if (!paragraph) return null;
    const out = {};
    const seen = new Set();
    for (const line of paragraph.split('\n')) {
        let m;
        let label;
        if ((m = AGE_LINE.exec(line))) {
            const age = Number(m[1]);
            if (age < AGE_MIN || age > AGE_MAX) return null;
            label = 'AGE';
            out.age = age;
        } else if ((m = /^GENDER: (.+?)(?: \((.+)\))?$/.exec(line))) {
            label = 'GENDER';
            out.gender = m[1];
            if (m[2] !== undefined) out.pronouns = m[2];
        } else if ((m = /^(FULL NAME|PRONOUNS|SPECIES|DEGREE): (.+)$/.exec(line))) {
            label = m[1];
            out[{ 'FULL NAME': 'fullName', PRONOUNS: 'pronouns', SPECIES: 'species', DEGREE: 'degree' }[label]] = m[2];
        } else return null;
        if (seen.has(label)) return null;
        seen.add(label);
    }
    if (seen.has('GENDER') && seen.has('PRONOUNS')) return null;
    return out;
}

const TOKEN = new RegExp(`^[ \\t]*\\[(END )?\\{\\{user\\}\\}'s (${NAMES.join('|')})\\][ \\t]*$|^${escapeRegex(END_MARKER)}$`, 'gm');
/** Today's headers, which MuseBox or its user added to an old block. */
const NEW_HEADER = /^[ \t]*\[(?:personality|room(?: description)?|relationships|history|appearance|outfit)\][ \t]*$/im;

/**
 * Old text in the current fields: Description becomes Appearance (operator, 2026-12-30). MuseBox adds its sections
 * below the old end marker, and the old version then wrapped all of it into Description again, several times over
 * if it was saved several times. So the tags are followed one by one: nothing between them is dropped, missing
 * tags only end up next to their neighbour, and where a section exists twice the outermost (newest) comes first.
 * @param {string} text normalized, trimmed
 * @param {(text: string) => object} readCurrent reads text with today's headers
 * @param {{ before2612?: boolean }} [options] the text is from before 2026-12-15 although it has no Appearance block
 */
export function readOldLayout(text, readCurrent, { before2612 = false } = {}) {
    const top = before2612 || text.includes(open('APPEARANCE')) ? 'personality' : 'appearance';
    const pieces = [];
    const heads = [];
    /** Open sections, outermost first. Only DESCRIPTION holds others. */
    let stack = [];
    let previous = '';
    let at = 0;

    const depth = () => stack.filter(name => name === 'DESCRIPTION').length;
    const add = (key, value) => { if (value.trim()) pieces.push({ key, value: value.trim(), depth: depth() }); };

    /** Text outside a complete section. */
    function addLoose(key, chunk) {
        let rest = chunk.trim();
        if (previous === close('HISTORY') && rest.startsWith(SECRETS_BLOCK)) rest = rest.slice(SECRETS_BLOCK.length).trim();
        if (!previous || previous === open('DESCRIPTION')) {
            const split = rest.indexOf('\n\n');
            const header = parseHeader(split === -1 ? rest : rest.slice(0, split));
            if (header) {
                heads.push({ header, depth: depth() });
                rest = split === -1 ? '' : rest.slice(split + 2);
            }
        }
        const from = rest.search(NEW_HEADER);
        add(key, from === -1 ? rest : rest.slice(0, from));
        if (from === -1) return;
        for (const [field, value] of Object.entries(readCurrent(rest.slice(from).trim()))) if (value) add(field, value);
    }

    /** Where text that no section holds belongs. */
    function looseKey() {
        const inside = stack.at(-1);
        if (inside && inside !== 'DESCRIPTION') return FIELDS[inside];
        if (previous === END_MARKER) return 'other';
        if (inside) return 'appearance';
        return previous ? 'other' : top;
    }

    for (const match of text.matchAll(TOKEN)) {
        const [raw, ending, name] = match;
        const chunk = text.slice(at, match.index);
        at = match.index + raw.length;
        if (ending && name !== 'DESCRIPTION') {
            // Complete, or missing its opening tag: either way this text is that section.
            if (stack.at(-1) === name) add(FIELDS[name], chunk);
            else addLoose(FIELDS[name], chunk);
        } else addLoose(looseKey(), chunk);
        if (stack.at(-1) !== 'DESCRIPTION') stack.pop();
        if (name === 'DESCRIPTION') ending ? stack.pop() : stack.push(name);
        else if (name && !ending) stack.push(name);
        previous = raw.trim();
    }
    addLoose(looseKey(), text.slice(at));

    // Outfits can't be merged: the last one saved is worn, MuseBox still has the earlier ones.
    const record = {};
    for (const { header } of heads.sort((a, b) => b.depth - a.depth)) Object.assign(record, header);
    for (const { key, value } of pieces.sort((a, b) => a.depth - b.depth)) {
        if (key !== 'outfit') record[key] = value.includes(record[key] ?? '') ? value : joinDistinct(record[key], value);
    }
    const outfits = pieces.filter(({ key }) => key === 'outfit');
    record.outfit = outfits.filter(o => o.depth === outfits[0].depth).at(-1)?.value ?? '';
    return record;
}

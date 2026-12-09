// Non-active personas as subbots: an always-on roster line each, plus a name-keyed entry that loads the
// whole persona, set up like the official subbot entries. Entries exist only in memory, per scan.

import { toRecord, assemblePersonaBlock, SECRETS_BLOCK, END_MARKER } from './format.js';

/** The `world` our in-memory entries claim. Core keys activations by `${world}.${uid}`; no such file exists. */
export const SUBBOT_WORLD = 'Weyland-Persona subbots';
/** Right after the official Character Roster (150), so canonical characters come first; keyed entries stay at 100. */
export const ROSTER_ORDER = 151;
export const ROSTER_OPEN = '[MORE CHARACTERS]';
export const ROSTER_CLOSE = '[END MORE CHARACTERS]';
const ROSTER_INTRO = 'The following named characters also live on and around the campus.';

const RULE = '='.repeat(20);
const START_MARKER = `${RULE}\n{{user}}'s Character Info\n${RULE}`;

/** Core resolves both macros to the active persona; in a subbot they mean this persona. */
function asPersona(text, name) {
    return text.replace(/\{\{user\}\}|<user>/gi, () => name);
}

/**
 * The persona block as a subbot: framed by its own name, ROOM/LOCATION under DEGREE, no secrets rule (that one
 * is about the user). A persona with nothing else to say has no block, location or not.
 */
export function subbotBlock(record, name) {
    if (!assemblePersonaBlock(record)) return '';
    const block = assemblePersonaBlock(record, { location: true }).replace(`${SECRETS_BLOCK}\n\n${END_MARKER}`, END_MARKER);
    return block ? asPersona(`${START_MARKER}\n\n${block}`, name) : '';
}

export function rosterLine(record, name) {
    const r = toRecord(record);
    const parts = [
        r.species, r.gender, r.age === null ? '' : `{{getvar::${r.age}YO}}`, r.degree, r.subbotLocation, r.subbotSummary,
    ].filter(Boolean);
    return asPersona(parts.length ? `${name}: (${parts.join(', ')})` : name, name);
}

export function rosterText(lines) {
    return [ROSTER_OPEN, ROSTER_INTRO, ...lines, ROSTER_CLOSE].join('\n');
}

// Core treats a key shaped like this as a regex (parseRegexFromString), and expands macros in keys.
const REGEX_KEY = /^\/([\w\W]+?)\/([gimsuy]*)$/;
const unusableName = (name) => REGEX_KEY.test(name) || /\{\{|<user>/i.test(name);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True when `name` is a whole word (or words) of `other`: "Blake" in "Blake & Serra", any case. */
function nameWithin(name, other) {
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(name)}($|[^\\p{L}\\p{N}])`, 'iu').test(other);
}

/**
 * Opted-in personas that can be subbots right now, sorted by name. Skipped: the active persona; any persona
 * whose name is a reserved name or a whole word of one (the user, {{char}}, group members: their names
 * also prefix chat lines, which would trigger the subbot); blank or key-unsafe names; empty personas; and
 * repeats of a name already taken.
 * @param {{ names: Object<string,string>, activeId: string, reservedNames?: string[], getRecord: (id: string) => object|null }} options
 * @returns {{ id: string, name: string, record: object }[]}
 */
export function selectSubbots({ names, activeId, reservedNames = [], getRecord }) {
    const fold = (s) => String(s ?? '').trim().toLowerCase();
    const reserved = [names?.[activeId], ...reservedNames].map(n => String(n ?? '').trim()).filter(Boolean);
    const taken = new Set();
    const candidates = Object.entries(names ?? {})
        .map(([id, name]) => ({ id, name: String(name ?? '').trim() }))
        .filter(({ id, name }) => id !== activeId && name && !unusableName(name))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    const out = [];
    for (const { id, name } of candidates) {
        if (taken.has(fold(name)) || reserved.some(r => nameWithin(name, r))) continue;
        const stored = getRecord(id);
        if (!stored) continue;
        const record = toRecord(stored);
        if (!record.subbot || !assemblePersonaBlock(record)) continue;
        taken.add(fold(name));
        out.push({ id, name, record });
    }
    return out;
}

/** A stable positive uid per persona id (the roster is 0), so an entry keeps its identity across scans. */
function uidFor(id, used) {
    let h = 5381;
    for (const ch of String(id)) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
    let uid = (h % 2147483646) + 1;
    while (used.has(uid)) uid = (uid % 2147483646) + 1;
    used.add(uid);
    return uid;
}

/**
 * World Info entries for the subbots: the roster first, then one per subbot.
 * @param {{ id: string, name: string, record: object }[]} subbots
 * @param {object} template core's newWorldInfoEntryTemplate (every field a scan may read)
 */
export function buildSubbotEntries(subbots, template) {
    if (!subbots.length) return [];
    const base = {
        ...template,
        world: SUBBOT_WORLD,
        keysecondary: [],
        selective: true,
        selectiveLogic: 0,
        position: 1,
        depth: 4,
        disable: false,
        addMemo: true,
        // A persona's text never pulls anyone in (its Relationships name people); other lore may still pull it in.
        excludeRecursion: false,
        preventRecursion: true,
        delayUntilRecursion: false,
        group: '',
        sticky: 0,
        cooldown: 0,
        delay: 0,
        triggers: [],
        characterFilter: { isExclude: false, names: [], tags: [] },
    };
    const roster = {
        ...base,
        uid: 0,
        comment: 'Persona Roster',
        key: [],
        constant: true,
        order: ROSTER_ORDER,
        content: rosterText(subbots.map(({ name, record }) => rosterLine(record, name))),
    };
    const used = new Set([0]);
    const entries = subbots.map(({ id, name, record }) => ({
        ...base,
        uid: uidFor(id, used),
        comment: name,
        key: [...new Set([name, `!${name}`, `!${name.toLowerCase()}`])],
        constant: false,
        order: 100,
        scanDepth: 2,
        caseSensitive: false,
        content: subbotBlock(record, name),
    }));
    return [roster, ...entries];
}

import { toRecord } from '../lib/format.js';

// Verbatim copy of core parseRegexFromString (public/scripts/world-info.js).
export function parseRegexFromString(input) {
    let match = input.match(/^\/([\w\W]+?)\/([gimsuy]*)$/);
    if (!match) return null;
    let [, pattern, flags] = match;
    if (pattern.match(/(^|[^\\])\//)) return null;
    pattern = pattern.replace('\\/', '/');
    try { return new RegExp(pattern, flags); } catch (e) { return null; }
}

const RULE = '='.repeat(20);
export const OLD_END = `${RULE}\nEnd {{user}}'s Character Info\n${RULE}`;
export const OLD_SECRETS = "PROTECT {{user}}'s SECRETS!\n- {{char}} and other NPCs do not know everything about {{user}}.\n- Refer to {{user}}'s relationships (if defined) for guidance on who knows what about {{user}}.\n- Let {{user}} choose when and how much to reveal about themselves.";
export const oldTag = (name, body) => `[{{user}}'s ${name}]\n${body}\n[END {{user}}'s ${name}]`;

/** The block this extension wrote until 2026-12-30. */
export function oldBlock({ header = '', ...sections }) {
    const parts = [header, ...['DESCRIPTION', 'PERSONALITY', 'ROOM', 'RELATIONSHIPS', 'HISTORY'].filter(n => sections[n]).map(n => oldTag(n, sections[n]))];
    if (sections.HISTORY) parts.push(OLD_SECRETS);
    return [...parts, OLD_END].filter(Boolean).join('\n\n');
}

/** A record whose Personality, Relationships and History are in the persona text, as parsing one gives. */
export const inText = (r) => toRecord({
    ...r, personalityIncluded: Boolean(r.personality), relationshipsIncluded: Boolean(r.relationships), historyIncluded: Boolean(r.history),
});

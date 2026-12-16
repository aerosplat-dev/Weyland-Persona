import test from 'node:test';
import assert from 'node:assert/strict';
import {
    assemblePersonaBlock, toRecord, EMPTY_RECORD, END_MARKER, HISTORY_OPEN, HISTORY_CLOSE, SECRETS_BLOCK,
    DESCRIPTION_OPEN, DESCRIPTION_CLOSE,
} from '../lib/format.js';
import { parsePersonaBlock } from '../lib/parse.js';
import { reconcile } from '../lib/reconcile.js';

const full = {
    fullName: 'Alexander Dawson', age: 21, gender: 'Male', pronouns: 'he/him', species: 'Hellhound', degree: 'Biology',
    description: 'Tall.', personality: 'Red hair.', personalityExcluded: false, room: 'Dorm 4B.', roomExcluded: false,
    relationships: 'Knows Rosa.', relationshipsExcluded: false, history: 'Grew up in Ohio.', historyExcluded: false,
};
const records = [
    full,
    { gender: 'Male' },
    { pronouns: 'they/them' },
    { description: 'Tall.' },
    { history: 'Grew up in Ohio.' },
    { relationships: 'Knows Rosa.' },
    { personality: 'Red hair.' },
    { degree: 'Nursing' },
    { species: 'Elf', degree: 'Pre-Med (Biology)', description: 'Tall.' },
    { room: 'Dorm 4B.' },
    { description: 'Tall.', personality: 'Red hair.', history: 'Grew up in Ohio.' },
    { room: 'Dorm 4B.', relationships: 'Knows Rosa.' },
    { fullName: 'Alexander Dawson', age: 30, gender: 'Female', species: 'Moth' },
];

test('parse inverts assemble for every non-excluded record', () => {
    for (const r of records) assert.deepEqual(parsePersonaBlock(assemblePersonaBlock(r)), toRecord(r));
});
test('hand-written header stays in description', () => {
    const t = 'NAME: Alexander "{{user}}" Dawson\nAGE: {{getvar::21YO}} ({{getvar::MCY}})\nRACE: Hellhound\n\nTall.';
    assert.deepEqual(parsePersonaBlock(t), toRecord({ description: t }));
});
test('out-of-range AGE line keeps the paragraph in description', () => {
    const t = 'FULL NAME: A\nAGE: {{getvar::95YO}} ({{getvar::MCY}})\n\nTall.';
    assert.deepEqual(parsePersonaBlock(t), toRecord({ description: t }));
});
test('GENDER with parentheses splits into gender and pronouns', () => {
    const r = parsePersonaBlock('GENDER: Male (he/him)');
    assert.equal(r.gender, 'Male');
    assert.equal(r.pronouns, 'he/him');
});
test('end marker alone is stripped', () => {
    assert.deepEqual(parsePersonaBlock('Tall.\n\n' + END_MARKER), toRecord({ description: 'Tall.' }));
});
test('history block mid-description is not treated as a block', () => {
    const t = `Intro.\n\n${HISTORY_OPEN}\nPast.\n${HISTORY_CLOSE}\n\nMore prose.`;
    assert.deepEqual(parsePersonaBlock(t), toRecord({ description: t }));
});
test('CRLF input parses like LF', () => {
    const lf = assemblePersonaBlock(full);
    assert.deepEqual(parsePersonaBlock(lf.replace(/\n/g, '\r\n')), parsePersonaBlock(lf));
});
test('empty text gives EMPTY_RECORD', () => {
    assert.deepEqual(parsePersonaBlock(''), { ...EMPTY_RECORD });
    assert.deepEqual(parsePersonaBlock('  \n '), { ...EMPTY_RECORD });
});
test('a trailing secrets paragraph without a history block stays in description', () => {
    const t = 'Tall.\n\n' + SECRETS_BLOCK;
    assert.equal(parsePersonaBlock(t).description, t);
    assert.equal(parsePersonaBlock(t + '\n\n' + END_MARKER).description, t);
    const { record, nativeText } = reconcile(null, t);
    assert.equal(record.description, t);
    assert.equal(reconcile(record, nativeText).nativeText, nativeText);
});
test('secrets after a history block are still stripped', () => {
    const t = `Tall.\n\n${HISTORY_OPEN}\nPast.\n${HISTORY_CLOSE}\n\n${SECRETS_BLOCK}\n\n${END_MARKER}`;
    assert.deepEqual(parsePersonaBlock(t), toRecord({ description: 'Tall.', history: 'Past.' }));
});
test('a repeated header label leaves the paragraph in description', () => {
    for (const head of [
        'SPECIES: Elf\nSPECIES: Moth',
        'FULL NAME: A\nFULL NAME: B',
        'GENDER: Male\nGENDER: Female',
        'AGE: {{getvar::21YO}} ({{getvar::MCY}})\nAGE: {{getvar::30YO}} ({{getvar::MCY}})',
        'PRONOUNS: he/him\nPRONOUNS: they/them',
        'DEGREE: Art\nDEGREE: Law',
        'GENDER: Male\nPRONOUNS: he/him',
        'PRONOUNS: he/him\nGENDER: Male',
        'GENDER: Male (he/him)\nPRONOUNS: they/them',
    ]) {
        const t = head + '\n\nTall.';
        assert.deepEqual(parsePersonaBlock(t), toRecord({ description: t }), head);
    }
});
test('lone CR line breaks parse like LF', () => {
    const lf = assemblePersonaBlock(full);
    assert.deepEqual(parsePersonaBlock(lf.replace(/\n/g, '\r')), parsePersonaBlock(lf));
});

// --- Personality / Description layout (2026-12-15) ---

const LEGACY_SAMPLE = [
    'FULL NAME: Dakarai "Dax" Mhizha\nAGE: {{getvar::21YO}} ({{getvar::MCY}})\nGENDER: Male (he/him)\nSPECIES: Haienamimi\nDEGREE: Mechanical Engineering',
    'A manic, cackling disaster-genius.\n\nSecond paragraph.',
    "[{{user}}'s APPEARANCE]\n• SHORT KING\n• Choppy hair.\n[END {{user}}'s APPEARANCE]",
    "[{{user}}'s ROOM]\nHalf machine shop.\n[END {{user}}'s ROOM]",
    "[{{user}}'s RELATIONSHIPS]\nKnows Rosa.\n[END {{user}}'s RELATIONSHIPS]",
    "[{{user}}'s HISTORY]\nGrew up in Ohio.\n[END {{user}}'s HISTORY]",
    SECRETS_BLOCK, END_MARKER,
].join('\n\n');

test('old-layout text converts: Description becomes Personality, Appearance becomes Description', () => {
    const r = parsePersonaBlock(LEGACY_SAMPLE);
    assert.equal(r.description, '• SHORT KING\n• Choppy hair.');
    assert.equal(r.personality, 'A manic, cackling disaster-genius.\n\nSecond paragraph.');
    assert.equal(r.fullName, 'Dakarai "Dax" Mhizha');
    assert.equal(r.degree, 'Mechanical Engineering');
    assert.equal(r.room, 'Half machine shop.');
    assert.equal(r.relationships, 'Knows Rosa.');
    assert.equal(r.history, 'Grew up in Ohio.');
    assert.ok(!('appearance' in r));
});
test('a converted persona never swaps back: its new text parses to itself', () => {
    const once = parsePersonaBlock(LEGACY_SAMPLE);
    const text = assemblePersonaBlock(once);
    assert.ok(!text.includes('APPEARANCE'));
    assert.deepEqual(parsePersonaBlock(text), once);
    assert.deepEqual(reconcile(once, text), { record: once, nativeText: text });
});
test('reconciling a stored old record against old-layout text converts it and drops retired keys', () => {
    const stored = {
        description: 'A manic, cackling disaster-genius.\n\nSecond paragraph.', appearance: '• SHORT KING\n• Choppy hair.',
        appearanceExcluded: false, subbot: true, subbotLocation: 'Sterling Hall, Room 304', subbotSummary: 'Chaos.',
    };
    const out = reconcile(stored, LEGACY_SAMPLE);
    assert.equal(out.record.description, '• SHORT KING\n• Choppy hair.');
    assert.equal(out.record.personality, 'A manic, cackling disaster-genius.\n\nSecond paragraph.');
    assert.equal(out.record.subbotLocation, 'Sterling Hall, Room 304');
    assert.ok(!('appearance' in out.record) && !('appearanceExcluded' in out.record));
    assert.ok(out.nativeText.includes(`${DESCRIPTION_OPEN}\n• SHORT KING`));
    assert.ok(out.nativeText.includes("[{{user}}'s PERSONALITY]\nA manic"));
});
test('old-layout text without an Appearance block is not swapped', () => {
    assert.deepEqual(parsePersonaBlock('Tall.\n\n' + END_MARKER), toRecord({ description: 'Tall.' }));
});
test('Description is wrapped in its tags and reads back; untagged text still counts as Description', () => {
    const text = assemblePersonaBlock({ species: 'Elf', description: 'Tall.\n\nGreen eyes.', personality: 'Shy.' });
    assert.ok(text.includes(`SPECIES: Elf\n\n${DESCRIPTION_OPEN}\nTall.\n\nGreen eyes.\n${DESCRIPTION_CLOSE}\n\n[{{user}}'s PERSONALITY]\nShy.`));
    assert.deepEqual(parsePersonaBlock(text), toRecord({ species: 'Elf', description: 'Tall.\n\nGreen eyes.', personality: 'Shy.' }));
    assert.deepEqual(parsePersonaBlock(`SPECIES: Elf\n\nHand-written.`), toRecord({ species: 'Elf', description: 'Hand-written.' }));
    assert.ok(!assemblePersonaBlock({ species: 'Elf' }).includes(DESCRIPTION_OPEN), 'no empty Description tags');
});
test('toRecord keeps only known fields', () => {
    const r = toRecord({ description: 'D', appearance: 'A', appearanceExcluded: true, junk: 1 });
    assert.deepEqual(Object.keys(r).sort(), Object.keys(EMPTY_RECORD).sort());
});

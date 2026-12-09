import test from 'node:test';
import assert from 'node:assert/strict';
import {
    assemblePersonaBlock, toRecord, EMPTY_RECORD, END_MARKER, HISTORY_OPEN, HISTORY_CLOSE, SECRETS_BLOCK,
} from '../lib/format.js';
import { parsePersonaBlock } from '../lib/parse.js';
import { reconcile } from '../lib/reconcile.js';

const full = {
    fullName: 'Alexander Dawson', age: 21, gender: 'Male', pronouns: 'he/him', species: 'Hellhound', degree: 'Biology',
    description: 'Tall.', appearance: 'Red hair.', appearanceExcluded: false, room: 'Dorm 4B.', roomExcluded: false,
    relationships: 'Knows Rosa.', relationshipsExcluded: false, history: 'Grew up in Ohio.', historyExcluded: false,
};
const records = [
    full,
    { gender: 'Male' },
    { pronouns: 'they/them' },
    { description: 'Tall.' },
    { history: 'Grew up in Ohio.' },
    { relationships: 'Knows Rosa.' },
    { appearance: 'Red hair.' },
    { degree: 'Nursing' },
    { species: 'Elf', degree: 'Pre-Med (Biology)', description: 'Tall.' },
    { room: 'Dorm 4B.' },
    { description: 'Tall.', appearance: 'Red hair.', history: 'Grew up in Ohio.' },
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

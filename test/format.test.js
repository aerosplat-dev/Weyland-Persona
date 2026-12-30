import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleBase, assemblePersonaText, joinPersonaText, normalizeAge, toRecord, EMPTY_RECORD } from '../lib/format.js';

const full = {
    fullName: 'Alexander Dawson', age: 21, gender: 'Male', pronouns: 'he/him', species: 'Hellhound', degree: 'Biology',
    other: 'Left-handed.', personality: 'Shy.', room: 'Dorm 4B.', relationships: 'Knows Rosa.', history: 'Grew up in Ohio.',
    appearance: 'Tall.', outfit: 'blue coat',
    personalityIncluded: true, relationshipsIncluded: true, historyIncluded: true,
};

test('a full record assembles in MuseBox style: header, free text, [Section] headers without end tags', () => {
    assert.equal(assemblePersonaText(full), [
        'FULL NAME: Alexander Dawson\nAGE: {{getvar::21YO}} ({{getvar::MCY}})\nGENDER: Male (he/him)\nSPECIES: Hellhound\nDEGREE: Biology',
        'Left-handed.', '[Personality]\nShy.', '[Room Description]\nDorm 4B.', '[Relationships]\nKnows Rosa.',
        '[History]\nGrew up in Ohio.', '[Appearance]\nTall.', '[Outfit]\nblue coat',
    ].join('\n\n'));
});
test('the base leaves Appearance and Outfit to MuseBox', () => {
    assert.ok(!/Appearance|Outfit|Tall|coat/.test(assembleBase(full)));
});
test('nothing follows the outfit, and nothing of the old frame is left', () => {
    const text = assemblePersonaText(full);
    assert.ok(text.endsWith('[Outfit]\nblue coat'));
    assert.ok(!/END |PROTECT|====|\{\{user\}\}/.test(text));
});
test('gender and pronouns', () => {
    assert.equal(assemblePersonaText({ gender: 'Male' }), 'GENDER: Male');
    assert.equal(assemblePersonaText({ pronouns: 'they/them' }), 'PRONOUNS: they/them');
});
test('leaving a section out drops only that section', () => {
    for (const [flag, value, header] of [['personalityIncluded', false, '[Personality]'], ['roomExcluded', true, '[Room Description]'], ['relationshipsIncluded', false, '[Relationships]'], ['historyIncluded', false, '[History]']]) {
        const text = assemblePersonaText({ ...full, [flag]: value });
        assert.ok(!text.includes(header));
        assert.equal(text.match(/^\[/gm).length, 5);
    }
});
test('Personality, Relationships and History are left out by default, but never for a subbot', () => {
    const record = { ...full, personalityIncluded: false, relationshipsIncluded: false, historyIncluded: false };
    assert.deepEqual(assemblePersonaText(record).match(/^\[.*$/gm), ['[Room Description]', '[Appearance]', '[Outfit]']);
    assert.deepEqual(assemblePersonaText({ ...record, roomExcluded: true }, { subbot: true }).match(/^\[.*$/gm),
        ['[Personality]', '[Relationships]', '[History]', '[Appearance]', '[Outfit]']);
});
test('empty records and blank fields assemble to nothing', () => {
    assert.equal(assemblePersonaText(EMPTY_RECORD), '');
    assert.equal(assemblePersonaText({ appearance: '  ', species: ' ' }), '');
    assert.equal(joinPersonaText({ base: '', appearance: '', outfit: undefined }), '');
});
test('toRecord merges, trims, coerces and keeps only known fields', () => {
    const r = toRecord({ fullName: ' A ', age: '21', historyIncluded: 1, description: 'retired', junk: 1 });
    assert.equal(r.fullName, 'A');
    assert.equal(r.age, null);
    assert.equal(r.historyIncluded, true);
    assert.deepEqual(Object.keys(r).sort(), Object.keys(EMPTY_RECORD).sort());
    assert.deepEqual(toRecord(), { ...EMPTY_RECORD });
    assert.ok(Object.isFrozen(EMPTY_RECORD));
});
test('ages: whole numbers from 19 to 90', () => {
    assert.deepEqual(normalizeAge(''), { ok: true, value: null });
    assert.deepEqual(normalizeAge(' 21 '), { ok: true, value: 21 });
    for (const bad of ['18', '91', '21.5', 'abc', '-5', '1e1']) assert.deepEqual(normalizeAge(bad), { ok: false }, bad);
    for (const age of [18, 91, 21.5, NaN, Infinity]) assert.equal(toRecord({ age }).age, null, String(age));
    assert.equal(toRecord({ age: 19 }).age, 19);
    assert.equal(toRecord({ age: 90 }).age, 90);
});
test('subbot fields are one line, capped, and never in the persona text', () => {
    const r = toRecord({ subbot: 1, subbotLocation: 'Room\n214', subbotSummary: 'Sleepy\ntanuki\r\n\nthrift swap' });
    assert.equal(r.subbot, true);
    assert.equal(r.subbotLocation, 'Room 214');
    assert.equal(r.subbotSummary, 'Sleepy tanuki thrift swap');
    assert.equal(toRecord({ subbotSummary: 'x'.repeat(150), subbotLocation: 'y'.repeat(150) }).subbotSummary.length, 100);
    assert.equal(assemblePersonaText({ ...r, degree: 'Art' }), 'DEGREE: Art');
});

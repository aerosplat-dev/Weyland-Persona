import test from 'node:test';
import assert from 'node:assert/strict';
import {
    assemblePersonaBlock, normalizeAge, toRecord, EMPTY_RECORD, END_MARKER, SECRETS_BLOCK,
    RELATIONSHIPS_OPEN, HISTORY_OPEN, PERSONALITY_OPEN, ROOM_OPEN, DESCRIPTION_OPEN, DESCRIPTION_CLOSE,
} from '../lib/format.js';

const desc = (text) => `${DESCRIPTION_OPEN}\n${text}\n${DESCRIPTION_CLOSE}`;

const full = {
    fullName: 'Alexander Dawson', age: 21, gender: 'Male', pronouns: 'he/him', species: 'Hellhound', degree: 'Biology',
    description: 'Tall.', personality: 'Red hair.', personalityExcluded: false, room: 'Dorm 4B.', roomExcluded: false,
    relationships: 'Knows Rosa.', relationshipsExcluded: false, history: 'Grew up in Ohio.', historyExcluded: false,
};

test('full record assembles in spec order', () => {
    assert.equal(assemblePersonaBlock(full), [
        'FULL NAME: Alexander Dawson\nAGE: {{getvar::21YO}} ({{getvar::MCY}})\nGENDER: Male (he/him)\nSPECIES: Hellhound\nDEGREE: Biology',
        desc('Tall.'),
        "[{{user}}'s PERSONALITY]\nRed hair.\n[END {{user}}'s PERSONALITY]",
        "[{{user}}'s ROOM]\nDorm 4B.\n[END {{user}}'s ROOM]",
        "[{{user}}'s RELATIONSHIPS]\nKnows Rosa.\n[END {{user}}'s RELATIONSHIPS]",
        "[{{user}}'s HISTORY]\nGrew up in Ohio.\n[END {{user}}'s HISTORY]",
        SECRETS_BLOCK, END_MARKER].join('\n\n'));
});
test('gender without pronouns has no parentheses', () => {
    assert.equal(assemblePersonaBlock({ gender: 'Male' }), 'GENDER: Male\n\n' + END_MARKER);
});
test('pronouns without gender becomes a PRONOUNS line', () => {
    assert.equal(assemblePersonaBlock({ pronouns: 'they/them' }), 'PRONOUNS: they/them\n\n' + END_MARKER);
});
test('excluded history drops history and secrets', () => {
    const out = assemblePersonaBlock({ ...full, historyExcluded: true });
    assert.ok(!out.includes('HISTORY'));
    assert.ok(!out.includes(SECRETS_BLOCK));
    assert.ok(out.includes(RELATIONSHIPS_OPEN));
});
test('relationships alone does not add secrets', () => {
    const out = assemblePersonaBlock({ relationships: 'x' });
    assert.ok(!out.includes(SECRETS_BLOCK));
    assert.ok(!out.includes(HISTORY_OPEN));
});
test('excluded relationships drops only that block', () => {
    const out = assemblePersonaBlock({ ...full, relationshipsExcluded: true });
    assert.ok(!out.includes(RELATIONSHIPS_OPEN));
    assert.ok(out.includes(HISTORY_OPEN));
    assert.ok(out.includes(SECRETS_BLOCK));
});
test('description alone is wrapped in its tags, then the end marker', () => {
    assert.equal(assemblePersonaBlock({ description: 'Tall.' }), desc('Tall.') + '\n\n' + END_MARKER);
});
test('all-empty record assembles to empty string', () => {
    assert.equal(assemblePersonaBlock(EMPTY_RECORD), '');
    assert.equal(assemblePersonaBlock({}), '');
});
test('whitespace-only fields count as empty and values are trimmed', () => {
    assert.equal(assemblePersonaBlock({ description: '  Tall.  ', species: '   ' }), desc('Tall.') + '\n\n' + END_MARKER);
});
test('toRecord merges, trims, and coerces', () => {
    const r = toRecord({ fullName: ' A ', age: '21', historyExcluded: 1, relationshipsExcluded: undefined });
    assert.equal(r.fullName, 'A');
    assert.equal(r.age, null);
    assert.equal(r.historyExcluded, true);
    assert.equal(r.relationshipsExcluded, false);
    assert.equal(toRecord({ age: 30 }).age, 30);
    assert.deepEqual(toRecord(), { ...EMPTY_RECORD });
    assert.ok(Object.isFrozen(EMPTY_RECORD));
});
test('normalizeAge accepts 19..90 and blank', () => {
    assert.deepEqual(normalizeAge(''), { ok: true, value: null });
    assert.deepEqual(normalizeAge(' 21 '), { ok: true, value: 21 });
    assert.deepEqual(normalizeAge('19'), { ok: true, value: 19 });
    assert.deepEqual(normalizeAge('90'), { ok: true, value: 90 });
});
test('normalizeAge rejects out-of-range and non-integers', () => {
    for (const bad of ['18', '91', '21.5', 'abc', '-5', '1e1']) {
        assert.deepEqual(normalizeAge(bad), { ok: false }, bad);
    }
});
test('toRecord accepts only integer ages in the macro range', () => {
    for (const age of [18, 91, 21.5, NaN, Infinity, -1, 0]) {
        assert.equal(toRecord({ age }).age, null, String(age));
        assert.ok(!assemblePersonaBlock({ age, species: 'Elf' }).includes('AGE:'), String(age));
    }
    assert.equal(toRecord({ age: 19 }).age, 19);
    assert.equal(toRecord({ age: 90 }).age, 90);
});
test('excluding personality or room drops only that block', () => {
    const noPers = assemblePersonaBlock({ ...full, personalityExcluded: true });
    assert.ok(!noPers.includes(PERSONALITY_OPEN));
    assert.ok(noPers.includes(ROOM_OPEN) && noPers.includes(RELATIONSHIPS_OPEN) && noPers.includes(HISTORY_OPEN));
    const noRoom = assemblePersonaBlock({ ...full, roomExcluded: true });
    assert.ok(!noRoom.includes(ROOM_OPEN));
    assert.ok(noRoom.includes(PERSONALITY_OPEN));
});
test('personality or room alone does not add secrets', () => {
    assert.equal(assemblePersonaBlock({ personality: 'Tall.' }),
        "[{{user}}'s PERSONALITY]\nTall.\n[END {{user}}'s PERSONALITY]\n\n" + END_MARKER);
    assert.ok(!assemblePersonaBlock({ room: 'Dorm.' }).includes(SECRETS_BLOCK));
});
test('degree alone is a header line of its own', () => {
    assert.equal(assemblePersonaBlock({ degree: 'Nursing' }), 'DEGREE: Nursing\n\n' + END_MARKER);
});
test('subbot fields are coerced, the summary capped, and never assembled', () => {
    const r = toRecord({ subbot: 1, subbotLocation: '  Room 271 ', subbotSummary: 'x'.repeat(150) });
    assert.equal(toRecord({ subbotLocation: 'y'.repeat(150) }).subbotLocation.length, 100);
    assert.equal(r.subbot, true);
    assert.equal(r.subbotLocation, 'Room 271');
    assert.equal(r.subbotSummary.length, 100);
    assert.equal(assemblePersonaBlock({ description: 'Tall.', subbot: true, subbotLocation: 'Room 271', subbotSummary: 'Quiet.' }),
        desc('Tall.') + '\n\n' + END_MARKER);
});
test('subbot roster fields are single-line: line breaks become spaces', () => {
    const r = toRecord({ subbotSummary: 'Sleepy\ntanuki\r\n\nthrift swap', subbotLocation: 'Room\n214' });
    assert.equal(r.subbotSummary, 'Sleepy tanuki thrift swap');
    assert.equal(r.subbotLocation, 'Room 214');
});

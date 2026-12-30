import test from 'node:test';
import assert from 'node:assert/strict';
import { readNotes, writeNotes } from '../lib/notes.js';
import { toRecord } from '../lib/format.js';

const record = toRecord({ personality: 'Shy.', relationships: 'Knows Rosa.', history: 'Ohio.' });
const ALL = '[Personality]\nShy.\n\n[Relationships]\nKnows Rosa.\n\n[History]\nOhio.';

test('our sections are written and read back', () => {
    assert.equal(writeNotes('', record), ALL);
    assert.deepEqual(readNotes(ALL), { personality: 'Shy.', relationships: 'Knows Rosa.', history: 'Ohio.' });
    assert.equal(writeNotes(ALL, record), ALL);
    assert.equal(writeNotes('', toRecord({ species: 'Elf' })), '');
});
test('the player\'s own notes stay where they are and are never read', () => {
    const own = 'Plot: the letter is fake.\n\n[History]\nOld.\n\n[Secrets]\nOwes the mob.\n\n[GM plans]\nBetrayal.';
    assert.deepEqual(readNotes(own), { personality: '', relationships: '', history: 'Old.' });
    const out = writeNotes(own, record);
    assert.equal(out, 'Plot: the letter is fake.\n\n[Personality]\nShy.\n\n[Relationships]\nKnows Rosa.\n\n[History]\nOhio.\n\n[Secrets]\nOwes the mob.\n\n[GM plans]\nBetrayal.');
    assert.equal(writeNotes(out, toRecord({})), 'Plot: the letter is fake.\n\n[Secrets]\nOwes the mob.\n\n[GM plans]\nBetrayal.');
});
test('a header with text on the same line ends our section too', () => {
    const own = '[History]\nOhio.\n[Secrets]: owes the mob\nmore';
    assert.equal(readNotes(own).history, 'Ohio.');
    assert.equal(writeNotes(own, toRecord({ history: 'Iowa.' })), '[History]\nIowa.\n\n[Secrets]: owes the mob\nmore');
});
test('Notes without a change for us are returned to the letter', () => {
    const own = '  odd   spacing\r\n\n\n\n[history]  \r\nOhio.  \n\n\n';
    assert.equal(writeNotes(own, toRecord({ history: 'Ohio.' })), own);
});
test('a [line] inside a field stays in that field', () => {
    for (const text of ['[Likes]\nTea.', 'Kind.\n\n[Secrets]\nHates tea.\n [Deep]\nx', 'a\n[History]\nb', '[Rosa]: a friend.']) {
        const r = toRecord({ personality: text, history: 'H' });
        const out = writeNotes('', r);
        assert.deepEqual(readNotes(out), { personality: text, relationships: '', history: 'H' });
        assert.equal(writeNotes(out, r), out);
    }
});
test('an included section leaves Notes', () => {
    assert.equal(writeNotes(ALL, { ...record, historyIncluded: true }), '[Personality]\nShy.\n\n[Relationships]\nKnows Rosa.');
});
test('a second text for an included section is kept, now and when it moves back', () => {
    const notes = '[History]\nThe truth.';
    const inText = new Set(['history']);
    const included = toRecord({ history: 'Public.', historyIncluded: true });
    assert.equal(writeNotes(notes, included, inText), notes);
    const back = writeNotes(notes, { ...included, historyIncluded: false }, inText);
    assert.equal(readNotes(back).history, 'Public.\n\nThe truth.');
    assert.equal(writeNotes('[History]\nPublic.', { ...included, historyIncluded: false }, inText), '[History]\nPublic.');
});

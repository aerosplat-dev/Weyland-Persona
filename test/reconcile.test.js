import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcile } from '../lib/reconcile.js';
import { toRecord, assemblePersonaBlock, END_MARKER, HISTORY_OPEN, DESCRIPTION_OPEN, DESCRIPTION_CLOSE } from '../lib/format.js';

const desc = (text) => `${DESCRIPTION_OPEN}\n${text}\n${DESCRIPTION_CLOSE}`;

test('new persona with empty native stays empty', () => {
    assert.deepEqual(reconcile(null, ''), { record: toRecord({}), nativeText: '' });
});
test('hand-written native moves into description and gains the end marker', () => {
    assert.deepEqual(reconcile(null, 'Tall.'), { record: toRecord({ description: 'Tall.' }), nativeText: desc('Tall.') + '\n\n' + END_MARKER });
});
test('matching native returns previous untouched', () => {
    const prev = toRecord({ fullName: 'A B', age: 21, description: 'Tall.', history: 'H', relationships: 'R' });
    const text = assemblePersonaBlock(prev);
    assert.deepEqual(reconcile(prev, text), { record: prev, nativeText: text });
});
test('matching native keeps excluded flags', () => {
    const prev = toRecord({ description: 'D', history: 'Secret', historyExcluded: true });
    const text = assemblePersonaBlock(prev);
    assert.deepEqual(reconcile(prev, text).record, prev);
});
test('excluded history survives a native-wins reconcile', () => {
    const prev = toRecord({ description: 'Old', history: 'Secret', historyExcluded: true });
    const out = reconcile(prev, 'New');
    assert.equal(out.record.history, 'Secret');
    assert.equal(out.record.historyExcluded, true);
    assert.equal(out.record.description, 'New');
    assert.ok(!out.nativeText.includes(HISTORY_OPEN));
});
test('history block in native un-excludes the section', () => {
    const prev = toRecord({ description: 'D', history: 'Secret', historyExcluded: true });
    const text = assemblePersonaBlock(toRecord({ description: 'D', history: 'Y' }));
    const out = reconcile(prev, text);
    assert.equal(out.record.history, 'Y');
    assert.equal(out.record.historyExcluded, false);
});
test('non-excluded section missing from native becomes empty', () => {
    const prev = toRecord({ description: 'D', relationships: 'R', history: 'H' });
    const out = reconcile(prev, 'D');
    assert.equal(out.record.relationships, '');
    assert.equal(out.record.history, '');
    assert.equal(out.record.historyExcluded, false);
});
test('edited description in native wins', () => {
    const prev = toRecord({ fullName: 'A B', description: 'Old' });
    const out = reconcile(prev, assemblePersonaBlock(toRecord({ fullName: 'A B', description: 'Edited' })));
    assert.equal(out.record.description, 'Edited');
    assert.equal(out.record.fullName, 'A B');
});
test('excluded personality and room survive a native-wins reconcile', () => {
    const prev = toRecord({ description: 'Old', personality: 'Red hair.', personalityExcluded: true, room: 'Dorm.', roomExcluded: true });
    const out = reconcile(prev, 'New');
    assert.equal(out.record.personality, 'Red hair.');
    assert.equal(out.record.personalityExcluded, true);
    assert.equal(out.record.room, 'Dorm.');
    assert.equal(out.record.roomExcluded, true);
    assert.equal(out.nativeText, desc('New') + '\n\n' + END_MARKER);
});
test('non-excluded personality missing from native becomes empty', () => {
    const out = reconcile(toRecord({ description: 'D', personality: 'A', room: 'R' }), 'D');
    assert.equal(out.record.personality, '');
    assert.equal(out.record.room, '');
});
test('subbot settings survive a native-wins reconcile', () => {
    const prev = toRecord({ description: 'Old', subbot: true, subbotLocation: 'Room 271', subbotSummary: 'Quiet.' });
    const out = reconcile(prev, 'New');
    assert.equal(out.record.description, 'New');
    assert.equal(out.record.subbot, true);
    assert.equal(out.record.subbotLocation, 'Room 271');
    assert.equal(out.record.subbotSummary, 'Quiet.');
});

// --- Stores still in the pre-2026-12-15 shape (appearance, no personality) ---

test('old store + old text without an Appearance block still converts', () => {
    const out = reconcile({ fullName: 'Bob', description: 'Chatty.', appearance: '', appearanceExcluded: false }, 'FULL NAME: Bob\n\nChatty.\n\n' + END_MARKER);
    assert.equal(out.record.personality, 'Chatty.');
    assert.equal(out.record.description, '');
    assert.equal(out.record.fullName, 'Bob');
});
test('an excluded old Appearance is not lost: it becomes Description', () => {
    const prev = { fullName: 'Bob', description: 'D', appearance: 'A', appearanceExcluded: true, room: 'R', roomExcluded: true };
    const out = reconcile(prev, 'FULL NAME: Bob\n\nD\n\n' + END_MARKER);
    assert.equal(out.record.description, 'A');
    assert.equal(out.record.personality, 'D');
    assert.equal(out.record.room, 'R');
    assert.equal(out.record.roomExcluded, true);
    assert.ok(out.nativeText.includes(desc('A')) && !out.nativeText.includes('[{{user}}\'s ROOM]'));
});
test('an old store whose text happens to assemble the same still converts (no early return)', () => {
    const prev = { fullName: 'Bob', description: '', appearance: 'Tall.', appearanceExcluded: true };
    const text = 'FULL NAME: Bob\n\n' + END_MARKER;
    assert.equal(assemblePersonaBlock(prev), text);
    const out = reconcile(prev, text);
    assert.equal(out.record.description, 'Tall.');
    assert.ok(!('appearance' in out.record));
});
test('an old store with text already in the new layout is not swapped', () => {
    const current = toRecord({ description: 'Tall.', personality: 'Shy.' });
    const out = reconcile({ description: 'stale', appearance: 'stale' }, assemblePersonaBlock(current));
    assert.deepEqual(out.record, current);
});
test('converting twice changes nothing', () => {
    const once = reconcile({ description: 'D', appearance: 'A', appearanceExcluded: false }, "D\n\n[{{user}}'s APPEARANCE]\nA\n[END {{user}}'s APPEARANCE]\n\n" + END_MARKER);
    assert.deepEqual(reconcile(once.record, once.nativeText), once);
});

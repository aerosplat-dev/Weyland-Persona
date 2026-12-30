import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcile, needsConversion, moveToNotes } from '../lib/reconcile.js';
import { toRecord, assemblePersonaText } from '../lib/format.js';
import { inText, oldBlock } from './helpers.js';

const ready = (r) => ({ ...toRecord(r), notesReady: true });

test('without a store the text is the record', () => {
    assert.deepEqual(reconcile(null, ''), ready({}));
    assert.deepEqual(reconcile(null, 'Tall.'), ready({ other: 'Tall.' }));
});
test('text edited elsewhere wins; a section it dropped is empty', () => {
    const prev = ready(inText({ fullName: 'A', personality: 'Old', history: 'H', appearance: 'Tall.', room: 'R' }));
    const r = reconcile(prev, 'FULL NAME: A\n\n[Personality]\nNew');
    assert.deepEqual([r.personality, r.history, r.appearance, r.room], ['New', '', '', '']);
});
test('an excluded Room and the store-only fields are kept', () => {
    const prev = ready({ room: 'Secret', roomExcluded: true, subbot: true, subbotLocation: 'Room 271', subbotSummary: 'Quiet.', sideExpressions: true });
    assert.deepEqual(reconcile(prev, 'SPECIES: Elf'), { ...prev, species: 'Elf' });
    const shown = reconcile(prev, '[Room Description]\nOpen');
    assert.deepEqual([shown.room, shown.roomExcluded], ['Open', false]);
});
test('a record and its own text agree', () => {
    const prev = ready({ species: 'Elf', other: 'x', room: 'R', roomExcluded: true, history: 'H', personality: 'P', personalityIncluded: true, appearance: 'Tall.', outfit: 'coat', subbot: true });
    assert.deepEqual(reconcile(prev, assemblePersonaText(prev)), prev);
});

// --- Notes ---

test('Notes win over our copy; without Notes our copy is used', () => {
    const prev = ready({ personality: 'Old', history: 'H' });
    const seen = reconcile(prev, '', '[Personality]\nNew');
    assert.deepEqual([seen.personality, seen.history, seen.personalityIncluded], ['New', '', false]);
    assert.equal(reconcile(prev, '').history, 'H');
});
test('a section is included exactly when the persona text has it', () => {
    const prev = ready({ personality: 'In Notes' });
    const on = reconcile(prev, '[Personality]\nIn text', '[Personality]\nIn Notes');
    assert.deepEqual([on.personality, on.personalityIncluded], ['In text', true]);
    const off = reconcile(on, '', '[Personality]\nIn Notes');
    assert.deepEqual([off.personality, off.personalityIncluded], ['In Notes', false]);
});
test('ticked before anything was written: it stays ticked', () => {
    const r = reconcile(ready({ historyIncluded: true }), '', '');
    assert.equal(r.historyIncluded, true);
    assert.equal(r.history, '');
});

// --- Conversion ---

test('a 2.1 record: text sections move, excluded ones come along, also after it was read and stored', () => {
    const stored = { other: '', personality: 'P', personalityExcluded: false, history: 'Secret', historyExcluded: true, relationships: 'gone', relationshipsExcluded: false, room: 'R', roomExcluded: true };
    const text = '[Personality]\nP';
    assert.ok(needsConversion(stored, text));
    const read = reconcile(stored, text);
    assert.equal(read.notesReady, false);
    for (const from of [stored, read]) {
        const r = moveToNotes(reconcile(from, text, ''));
        assert.deepEqual([r.personality, r.history, r.relationships, r.room], ['P', 'Secret', '', 'R']);
        assert.ok(!r.personalityIncluded && !r.historyIncluded && r.roomExcluded);
        assert.ok(!needsConversion(r, ''));
    }
});
test('Notes a player already wrote are added to, not lost', () => {
    const r = reconcile({ other: '', history: 'Ours', historyExcluded: true }, '', '[History]\nTheirs');
    assert.equal(r.history, 'Ours\n\nTheirs');
});
test('only personas we stored before 2.2, or old tags, need converting', () => {
    assert.ok(!needsConversion(null, '[Personality]\nWritten in MuseBox'));
    assert.ok(needsConversion(null, oldBlock({ PERSONALITY: 'P' })));
});

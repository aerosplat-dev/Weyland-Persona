import test from 'node:test';
import assert from 'node:assert/strict';
import { assemblePersonaText } from '../lib/format.js';
import { parsePersonaText } from '../lib/parse.js';
import { isOldLayout, hasOldTags } from '../lib/oldLayout.js';
import { reconcile } from '../lib/reconcile.js';
import { oldBlock, oldTag, OLD_END, OLD_SECRETS, inText } from './helpers.js';

const header = 'FULL NAME: Kit\nAGE: {{getvar::21YO}} ({{getvar::MCY}})\nGENDER: Male (he/him)\nSPECIES: Elf\nDEGREE: Art';
const head = { fullName: 'Kit', age: 21, gender: 'Male', pronouns: 'he/him', species: 'Elf', degree: 'Art' };
const body = { PERSONALITY: 'Shy.\n\nKind.', ROOM: 'Tidy.', RELATIONSHIPS: 'Knows Rosa.', HISTORY: 'Ohio.' };
const fields = { personality: 'Shy.\n\nKind.', room: 'Tidy.', relationships: 'Knows Rosa.', history: 'Ohio.' };

test('Description becomes Appearance; tags, secrets block and end marker go', () => {
    const old = oldBlock({ header, DESCRIPTION: 'Tall.', ...body });
    assert.ok(isOldLayout(old));
    const r = parsePersonaText(old);
    assert.deepEqual(r, inText({ ...head, ...fields, appearance: 'Tall.' }));
    assert.ok(!isOldLayout(assemblePersonaText(r)));
});
test('a persona MuseBox saved on top of the old block (end marker in the middle)', () => {
    const old = `${oldBlock({ header, ...body })}\n\n[Appearance]\nTall.\n\n[Outfit]\nblue coat`;
    assert.deepEqual(parsePersonaText(old), inText({ ...head, ...fields, appearance: 'Tall.', outfit: 'blue coat' }));
});
test('the same persona after the old version wrapped it again (two end markers)', () => {
    const inner = `${oldBlock(body)}\n\n[Appearance]\nTall.\n\n[Outfit]\nblue coat`;
    const old = oldBlock({ header, DESCRIPTION: inner });
    assert.equal(old.split(OLD_END).length, 3);
    assert.deepEqual(parsePersonaText(old), inText({ ...head, ...fields, appearance: 'Tall.', outfit: 'blue coat' }));
});
test('text MuseBox users add below the old block is kept', () => {
    assert.equal(parsePersonaText(`${oldBlock({ DESCRIPTION: 'Tall.' })}\n\nLikes tea.`).other, 'Likes tea.');
});
test('the layout before 2026-12-15: its Appearance stays Appearance, its plain text is Personality', () => {
    const old = [header, 'Chatty.', oldTag('APPEARANCE', 'Tall.'), oldTag('HISTORY', 'Ohio.'), OLD_SECRETS, OLD_END].join('\n\n');
    assert.deepEqual(parsePersonaText(old), inText({ ...head, personality: 'Chatty.', appearance: 'Tall.', history: 'Ohio.' }));
});
test('hand-written text and MuseBox text are not old layout', () => {
    for (const text of ['Tall.', '[Personality]\nShy.\n\n[Appearance]\nTall.', OLD_SECRETS, '']) assert.ok(!isOldLayout(text), text);
});

// --- Old stores ---

test('an excluded section in an old store survives the conversion', () => {
    const stored = { ...head, description: 'Tall.', personality: 'Shy.', personalityExcluded: false, room: 'Messy.', roomExcluded: true, subbot: true, subbotSummary: 'Quiet.' };
    const r = reconcile(stored, oldBlock({ header, DESCRIPTION: 'Tall.', PERSONALITY: 'Shy.' }));
    assert.equal(r.room, 'Messy.');
    assert.equal(r.roomExcluded, true);
    assert.equal(r.appearance, 'Tall.');
    assert.equal(r.subbot, true);
    assert.equal(r.subbotSummary, 'Quiet.');
    assert.deepEqual(reconcile(r, assemblePersonaText(r)), r, 'converting again changes nothing');
});
test('a store from before 2026-12-15, with and without its Appearance in the text', () => {
    const stored = { description: 'Chatty.', appearance: 'Tall.', appearanceExcluded: true };
    const r = reconcile(stored, `Chatty.\n\n${OLD_END}`);
    assert.equal(r.personality, 'Chatty.');
    assert.equal(r.appearance, 'Tall.');
    const current = reconcile(stored, oldBlock({ DESCRIPTION: 'Short.', PERSONALITY: 'Shy.' }));
    assert.equal(current.appearance, 'Short.');
    assert.equal(current.personality, 'Shy.');
});

// --- Several rounds of MuseBox saves, and broken tags ---

test('a section typed again after MuseBox broke the layout keeps both texts, newest first', () => {
    const inner = `${oldBlock({ PERSONALITY: 'Shy.' })}\n\n[Appearance]\nTall.`;
    const r = parsePersonaText(oldBlock({ header, DESCRIPTION: inner, PERSONALITY: 'Kind.' }));
    assert.equal(r.personality, 'Kind.\n\nShy.');
    assert.equal(r.appearance, 'Tall.');
});
test('wrapped three times: nothing piles up, the last outfit is worn', () => {
    let text = oldBlock({ header, ...body });
    for (const coat of ['red', 'blue', 'green']) text = oldBlock({ header, DESCRIPTION: `${text}\n\n[Appearance]\nTall.\n\n[Outfit]\n${coat}` });
    assert.deepEqual(parsePersonaText(text), inText({ ...head, ...fields, appearance: 'Tall.', outfit: 'green' }));
});

const repaired = (text) => parsePersonaText(text, { repairName: 'Kit' });
const whole = () => oldBlock({ header, DESCRIPTION: 'Tall.', ...body });
const expected = inText({ ...head, ...fields, appearance: 'Tall.' });

test('repair: one tag of a pair is missing', () => {
    for (const name of ['DESCRIPTION', 'PERSONALITY', 'ROOM', 'RELATIONSHIPS', 'HISTORY']) {
        for (const gone of [`[{{user}}'s ${name}]\n`, `\n[END {{user}}'s ${name}]`]) {
            const r = repaired(whole().replace(gone, ''));
            assert.deepEqual(r, expected, gone);
        }
    }
});
test('repair: the name instead of {{user}}, other quotes or case, text on the tag line, no end marker', () => {
    for (const text of [whole().replaceAll('{{user}}', 'Kit'), whole().replaceAll("}}'s", '}}’s'), whole().replace("[{{user}}'s ROOM]\n", "[{{User}}'s Room] "), whole().replace(OLD_END, '')]) {
        assert.ok(hasOldTags(text, 'Kit'));
        assert.deepEqual(repaired(text), expected, text);
    }
});
test('repair leaves headings of the player’s own alone', () => {
    for (const text of ["[Kit's History]\nOhio.", "[Rosa's HISTORY]\nOhio.", 'Tall.', '[Personality]\nShy.', '']) {
        assert.ok(!hasOldTags(text, 'Kit'), text);
        assert.deepEqual(repaired(text), parsePersonaText(text));
    }
});

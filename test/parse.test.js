import test from 'node:test';
import assert from 'node:assert/strict';
import { assemblePersonaText, toRecord, EMPTY_RECORD } from '../lib/format.js';
import { parsePersonaText } from '../lib/parse.js';
import { inText } from './helpers.js';

const full = {
    fullName: 'Alexander Dawson', age: 21, gender: 'Male', pronouns: 'he/him', species: 'Hellhound', degree: 'Biology',
    other: 'Left-handed.\n\nTwo cats.', personality: 'Shy.\n\nKind.', room: 'Dorm 4B.', relationships: 'Knows Rosa.',
    history: 'Grew up in Ohio.', appearance: 'Tall.', outfit: 'blue coat',
    personalityIncluded: true, relationshipsIncluded: true, historyIncluded: true,
};

test('parse inverts assemble, field by field and together', () => {
    assert.deepEqual(parsePersonaText(assemblePersonaText(full)), toRecord(full));
    for (const key of Object.keys(full).filter(k => !k.endsWith('Included'))) {
        const one = inText({ [key]: full[key] });
        assert.deepEqual(parsePersonaText(assemblePersonaText(one)), one, key);
    }
    assert.deepEqual(parsePersonaText(' \n '), { ...EMPTY_RECORD });
});
test('CRLF and lone CR read like LF', () => {
    const text = assemblePersonaText(full);
    for (const eol of ['\r\n', '\r']) assert.deepEqual(parsePersonaText(text.replace(/\n/g, eol)), toRecord(full));
});

// --- Text typed into MuseBox's Persona box ---

test('a line added among the header lines stays as text and leaves the other fields alone', () => {
    const r = parsePersonaText('FULL NAME: A\nHEIGHT: 6\'3"\nSPECIES: Elf\n\n[Personality]\nShy.');
    assert.equal(r.fullName, 'A');
    assert.equal(r.species, 'Elf');
    assert.equal(r.other, 'HEIGHT: 6\'3"');
    assert.equal(r.personality, 'Shy.');
});
test('header lines typed by hand: any case, spacing, blank lines between, a plain age', () => {
    const r = parsePersonaText('Full name:A\n\nage: 21\nspecies :  Elf \nDEGREE:\nGender: Male (he/him)\n[personality]\nShy.\n[ROOM]\nTidy.');
    assert.deepEqual(r, inText({ fullName: 'A', age: 21, species: 'Elf', gender: 'Male', pronouns: 'he/him', personality: 'Shy.', room: 'Tidy.' }));
});
test('an age out of range and a repeated label stay as text', () => {
    assert.equal(parsePersonaText('AGE: 17\nSPECIES: Elf').other, 'AGE: 17');
    const r = parsePersonaText('SPECIES: Elf\nSPECIES: Moth');
    assert.equal(r.species, 'Elf');
    assert.equal(r.other, 'SPECIES: Moth');
});
test('header words further down in free text are not picked up', () => {
    const text = 'A quiet student.\n\nSPECIES: is a word they hate.';
    assert.deepEqual(parsePersonaText(text), toRecord({ other: text }));
});
test('an unknown [Section] stays inside the section above it, or in Other at the top', () => {
    assert.equal(parsePersonaText('[History]\nOhio.\n\n[Likes]\nTea.').history, 'Ohio.\n\n[Likes]\nTea.');
    assert.equal(parsePersonaText('[Likes]\nTea.\n\n[History]\nOhio.').other, '[Likes]\nTea.');
});
test('sections in any order, or twice, all arrive', () => {
    const r = parsePersonaText('[History]\nOhio.\n[Personality]\nShy.\n\n[Appearance]\nTall.\n\n[Personality]\nKind.\n\n[Appearance]\nRed hair.\n\n[Outfit]\ncoat');
    assert.equal(r.history, 'Ohio.');
    assert.equal(r.personality, 'Shy.\n\nKind.');
    assert.equal(r.appearance, 'Tall.\n\nRed hair.');
    assert.equal(r.outfit, 'coat');
});
test('an [Outfit] typed before our sections is text, only the last one is MuseBox\'s', () => {
    const r = parsePersonaText('[Personality]\nShy.\n[Outfit]\nalways black\n[History]\nOhio.\n\n[Outfit]\ncoat');
    assert.equal(r.personality, 'Shy.\n[Outfit]\nalways black');
    assert.equal(r.outfit, 'coat');
});

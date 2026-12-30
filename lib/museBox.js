// Saving through MuseBox's own endpoint. MuseBox keeps each persona's Persona text, Appearance and outfits in
// its library and finds them again by comparing with the end of the persona description, so the two must be
// saved together: changing only the description empties MuseBox's Appearance box.

import { assembleBase, joinPersonaText, toRecord, NOTES_SECTIONS } from './format.js';
import { writeNotes } from './notes.js';
import { parsePersonaText } from './parse.js';

const TRIES = 5;

/** MuseBox's own starting record (its app/core.js blank()). */
const blankMuseRecord = (name) => ({
    name, base: '', appearance: '', look: null, current: 'daily',
    wardrobe: { daily: { name: 'Default', text: '', items: [] } },
    star: false, folder: '', notes: '', sessions: {},
});

/**
 * Our fields in a persona's MuseBox record; its outfits, sprite, other notes and the rest stay as they are.
 * @param {string} [textBefore] the persona text this replaces
 * @returns {{ museRecord: object, text: string }} text is exactly what MuseBox assembles from museRecord
 */
export function toMuseRecord(existing, name, record, textBefore = '') {
    const { appearance, outfit } = toRecord(record);
    const was = parsePersonaText(textBefore);
    const inText = new Set(NOTES_SECTIONS.filter(({ flag }) => was[flag]).map(({ key }) => key));
    const museRecord = { ...blankMuseRecord(name), ...structuredClone(existing ?? {}), name, base: assembleBase(record), appearance };
    museRecord.notes = writeNotes(museRecord.notes, toRecord(record), inText);
    const worn = museRecord.wardrobe[museRecord.current];
    // The text says what is worn. It only disagrees when it was changed outside MuseBox (a copy, a restored backup).
    if ((worn?.text ?? '').trim() !== outfit) {
        const match = Object.entries(museRecord.wardrobe).find(([, o]) => (o.text ?? '').trim() === outfit);
        if (match) museRecord.current = match[0];
        else if (worn && !worn.text) worn.text = outfit;
        else {
            let id = 'external';
            while (museRecord.wardrobe[id]) id += '-new';
            museRecord.wardrobe[id] = { name: 'From WeyTav', text: outfit, items: [] };
            museRecord.current = id;
        }
    }
    return { museRecord, text: joinPersonaText({ base: museRecord.base, appearance, outfit: museRecord.wardrobe[museRecord.current]?.text }) };
}

/**
 * @param {{
 *   request: (payload?: object) => Promise<object|null>,  null when this Weyland has no MuseBox
 *   getLocalText: (id: string) => string,
 *   getName: (id: string) => string,
 *   saveNow: () => Promise<unknown>,
 * }} options
 */
export function createMuseWriter({ request, getLocalText, getName, saveNow }) {
    /**
     * Saves one persona. `change` gets the text and Notes the server has now (Notes are null when MuseBox has no
     * record of the persona) and returns the record to save, or null for
     * nothing to do (or a promise of either); it can run more than once, when another window saves in between.
     * @returns {Promise<{ text: string, notes: string|null }>} both afterwards
     */
    return async function write(id, change) {
        let settled = false;
        for (let n = 0; n < TRIES; n++) {
            const live = await request();
            if (!live) {
                const record = await change(getLocalText(id), null);
                return { text: record ? toMuseRecord(null, getName(id), record).text : getLocalText(id), notes: null };
            }
            const person = Object.hasOwn(live.people, id) ? live.people[id] : null;
            // This window and the server disagree: let core's own save merge them first, then start over.
            if (!settled && person?.text !== getLocalText(id)) {
                settled = true;
                await saveNow();
                continue;
            }
            if (!person) throw new Error('The persona is not saved on the server yet.');
            const existing = live.library.records?.[id];
            const notes = existing ? existing.notes ?? '' : null;
            const record = await change(person.text, notes);
            if (!record) return { text: person.text, notes };
            const { museRecord, text } = toMuseRecord(existing, person.name, record, person.text);
            if (text === person.text && (existing ? JSON.stringify(existing) === JSON.stringify(museRecord) : !museRecord.appearance && !museRecord.notes)) return { text, notes };
            const library = { ...live.library, records: { ...live.library.records, [id]: museRecord } };
            const saved = await request({ version: live.version, library, edit: { id, name: person.name, text } });
            if (!saved.conflict) return { text, notes: museRecord.notes };
        }
        throw new Error('The persona kept changing in another window.');
    };
}

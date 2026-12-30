import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshMuseBox } from '../lib/museRefresh.js';

/** MuseBox's window as far as we touch it. `has` maps the selectors that match to their element. */
function muse({ editor = null, save = 'Saved', has = {}, ...globals } = {}) {
    const calls = [];
    const bar = editor && { querySelector: (s) => (s === 'input' ? { value: editor } : { disabled: save !== 'Save', textContent: save }) };
    return {
        calls, Event, museBack: () => calls.push('back'), dispatchEvent: (e) => calls.push(e.type), ...globals,
        document: { querySelector: (s) => (s === '.studio-bar' ? bar : has[s] ?? null) },
    };
}
const run = (options) => { const w = muse(options); refreshMuseBox(w, 'Alice'); return w.calls; };

test('lists are refreshed in place', () => assert.deepEqual(run(), ['focus']));
test('an open editor without changes is closed first', () => assert.deepEqual(run({ editor: 'Alice' }), ['back', 'focus']));
test('unsaved work in MuseBox is never touched', () => assert.deepEqual(run({ editor: 'Alice', save: 'Save' }), []));
test('a save under way there is left to finish', () => assert.deepEqual(run({ editor: 'Alice', save: 'Saving…' }), []));
test('another persona\'s editor stays open', () => assert.deepEqual(run({ editor: 'Alex' }), []));
test('nothing is closed under the sprite studio, the painter or a dialog', () => {
    assert.deepEqual(run({ editor: 'Alice', __museStudioClose() {} }), []);
    assert.deepEqual(run({ editor: 'Alice', __musePainterClose() {} }), []);
    assert.deepEqual(run({ editor: 'Alice', has: { '.modal-backdrop': {} } }), []);
});
test('MuseBox closed or changed: nothing happens', () => {
    refreshMuseBox(undefined, 'Alice');
    refreshMuseBox({ document: {} }, 'Alice');
});
test('Ask Muse is never interrupted, beside the editor or on its own', () => {
    for (const editor of ['Alice', null]) {
        assert.deepEqual(run({ editor, has: { '.ask-stream': {} } }), [], 'a reply being written');
        assert.deepEqual(run({ editor, has: { '.composer-input': { value: 'What if' } } }), [], 'a typed question');
    }
    assert.deepEqual(run({ editor: 'Alice', has: { '.composer-input': { value: ' ' } } }), ['back', 'focus']);
});

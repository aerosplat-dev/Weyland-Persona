import test from 'node:test';
import assert from 'node:assert/strict';

import { findNativeControls } from '../lib/ui/panel.js';

/** Just enough of an element tree for findNativeControls: attributes, parents, and the selectors it uses. */
function node(tag, attributes = {}, children = []) {
    const self = { tag, attributes, children, parent: null };
    for (const child of children) child.parent = self;
    const matches = (selector) => {
        if (selector.startsWith('#')) return attributes.id === selector.slice(1);
        if (selector.startsWith('.')) return (attributes.class ?? '').split(' ').includes(selector.slice(1));
        const label = /^\[data-i18n="(.+)"\]$/.exec(selector);
        return label ? attributes['data-i18n'] === label[1] : tag === selector;
    };
    self.matches = matches;
    self.closest = (selector) => {
        for (let at = self; at; at = at.parent) if (at.matches(selector)) return at;
        return null;
    };
    self.querySelector = (selector) => {
        for (const child of children) {
            const found = child.matches(selector) ? child : child.querySelector(selector);
            if (found) return found;
        }
        return null;
    };
    return self;
}

const description = () => node('textarea', { id: 'persona_description' });
const positionHeading = () => node('h4', { 'data-i18n': 'Position' });
const positionBox = () => node('div', { class: 'persona_management_description_position_container' });

test('finds the description heading when the label is on the h4 (core before 2026-12-30)', () => {
    const heading = node('h4', { 'data-i18n': 'Persona Description' });
    const textarea = description();
    const position = positionHeading();
    const box = positionBox();
    const found = findNativeControls(node('div', {}, [heading, textarea, node('div', {}, [position]), box]));
    assert.equal(found.heading, heading);
    assert.equal(found.textarea, textarea);
    assert.deepEqual(found.hide, [heading, textarea, position, box]);
});

test('finds the whole description heading when the label is a span inside it (core from 2026-12-30)', () => {
    const heading = node('h4', { class: 'flex-container alignItemsBaseline' }, [
        node('span', { 'data-i18n': 'Persona Description' }),
        node('i', { class: 'editor_maximize', 'data-for': 'persona_description' }),
    ]);
    const found = findNativeControls(node('div', {}, [heading, description(), positionHeading(), positionBox()]));
    assert.equal(found.heading, heading);
    assert.ok(found.hide.includes(heading), 'the expand icon is hidden with its heading');
});

test('the fields still mount when a heading is gone: only the description box is required', () => {
    const textarea = description();
    const found = findNativeControls(node('div', {}, [textarea]));
    assert.equal(found.heading, null);
    assert.deepEqual(found.hide, [textarea]);
});

test('without the panel or the description box there is nothing to mount on', () => {
    assert.equal(findNativeControls(null), null);
    assert.equal(findNativeControls(node('div', {}, [positionHeading()])), null);
});

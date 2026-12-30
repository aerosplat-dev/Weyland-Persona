// Structured persona fields inside core's "Current Persona" panel (spec §6).
// DOM is touched only inside mountPanel(), so this module imports cleanly in Node.

import { MODULE_NAME, AGE_MIN, AGE_MAX, SUMMARY_MAX, LOCATION_MAX, normalizeAge } from '../format.js';
import { LABELS, TOOLTIPS, EXPRESSIONS } from './copy.js';

const LOG_PREFIX = `[${MODULE_NAME}]`;
const PANEL_SELECTOR = '.persona_management_current_persona';
const HIDDEN_CLASS = 'wtp-hidden';
const INVALID_CLASS = 'wtp-invalid';

/**
 * Core's own controls the extension replaces. They stay in the DOM: the native textarea is the write path.
 * Only that textarea is required. Headings are found by their label, which core puts on the h4 itself or on
 * a span inside it (core 2026-12-30), and a missing heading must never cost the user the persona fields.
 * @param {Element|null} panel
 * @returns {{ textarea: Element, heading: Element|null, hide: Element[] } | null} null when there is nothing to mount on
 */
export function findNativeControls(panel) {
    const textarea = panel?.querySelector('#persona_description');
    if (!textarea) return null;
    const headingOf = (label) => panel.querySelector(`[data-i18n="${label}"]`)?.closest('h4') ?? null;
    const heading = headingOf('Persona Description');
    const hide = [
        heading,
        textarea,
        headingOf('Position'),
        panel.querySelector('.persona_management_description_position_container'),
    ].filter(Boolean);
    return { textarea, heading, hide };
}

const GRID_FIELDS = [
    { key: 'fullName', id: 'wtp-full-name' },
    { key: 'age', id: 'wtp-age' },
    { key: 'gender', id: 'wtp-gender' },
    { key: 'pronouns', id: 'wtp-pronouns' },
    { key: 'species', id: 'wtp-species' },
    { key: 'degree', id: 'wtp-degree' },
];

/** `toggle` names the checkbox's copy: Room is left out when ticked, the ones kept in Notes go in when ticked. */
const ROOM = { key: 'room', id: 'wtp-room', flag: 'roomExcluded', toggle: 'exclude' };
const NOTES_FIELDS = [
    { key: 'personality', id: 'wtp-personality', flag: 'personalityIncluded', toggle: 'include' },
    { key: 'relationships', id: 'wtp-relationships', flag: 'relationshipsIncluded', toggle: 'include' },
    { key: 'history', id: 'wtp-history', flag: 'historyIncluded', toggle: 'include' },
];

function createElement(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children);
    return node;
}

function infoIcon(key) {
    if (!TOOLTIPS[key]) return [];
    return [createElement('i', { className: 'fa-solid fa-circle-info wtp-info', title: TOOLTIPS[key] })];
}

function fieldLabel(key, id) {
    return createElement('label', { className: 'wtp-label', htmlFor: id }, [
        createElement('span', { textContent: LABELS[key] }),
        ...infoIcon(key),
    ]);
}

function textarea(id, rows) {
    return createElement('textarea', { id, rows, className: 'text_pole textarea_compact', autocomplete: 'off' });
}

/**
 * Mounts the persona fields and hides the native description and position controls.
 * @param {{ onEdit: (patch: object) => void, onOpenExpressions?: () => void }} options
 * @returns {{ render: (record: object) => void, setExpressionCount: (count: number|null, total?: number) => void }}
 */
export function mountPanel({ onEdit, onOpenExpressions = () => {} }) {
    const native = findNativeControls(document.querySelector(PANEL_SELECTOR));
    if (!native) {
        console.warn(`${LOG_PREFIX} Persona panel not found; the persona fields are not shown.`);
        return { render() {}, setExpressionCount() {} };
    }

    const inputs = {};
    const checkboxes = {};

    const gridCells = GRID_FIELDS.map(({ key, id }) => {
        const input = createElement('input', { id, className: 'text_pole', type: 'text', autocomplete: 'off' });
        if (key === 'age') {
            Object.assign(input, { type: 'number', min: String(AGE_MIN), max: String(AGE_MAX), step: '1' });
        }
        inputs[key] = input;
        return createElement('div', { className: 'wtp-field' }, [fieldLabel(key, id), input]);
    });

    // Shared with MuseBox: the same text as its Appearance box.
    inputs.appearance = textarea('wtp-appearance', 8);
    // Only shown when the persona has text that fits none of the fields.
    inputs.other = textarea('wtp-other', 4);
    const otherField = createElement('div', { className: 'wtp-field' }, [fieldLabel('other', 'wtp-other'), inputs.other]);
    otherField.classList.add(HIDDEN_CLASS);

    const sectionField = ({ key, id, flag, toggle }) => {
        inputs[key] = textarea(id, 5);
        const toggleId = `${id}-${toggle}`;
        checkboxes[flag] = createElement('input', { id: toggleId, type: 'checkbox' });
        const toggleLabel = createElement('label', { className: 'checkbox_label', htmlFor: toggleId }, [
            checkboxes[flag],
            createElement('span', { textContent: LABELS[toggle] }),
        ]);
        // The icon sits outside the label: tapping it (no hover tooltips on touch) must not flip the checkbox.
        const control = createElement('div', { className: 'wtp-exclude' }, [toggleLabel, ...infoIcon(toggle)]);
        return createElement('div', { className: 'wtp-field' }, [
            createElement('div', { className: 'wtp-section-head' }, [fieldLabel(key, id), control]),
            inputs[key],
        ]);
    };
    const lowerBlock = createElement('div', { id: 'wtp-sections', className: 'wtp-block' }, [
        otherField,
        sectionField(ROOM),
        createElement('div', { className: 'wtp-field' }, [fieldLabel('appearance', 'wtp-appearance'), inputs.appearance]),
    ]);

    checkboxes.subbot = createElement('input', { id: 'wtp-subbot', type: 'checkbox' });
    const subbotToggle = createElement('div', { className: 'wtp-exclude' }, [
        createElement('label', { className: 'checkbox_label', htmlFor: 'wtp-subbot' }, [
            checkboxes.subbot,
            createElement('span', { textContent: LABELS.subbot }),
        ]),
        ...infoIcon('subbot'),
    ]);
    inputs.subbotLocation = createElement('input', {
        id: 'wtp-subbot-location', className: 'text_pole', type: 'text', autocomplete: 'off', maxLength: LOCATION_MAX,
    });
    // A textarea so a long summary wraps and the box grows, but it stays one line of text (Enter is ignored).
    inputs.subbotSummary = createElement('textarea', {
        id: 'wtp-subbot-summary', className: 'text_pole textarea_compact', rows: 2, autocomplete: 'off', maxLength: SUMMARY_MAX,
    });
    inputs.subbotSummary.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') event.preventDefault();
    });
    const summaryCount = createElement('span', { id: 'wtp-subbot-summary-count', className: 'wtp-counter' });
    summaryCount.setAttribute('aria-live', 'polite');
    const updateSummaryCount = () => {
        summaryCount.textContent = `${inputs.subbotSummary.value.length} / ${SUMMARY_MAX}`;
    };
    updateSummaryCount();
    inputs.subbotSummary.addEventListener('input', updateSummaryCount);
    const subbotFields = createElement('div', { id: 'wtp-subbot-fields', className: 'wtp-block' }, [
        createElement('div', { className: 'wtp-field' }, [fieldLabel('subbotLocation', 'wtp-subbot-location'), inputs.subbotLocation]),
        createElement('div', { className: 'wtp-field' }, [
            createElement('div', { className: 'wtp-section-head' }, [fieldLabel('subbotSummary', 'wtp-subbot-summary'), summaryCount]),
            inputs.subbotSummary,
        ]),
    ]);
    const showSubbotFields = (on) => subbotFields.classList.toggle(HIDDEN_CLASS, !on);
    showSubbotFields(false);
    checkboxes.subbot.addEventListener('change', () => showSubbotFields(checkboxes.subbot.checked));

    // Expression sets (spec §10): always usable, since the right-side option doesn't need subbot mode.
    const expressionsButton = createElement('div', {
        id: 'wtp-expressions-button', className: 'menu_button menu_button_icon interactable', tabIndex: 0, title: EXPRESSIONS.buttonTitle,
    }, [
        createElement('i', { className: 'fa-solid fa-face-smile' }),
        createElement('span', { textContent: EXPRESSIONS.button }),
    ]);
    expressionsButton.setAttribute('role', 'button');
    // Enter comes from core's keyboard module, which clicks any focused .menu_button; Space is ours.
    expressionsButton.addEventListener('click', () => onOpenExpressions());
    expressionsButton.addEventListener('keydown', (event) => {
        if (event.key !== ' ') return;
        event.preventDefault();
        onOpenExpressions();
    });
    const expressionsCount = createElement('span', { id: 'wtp-expressions-count', className: 'wtp-counter' });
    checkboxes.sideExpressions = createElement('input', { id: 'wtp-side-expressions', type: 'checkbox' });
    const sideToggle = createElement('div', { className: 'wtp-exclude' }, [
        createElement('label', { className: 'checkbox_label', htmlFor: 'wtp-side-expressions' }, [
            checkboxes.sideExpressions,
            createElement('span', { textContent: LABELS.sideExpressions }),
        ]),
        ...infoIcon('sideExpressions'),
    ]);
    const expressionsBlock = createElement('div', { id: 'wtp-expressions-block', className: 'wtp-field' }, [
        createElement('div', { className: 'wtp-label' }, [createElement('span', { textContent: LABELS.expressions }), ...infoIcon('expressions')]),
        createElement('div', { className: 'wtp-expressions-row' }, [expressionsButton, expressionsCount]),
        sideToggle,
    ]);

    const topBlock = createElement('div', { id: 'wtp-fields', className: 'wtp-block' }, [
        createElement('div', { className: 'wtp-grid' }, gridCells),
    ]);

    // Its own part of the panel, with core's divider. Only the two roster fields depend on the subbot toggle:
    // the rest is also for the active persona.
    const subbotExtras = createElement('div', { id: 'wtp-subbot-extras' }, [
        createElement('h4', { className: 'standoutHeader', textContent: LABELS.subbotExtras }),
        createElement('div', { className: 'wtp-block' }, [
            createElement('div', { id: 'wtp-subbot-block', className: 'wtp-field' }, [subbotToggle, subbotFields]),
            ...NOTES_FIELDS.map(sectionField),
            expressionsBlock,
        ]),
    ]);

    // Pasted line breaks in the one-line summary become spaces in the box too, so the counter stays honest.
    inputs.subbotSummary.addEventListener('input', () => {
        const box = inputs.subbotSummary;
        if (!/[\r\n]/.test(box.value)) return;
        const caret = box.selectionStart;
        box.value = box.value.replace(/[\r\n]/g, ' ');
        box.setSelectionRange(caret, caret);
        updateSummaryCount();
    }, { capture: true });

    for (const [key, input] of Object.entries(inputs)) {
        if (key === 'age') continue;
        input.addEventListener('input', () => onEdit({ [key]: input.value }));
    }
    inputs.age.addEventListener('input', () => {
        // An unparseable number input reports value '' with badInput set: that is not a blank age.
        const parsed = inputs.age.validity.badInput ? { ok: false } : normalizeAge(inputs.age.value);
        inputs.age.classList.toggle(INVALID_CLASS, !parsed.ok);
        if (parsed.ok) onEdit({ age: parsed.value });
    });
    for (const [key, box] of Object.entries(checkboxes)) {
        box.addEventListener('change', () => onEdit({ [key]: box.checked }));
    }

    (native.heading ?? native.textarea).before(topBlock);
    native.textarea.after(lowerBlock);
    const panel = document.querySelector(PANEL_SELECTOR);
    const globalSettings = document.querySelector('.persona_management_global_settings');
    if (globalSettings) globalSettings.before(subbotExtras);
    else panel.append(subbotExtras);
    for (const element of native.hide) element.classList.add(HIDDEN_CLASS);

    /** Shows a record; assigning .value/.checked fires no events, so onEdit is not called. */
    function render(record) {
        const focused = document.activeElement;
        for (const [key, input] of Object.entries(inputs)) {
            const value = key === 'age' ? (record.age === null ? '' : String(record.age)) : record[key];
            if (input.value === value) continue;
            // Records are trimmed: don't strip the space the user just typed when nothing else differs.
            if (input === focused && input.value.trim() === String(value).trim()) continue;
            input.value = value;
        }
        inputs.age.classList.remove(INVALID_CLASS);
        // Emptying the box while typing in it must not take it away.
        if (inputs.other !== focused) otherField.classList.toggle(HIDDEN_CLASS, !record.other);
        for (const [key, box] of Object.entries(checkboxes)) {
            box.checked = record[key];
        }
        showSubbotFields(record.subbot);
        updateSummaryCount();
    }

    /** "n / 84" next to the button; null clears it (unknown, e.g. while loading). */
    function setExpressionCount(count, total = 0) {
        expressionsCount.textContent = count === null ? '' : EXPRESSIONS.count(count, total);
    }

    return { render, setExpressionCount };
}

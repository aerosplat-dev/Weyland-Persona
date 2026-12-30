import { REPAIR } from './copy.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

/** Adds our drawer to core's extension settings. Core opens and closes `.inline-drawer` by itself. */
export function mountSettingsDrawer({ onRepair }) {
    const host = document.getElementById('extensions_settings2');
    if (!host) throw new Error('#extensions_settings2 not found');
    const root = el('div', 'inline-drawer');
    root.id = 'wtp-settings';
    const header = el('div', 'inline-drawer-toggle inline-drawer-header');
    header.append(el('b', '', REPAIR.title), el('div', 'inline-drawer-icon fa-solid fa-circle-chevron-down down'));
    const content = el('div', 'inline-drawer-content');
    const button = el('div', 'menu_button menu_button_icon');
    button.id = 'wtp-repair-button';
    button.append(el('i', 'fa-solid fa-wrench'), el('span', '', REPAIR.button));
    button.addEventListener('click', async () => {
        if (button.classList.contains('disabled')) return;
        button.classList.add('disabled');
        try {
            await onRepair();
        } finally {
            button.classList.remove('disabled');
        }
    });
    content.append(button, el('small', '', REPAIR.hint));
    root.append(header, content);
    host.append(root);
}

/** The question before the repair, as nodes: persona names are never read as HTML. */
export function repairQuestion(names) {
    const root = el('div');
    root.append(el('h3', '', REPAIR.confirmTitle), el('p', '', REPAIR.confirm(names)), el('p', '', REPAIR.confirmMore));
    return root;
}

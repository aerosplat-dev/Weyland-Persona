// Pop-out window for core's Persona Management block (desktop only).
// Core's own #persona-management-block node is moved into the window and back, never copied or
// rebuilt: every core handler is bound by id or delegated from document, so it keeps working.
// DOM is touched only inside mountPopout(), so this module imports cleanly in Node.

import { MODULE_NAME } from '../format.js';
import { POPOUT } from './copy.js';
import {
    MOBILE_MEDIA_QUERY,
    attachDragHandle,
    attachViewportReclamp,
    fitGeometry,
    isMobileLayout,
    parseGeometry,
} from './dragResize.js';

const LOG_PREFIX = `[${MODULE_NAME}]`;
const HIDDEN_CLASS = 'wtp-hidden';
/** Per device, not per account: window geometry belongs to the screen it was set on. */
const GEOMETRY_KEY = 'Weyland-Persona.popoutGeometry';

function createElement(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children);
    return node;
}

function icon(className) {
    const node = createElement('i', { className: `fa-solid ${className}` });
    node.setAttribute('aria-hidden', 'true');
    return node;
}

function readGeometry() {
    try {
        return parseGeometry(window.localStorage.getItem(GEOMETRY_KEY));
    } catch {
        return null;
    }
}

function writeGeometry(geometry) {
    try {
        window.localStorage.setItem(GEOMETRY_KEY, JSON.stringify(geometry));
    } catch {
        // Storage full or blocked: the window just reopens at its default size.
    }
}

/**
 * Adds a Pop Out button to the Persona Management drawer header. Popping out moves core's
 * #persona-management-block into a floating window; docking puts it back where it was.
 * @returns {{ popOut: () => void, dock: () => void, isOpen: () => boolean }}
 */
export function mountPopout() {
    const block = document.getElementById('persona-management-block');
    const headerButtons = document.getElementById('personas_backup')?.parentElement;
    if (!block || !headerButtons) {
        console.warn(`${LOG_PREFIX} Persona Management not found; the Pop Out button is not shown.`);
        return { popOut() {}, dock() {}, isOpen: () => false };
    }

    const button = createElement('div', {
        id: 'wtp-popout-button',
        className: 'menu_button menu_button_icon',
        title: POPOUT.buttonTitle,
    }, [icon('fa-up-right-from-square'), createElement('span', { textContent: POPOUT.button })]);
    headerButtons.prepend(button);

    // Doubles as the marker for where the block goes back when docking.
    const dockButton = createElement('div', { className: 'menu_button menu_button_icon' }, [
        icon('fa-down-left-and-up-right-to-center'),
        createElement('span', { textContent: POPOUT.dock }),
    ]);
    const placeholder = createElement('div', { id: 'wtp-popout-placeholder', className: HIDDEN_CLASS }, [
        createElement('span', { textContent: POPOUT.note }),
        dockButton,
    ]);
    block.before(placeholder);

    const closeButton = createElement('button', {
        type: 'button',
        id: 'wtp-popout-close',
        className: 'wtp-titlebar-button',
        title: POPOUT.close,
    }, [icon('fa-xmark')]);
    closeButton.setAttribute('aria-label', POPOUT.close);
    const titlebar = createElement('header', { id: 'wtp-popout-titlebar', className: 'wtp-titlebar' }, [
        createElement('div', { className: 'wtp-title-lockup' }, [
            createElement('span', { className: 'wtp-wordmark', textContent: 'WEYLAND' }),
            createElement('span', { id: 'wtp-popout-title', className: 'wtp-window-title', textContent: POPOUT.title }),
        ]),
        createElement('div', { className: 'wtp-titlebar-spacer' }),
        closeButton,
    ]);
    const body = createElement('div', { id: 'wtp-popout-body', className: 'wtp-window-body' });
    const windowElement = createElement('section', { id: 'wtp-popout-window', className: 'wtp-window', tabIndex: -1 }, [titlebar, body]);
    windowElement.setAttribute('role', 'dialog');
    windowElement.setAttribute('aria-modal', 'false');
    windowElement.setAttribute('aria-labelledby', 'wtp-popout-title');
    // Inside <body>, not beside it: core's theme toggles are body-class scoped (body.big-avatars …).
    const portal = createElement('div', { id: 'wtp-popout-portal', className: HIDDEN_CLASS }, [windowElement]);
    document.body.append(portal);

    let open = false;
    let drag = null;
    let reclamp = null;

    function saveGeometry() {
        if (!open) return;
        // Layout box (the portal sits at 0,0), so a save mid-animation isn't skewed by its scale.
        const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = windowElement;
        if (!width || !height) return;
        writeGeometry({ left, top, width, height });
    }

    function applyGeometry() {
        const saved = readGeometry();
        for (const key of ['left', 'top', 'width', 'height']) windowElement.style.removeProperty(key);
        if (!saved) return;
        const fitted = fitGeometry(saved, window.innerWidth, window.innerHeight);
        for (const [key, value] of Object.entries(fitted)) windowElement.style[key] = `${value}px`;
    }

    function popOut() {
        if (open || isMobileLayout()) return;
        open = true;
        body.append(block);
        placeholder.classList.remove(HIDDEN_CLASS);
        button.classList.add(HIDDEN_CLASS);
        portal.classList.remove(HIDDEN_CLASS);
        applyGeometry();
        reclamp = attachViewportReclamp(windowElement);
        reclamp.reclamp();
        drag = attachDragHandle(titlebar, windowElement);
        windowElement.focus({ preventScroll: true });
    }

    function dock() {
        if (!open) return;
        saveGeometry();
        drag?.destroy();
        reclamp?.destroy();
        drag = null;
        reclamp = null;
        placeholder.after(block);
        placeholder.classList.add(HIDDEN_CLASS);
        button.classList.remove(HIDDEN_CLASS);
        portal.classList.add(HIDDEN_CLASS);
        open = false;
    }

    // Like WIM's window: core's outside-click handler on <html> would otherwise close every open
    // drawer, the persona drawer included, on each click in the window.
    const stopAtWindow = (event) => event.stopPropagation();
    windowElement.addEventListener('mousedown', stopAtWindow);
    windowElement.addEventListener('touchstart', stopAtWindow);

    button.addEventListener('click', popOut);
    dockButton.addEventListener('click', dock);
    closeButton.addEventListener('click', dock);
    // Drag ends and native resizes both finish with a mouseup.
    window.addEventListener('mouseup', saveGeometry);
    window.addEventListener('pagehide', saveGeometry);
    // A window that turns mobile-sized (or touch) goes back into the drawer.
    window.matchMedia(MOBILE_MEDIA_QUERY).addEventListener?.('change', (event) => {
        if (event.matches) dock();
    });

    return { popOut, dock, isOpen: () => open };
}

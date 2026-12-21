// Upload Expressions window (spec §10): the Pop Out's Weyland frame (titlebar, close button, drag on desktop)
// around content built from core's classes (in the Weyland colours), laid out like a Registrar character's expression sets.
// Each upload or removal is saved at once. DOM is touched only inside openExpressionWindow().

import { CROP_HEIGHT, CROP_WIDTH, EXPRESSION_LABELS, OUTFITS, extensionFor, isAllowedImage } from '../expressions/core.js';
import { EXPRESSIONS } from './copy.js';
import { attachDragHandle, attachViewportReclamp, isMobileLayout } from './dragResize.js';

const PORTAL_ID = 'wtp-expr-portal';
const CAROUSEL_QUERY = '(max-width: 700px)';
const WEBP_QUALITY = 0.92;
const FOCUSABLE = 'button:not(:disabled), a[href], [tabindex="0"]:not(.disabled)';

function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    const { dataset, attrs, ...rest } = props;
    Object.assign(node, rest);
    if (dataset) Object.assign(node.dataset, dataset);
    for (const [name, value] of Object.entries(attrs ?? {})) node.setAttribute(name, value);
    node.append(...children);
    return node;
}

function icon(className) {
    return el('i', { className: `fa-solid ${className}`, attrs: { 'aria-hidden': 'true' } });
}

/** A core-style button: a div that core's keyboard module makes focusable and clicks on Enter. */
function menuButton(text, { primary = false } = {}) {
    const button = el('div', {
        className: `menu_button interactable${primary ? ' menu_button_default' : ''}`,
        tabIndex: 0,
        textContent: text,
        attrs: { role: 'button' },
    });
    return button;
}

function setDisabled(button, disabled) {
    button.classList.toggle('disabled', disabled);
    button.setAttribute('aria-disabled', String(disabled));
}

/** The Pop Out's titlebar: WEYLAND wordmark, title, close button. */
function titlebar(titleId, titleText, closeLabel) {
    const closeButton = el('button', { type: 'button', className: 'wtp-titlebar-button', title: closeLabel, attrs: { 'aria-label': closeLabel } }, [icon('fa-xmark')]);
    const bar = el('header', { className: 'wtp-titlebar' }, [
        el('div', { className: 'wtp-title-lockup' }, [
            el('span', { className: 'wtp-wordmark', textContent: 'WEYLAND' }),
            el('span', { id: titleId, className: 'wtp-window-title', textContent: titleText }),
        ]),
        el('div', { className: 'wtp-titlebar-spacer' }),
        closeButton,
    ]);
    return { bar, closeButton };
}

/** One rule line: strings, `{ tech }` format names (core's <code>) and `{ link, href }` links. */
function ruleLine(parts) {
    return el('li', {}, parts.map((part) => {
        if (typeof part === 'string') return part;
        if (part.tech) return el('code', { textContent: part.tech });
        return el('a', { href: part.href, target: '_blank', rel: 'noopener noreferrer', textContent: part.link });
    }));
}

function cssUrl(path) {
    return `url("${String(path).replace(/["\\\n\r]/g, (c) => encodeURIComponent(c))}")`;
}

function toBlob(canvas, type, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

const hasFiles = (dt) => Boolean(dt) && (Array.from(dt.types ?? []).includes('Files') || Array.from(dt.items ?? []).some(i => i.kind === 'file'));

/**
 * Runs the reclamp in the next frame instead of inside the observer's callback: moving the window there
 * makes WebKit report "ResizeObserver loop completed with undelivered notifications" as a page error.
 */
class DeferredResizeObserver {
    constructor(callback) {
        let frame = null;
        this.observer = new ResizeObserver(() => {
            if (frame !== null) return;
            frame = requestAnimationFrame(() => {
                frame = null;
                callback();
            });
        });
        this.cancel = () => {
            if (frame !== null) cancelAnimationFrame(frame);
            frame = null;
        };
    }

    observe(target) {
        this.observer.observe(target);
    }

    disconnect() {
        this.cancel();
        this.observer.disconnect();
    }
}

let current = null;

/**
 * @param {{
 *   personaName: string,
 *   avatarId: string,
 *   storage: { listSets: Function, upload: Function, remove: Function },
 *   getCropper: () => any,
 *   onChanged?: (sets: object) => void,
 * }} options
 * @returns {{ close: () => void, avatarId: string }}
 */
export function openExpressionWindow({ personaName, avatarId, storage, getCropper, onChanged = () => {} }) {
    current?.close();

    const cleanups = [];
    const returnFocus = document.activeElement;
    let closed = false;
    let sets = {};
    let loadRun = 0;
    /** label|outfit while saving or removing, so a second click can't race the first. */
    const busy = new Set();
    /** The open crop dialog's close function; only one crop dialog at a time. */
    let cropOpen = null;

    const titleId = 'wtp-expr-title';
    const { bar, closeButton } = titlebar(titleId, EXPRESSIONS.title(personaName), EXPRESSIONS.close);
    const body = el('div', { className: 'wtp-expr-body' }, [
        el('p', { className: 'wtp-expr-intro', textContent: EXPRESSIONS.intro }),
        el('ul', { className: 'wtp-expr-rules' }, EXPRESSIONS.rules.map(ruleLine)),
    ]);
    const windowBox = el('section', {
        id: 'wtp-expr-window',
        className: 'wtp-window wtp-expr-window',
        tabIndex: -1,
        attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    }, [bar, body]);
    const scrim = el('div', { className: 'wtp-expr-scrim' });
    const portal = el('div', { id: PORTAL_ID }, [scrim, windowBox]);

    const isCarousel = () => Boolean(window.matchMedia?.(CAROUSEL_QUERY).matches);
    const topLayer = () => {
        const layers = portal.querySelectorAll('.wtp-expr-layer');
        return layers[layers.length - 1] ?? null;
    };
    const syncInert = () => {
        windowBox.inert = Boolean(topLayer());
    };

    // --- Layers (message and crop dialogs), each in the same frame ---
    function openLayer({ title, role = 'dialog', extraClass = '', content, buttons, onClose }) {
        const layerTitleId = `wtp-expr-layer-title-${portal.querySelectorAll('.wtp-expr-layer').length}`;
        const { bar: layerBar, closeButton: layerClose } = titlebar(layerTitleId, title, EXPRESSIONS.close);
        const dialog = el('section', {
            className: `wtp-window wtp-expr-dialog ${extraClass}`.trim(),
            attrs: { role, 'aria-modal': 'true', 'aria-labelledby': layerTitleId },
        }, [layerBar, ...content, el('div', { className: 'wtp-expr-dialog-buttons' }, buttons)]);
        const layer = el('div', { className: `wtp-expr-layer ${extraClass ? `${extraClass}-layer` : ''}`.trim() }, [dialog]);
        const restore = document.activeElement;
        layer._wtpClose = onClose;
        layerClose.addEventListener('click', () => onClose());
        // Only a click that also started on the dimmed area closes: a crop drag released there must not.
        let pressedOnLayer = false;
        layer.addEventListener('pointerdown', (event) => {
            pressedOnLayer = event.target === layer;
        });
        layer.addEventListener('click', (event) => {
            if (event.target === layer && pressedOnLayer) onClose();
            pressedOnLayer = false;
        });
        portal.append(layer);
        syncInert();
        return {
            layer,
            dialog,
            remove() {
                layer.remove();
                syncInert();
                if (restore instanceof HTMLElement && restore.isConnected && !closed) restore.focus({ preventScroll: true });
            },
        };
    }

    function showMessage(title, message) {
        const ok = menuButton(EXPRESSIONS.ok, { primary: true });
        let handle = null;
        const dismiss = () => handle?.remove();
        handle = openLayer({
            title,
            role: 'alertdialog',
            content: [el('p', { className: 'wtp-expr-dialog-message', textContent: message })],
            buttons: [ok],
            onClose: dismiss,
        });
        ok.addEventListener('click', dismiss);
        ok.focus({ preventScroll: true });
    }

    // --- Sections ---
    const sections = OUTFITS.map(({ id, title: heading }) => {
        const grid = el('div', { className: 'wtp-expr-grid' });
        const counter = el('span', { className: 'wtp-counter' });
        const items = EXPRESSION_LABELS.map((label) => {
            const remove = el('button', {
                type: 'button', className: 'wtp-expr-remove', title: EXPRESSIONS.remove,
                attrs: { 'aria-label': `${EXPRESSIONS.remove}: ${label}` },
            }, [icon('fa-xmark')]);
            const thumb = el('button', {
                type: 'button', className: 'wtp-expr-thumb', title: EXPRESSIONS.upload,
                attrs: { 'aria-label': `${EXPRESSIONS.upload}: ${label}` },
            }, [icon('fa-file-import wtp-expr-placeholder'), icon('fa-circle-notch fa-spin wtp-expr-spinner')]);
            const item = el('div', { className: 'wtp-expr-item', dataset: { expressionLabel: label } }, [
                el('div', { className: 'wtp-expr-item-head' }, [el('span', { className: 'wtp-expr-item-title', textContent: label }), remove]),
                thumb,
            ]);
            return { label, item, thumb, remove };
        });
        grid.append(...items.map(i => i.item));
        const section = el('section', { className: 'wtp-expr-section', dataset: { expressionVariation: id } }, [
            el('div', { className: 'wtp-expr-section-head' }, [el('h3', { textContent: heading }), counter]),
            grid,
        ]);
        body.append(section);
        return { id, grid, items, counter, section, centered: false };
    });

    function render() {
        for (const { id, items, counter } of sections) {
            const byLabel = new Map((sets[id] ?? []).map(s => [String(s.label).toLowerCase(), s.path]));
            let count = 0;
            for (const { label, item, thumb } of items) {
                const path = byLabel.get(label);
                if (path) count++;
                thumb.style.backgroundImage = path ? cssUrl(path) : '';
                item.classList.toggle('wtp-expr-has-image', Boolean(path));
                item.classList.toggle('wtp-expr-busy', busy.has(`${label}|${id}`));
            }
            counter.textContent = EXPRESSIONS.count(count, items.length);
        }
        sections.forEach(updateCarousel);
    }

    /** Only the newest listing is shown (and reported): an older one finishing last would undo a change. */
    async function reload() {
        const thisRun = ++loadRun;
        let fresh;
        let failed = false;
        try {
            fresh = await storage.listSets(avatarId);
        } catch (error) {
            console.warn('[Weyland-Persona] Listing expressions failed.', error);
            failed = true;
        }
        if (thisRun !== loadRun) return;
        if (failed) {
            if (!closed) showMessage(EXPRESSIONS.loadFailedTitle, EXPRESSIONS.loadFailed);
            return;
        }
        sets = fresh ?? {};
        if (!closed) render();
        // Even after the window closed (a removal finishing late): the panel count and the portrait follow.
        onChanged(sets);
    }

    // --- Carousel (phones): the tile nearest the middle is the active one ---
    function updateCarousel(section) {
        const { grid, items } = section;
        if (!isCarousel()) {
            items.forEach(i => i.item.classList.remove('wtp-expr-active'));
            return;
        }
        const box = grid.getBoundingClientRect();
        const middle = box.left + box.width / 2;
        let best = null;
        let bestDistance = Infinity;
        for (const { item } of items) {
            const rect = item.getBoundingClientRect();
            const distance = Math.abs(rect.left + rect.width / 2 - middle);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = item;
            }
        }
        items.forEach(i => i.item.classList.toggle('wtp-expr-active', i.item === best));
        if (!section.centered && box.width > 0) {
            section.centered = true;
            centerItem(section.grid, items[0].item, 'auto');
        }
    }

    /** Scrolls the strip only (scrollIntoView would also scroll the window to that section). */
    function centerItem(grid, item, behavior) {
        const box = grid.getBoundingClientRect();
        const rect = item.getBoundingClientRect();
        const left = grid.scrollLeft + (rect.left + rect.width / 2) - (box.left + box.width / 2);
        grid.scrollTo({ left, behavior });
    }

    /** In the carousel, a tap on a side tile only brings it to the middle. */
    function centerFirst(section, item) {
        if (!isCarousel() || item.classList.contains('wtp-expr-active')) return false;
        centerItem(section.grid, item, 'smooth');
        updateCarousel(section);
        return true;
    }

    // --- Crop dialog ---
    function openCrop(section, label, file) {
        if (cropOpen || closed) return;
        const Cropper = getCropper();
        if (typeof Cropper !== 'function') {
            showMessage(EXPRESSIONS.failedTitle, EXPRESSIONS.noCropper);
            return;
        }
        const objectUrl = URL.createObjectURL(file);
        const img = el('img', { src: objectUrl, alt: EXPRESSIONS.cropAlt });
        const loading = el('div', { className: 'wtp-crop-loading' }, [icon('fa-circle-notch fa-spin')]);
        const cancel = menuButton(EXPRESSIONS.cancel);
        const save = menuButton(EXPRESSIONS.save, { primary: true });

        let cropper = null;
        let saving = false;
        let handle = null;
        function closeCrop() {
            if (cropOpen !== closeCrop || saving) return;
            cropOpen = null;
            try { cropper?.destroy(); } catch { /* already gone */ }
            URL.revokeObjectURL(objectUrl);
            handle?.remove();
        }
        cropOpen = closeCrop;
        handle = openLayer({
            title: EXPRESSIONS.cropTitle(label),
            extraClass: 'wtp-crop',
            content: [el('div', { className: 'wtp-crop-wrap' }, [img, loading])],
            buttons: [cancel, save],
            onClose: closeCrop,
        });
        cancel.addEventListener('click', closeCrop);
        save.focus({ preventScroll: true });

        try {
            cropper = new Cropper(img, {
                aspectRatio: CROP_WIDTH / CROP_HEIGHT,
                viewMode: 1,
                dragMode: 'move',
                autoCropArea: 1,
                restore: false,
                guides: true,
                center: true,
                highlight: true,
                cropBoxMovable: true,
                cropBoxResizable: true,
                toggleDragModeOnDblclick: false,
                responsive: true,
                wheelZoomRatio: 0.05,
            });
        } catch (error) {
            console.warn('[Weyland-Persona] Opening the cropper failed.', error);
            closeCrop();
            showMessage(EXPRESSIONS.failedTitle, EXPRESSIONS.noCropper);
            return;
        }

        save.addEventListener('click', async () => {
            if (saving || !cropper) return;
            const key = `${label}|${section.id}`;
            let uploaded = false;
            try {
                saving = true;
                busy.add(key);
                setDisabled(save, true);
                setDisabled(cancel, true);
                loading.classList.add('wtp-crop-loading-visible');
                const canvas = cropper.getCroppedCanvas({
                    width: CROP_WIDTH, height: CROP_HEIGHT, imageSmoothingEnabled: true, imageSmoothingQuality: 'high',
                });
                if (!canvas) throw new Error(EXPRESSIONS.cropFailed);
                // WebP where the browser can encode it (it falls back to PNG otherwise).
                const blob = await toBlob(canvas, 'image/webp', WEBP_QUALITY) ?? await toBlob(canvas, 'image/png');
                if (!blob) throw new Error(EXPRESSIONS.cropFailed);
                await storage.upload(avatarId, section.id, label, blob, extensionFor(blob.type));
                uploaded = true;
            } catch (error) {
                console.warn('[Weyland-Persona] Uploading an expression failed.', error);
                if (!closed) showMessage(EXPRESSIONS.failedTitle, error?.message || EXPRESSIONS.uploadFailed);
            } finally {
                saving = false;
                busy.delete(key);
                setDisabled(save, false);
                setDisabled(cancel, false);
                loading.classList.remove('wtp-crop-loading-visible');
                if (!closed) render();
            }
            // Closed mid-save (a persona switch): release the cropper whether or not the upload worked.
            if (uploaded || closed) closeCrop();
            if (uploaded) await reload();
        });
    }

    function startUpload(section, entry, file) {
        if (cropOpen || topLayer() || busy.has(`${entry.label}|${section.id}`)) return;
        if (centerFirst(section, entry.item)) return;
        if (!isAllowedImage(file)) {
            showMessage(EXPRESSIONS.unsupportedTitle, EXPRESSIONS.unsupported);
            return;
        }
        openCrop(section, entry.label, file);
    }

    function pickFile(section, entry) {
        if (cropOpen || topLayer()) return;
        const input = el('input', { type: 'file', accept: '.png,.webp,.avif,image/png,image/webp,image/avif', className: 'wtp-hidden' });
        input.addEventListener('change', () => {
            const file = input.files?.[0];
            input.remove();
            if (file) startUpload(section, entry, file);
        });
        portal.append(input);
        input.click();
    }

    async function removeImage(section, entry) {
        const key = `${entry.label}|${section.id}`;
        if (busy.has(key) || topLayer()) return;
        if (centerFirst(section, entry.item)) return;
        if (!entry.item.classList.contains('wtp-expr-has-image')) return;
        let removed = false;
        try {
            busy.add(key);
            render();
            await storage.remove(avatarId, section.id, entry.label);
            removed = true;
        } catch (error) {
            console.warn('[Weyland-Persona] Removing an expression failed.', error);
            if (!closed) showMessage(EXPRESSIONS.removeFailedTitle, EXPRESSIONS.removeFailed);
        } finally {
            busy.delete(key);
            if (!closed) render();
        }
        if (removed) await reload();
    }

    for (const section of sections) {
        for (const entry of section.items) {
            const { item, thumb, remove } = entry;
            thumb.addEventListener('click', (event) => {
                event.preventDefault();
                if (centerFirst(section, item)) return;
                pickFile(section, entry);
            });
            remove.addEventListener('click', (event) => {
                event.preventDefault();
                removeImage(section, entry);
            });
            item.addEventListener('click', (event) => {
                if (event.target.closest('.wtp-expr-remove, .wtp-expr-thumb')) return;
                centerFirst(section, item);
            });
            thumb.addEventListener('dragenter', (event) => {
                if (!hasFiles(event.dataTransfer)) return;
                event.preventDefault();
                item.classList.add('wtp-expr-drop-active');
            });
            thumb.addEventListener('dragover', (event) => {
                if (!hasFiles(event.dataTransfer)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
                item.classList.add('wtp-expr-drop-active');
            });
            thumb.addEventListener('dragleave', (event) => {
                if (!item.contains(event.relatedTarget)) item.classList.remove('wtp-expr-drop-active');
            });
            thumb.addEventListener('drop', (event) => {
                event.preventDefault();
                item.classList.remove('wtp-expr-drop-active');
                const file = event.dataTransfer?.files?.[0];
                if (file) startUpload(section, entry, file);
            });
        }
        let tick = null;
        section.grid.addEventListener('scroll', () => {
            if (tick !== null) return;
            tick = requestAnimationFrame(() => {
                tick = null;
                updateCarousel(section);
            });
        }, { passive: true });
    }

    // Nothing in the window reaches core's page handlers: its drop handler on <body> would import a dropped
    // image as a character, and its outside-click handler on <html> would close the persona drawer behind.
    const stop = (event) => event.stopPropagation();
    portal.addEventListener('dragover', (event) => {
        event.stopPropagation();
        if (hasFiles(event.dataTransfer)) event.preventDefault();
    });
    portal.addEventListener('drop', (event) => {
        event.stopPropagation();
        event.preventDefault();
        portal.querySelectorAll('.wtp-expr-drop-active').forEach(n => n.classList.remove('wtp-expr-drop-active'));
    });
    portal.addEventListener('dragenter', stop);
    portal.addEventListener('mousedown', stop);
    portal.addEventListener('touchstart', stop, { passive: true });

    function close() {
        if (closed) return;
        closed = true;
        cropOpen?.();
        cleanups.forEach(fn => fn());
        portal.remove();
        if (current?.close === close) current = null;
        if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    }

    const onResize = () => sections.forEach(updateCarousel);
    window.addEventListener('resize', onResize);
    cleanups.push(() => window.removeEventListener('resize', onResize));

    const onKey = (event) => {
        // Core's keyboard module clicks a focused .menu_button on Enter's keydown, and our click handlers can
        // move focus to a native button (the tile behind a dialog); without this the same Enter's keypress
        // would press that button too. Core doesn't check defaultPrevented, so it still clicks once.
        if (event.key === 'Enter' && event.target instanceof Element && event.target.closest('.menu_button') && portal.contains(event.target)) {
            event.preventDefault();
            return;
        }
        // A core popup opened over the window keeps its own keys.
        if (!portal.contains(document.activeElement) && document.activeElement !== document.body) return;
        if (event.key === 'Escape') {
            event.stopPropagation();
            event.preventDefault();
            // The topmost dialog goes first (the crop dialog refuses while it saves), then the window.
            const top = topLayer();
            if (top) top._wtpClose?.();
            else close();
            return;
        }
        if (event.key !== 'Tab') return;
        // Keep Tab inside the topmost dialog, or the window.
        const scope = topLayer() ?? windowBox;
        const focusable = Array.from(scope.querySelectorAll(FOCUSABLE))
            .filter(node => node.offsetParent !== null && getComputedStyle(node).visibility !== 'hidden');
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        const inside = scope.contains(active);
        // The dialog itself (focused when it opens) counts as the start: Shift+Tab wraps to the end.
        if (event.shiftKey && (active === first || active === scope || !inside)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (active === last || !inside)) {
            event.preventDefault();
            first.focus();
        }
    };
    document.addEventListener('keydown', onKey, true);
    cleanups.push(() => document.removeEventListener('keydown', onKey, true));
    closeButton.addEventListener('click', close);
    scrim.addEventListener('click', close);

    // Inside <body>, like the Pop Out portal: core's theme toggles are body-class scoped.
    document.body.append(portal);
    // Draggable on desktop like the Pop Out; fixed in place on touch screens, and full screen on phones (CSS).
    if (!isMobileLayout()) {
        const drag = attachDragHandle(bar, windowBox);
        const reclamp = attachViewportReclamp(windowBox, window, DeferredResizeObserver);
        cleanups.push(() => drag.destroy(), () => reclamp.destroy());
    }
    windowBox.focus({ preventScroll: true });
    render();
    reload();

    current = { close, avatarId };
    return current;
}

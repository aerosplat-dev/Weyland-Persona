// Upload Expressions window (spec §10): the Expressions section of a registrar.weybooru.com character page,
// rebuilt here. Each upload or removal is saved at once. DOM is touched only inside openExpressionWindow().

import { CROP_HEIGHT, CROP_WIDTH, EXPRESSION_LABELS, OUTFITS, extensionFor, isAllowedImage } from '../expressions/core.js';
import { EXPRESSIONS } from './copy.js';

const PORTAL_ID = 'wtp-expr-portal';
const CAROUSEL_QUERY = '(max-width: 700px)';
const WEBP_QUALITY = 0.92;

function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    const { dataset, attrs, ...rest } = props;
    Object.assign(node, rest);
    if (dataset) Object.assign(node.dataset, dataset);
    for (const [name, value] of Object.entries(attrs ?? {})) node.setAttribute(name, value);
    node.append(...children);
    return node;
}

/** One rule line: strings, `{ tech }` code chips and `{ link, href }` links, as on the Registrar page. */
function ruleLine(parts) {
    return el('li', {}, parts.map((part) => {
        if (typeof part === 'string') return part;
        if (part.tech) return el('span', { className: 'wtp-expr-tech', textContent: part.tech });
        return el('a', { href: part.href, target: '_blank', rel: 'noopener noreferrer', textContent: part.link });
    }));
}

function cssUrl(path) {
    return `url("${String(path).replace(/["\\\n\r]/g, (c) => encodeURIComponent(c))}")`;
}

function toBlob(canvas, type, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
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
 * @returns {{ close: () => void }}
 */
export function openExpressionWindow({ personaName, avatarId, storage, getCropper, onChanged = () => {} }) {
    current?.close();

    const cleanups = [];
    let closed = false;
    let sets = {};
    /** label|outfit while saving, so a second click can't race the first. */
    const busy = new Set();
    let cropOpen = null;

    const portal = el('div', { id: PORTAL_ID });
    const backdrop = el('div', { className: 'wtp-expr-backdrop' });
    const titleId = 'wtp-expr-title';
    const closeButton = el('button', { type: 'button', className: 'wtp-expr-close', title: EXPRESSIONS.close }, [
        el('i', { className: 'fa-solid fa-xmark', attrs: { 'aria-hidden': 'true' } }),
    ]);
    closeButton.setAttribute('aria-label', EXPRESSIONS.close);
    const title = el('h1', { id: titleId, className: 'wtp-expr-modal-title', textContent: EXPRESSIONS.title(personaName) });
    const content = el('div', { className: 'wtp-expr-content' }, [
        el('p', { textContent: EXPRESSIONS.intro }),
        el('ul', {}, EXPRESSIONS.rules.map(ruleLine)),
    ]);
    const windowBox = el('section', { className: 'wtp-expr-window', tabIndex: -1, attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId } }, [
        el('div', { className: 'wtp-expr-titlebar' }, [title, closeButton]),
        content,
    ]);
    backdrop.append(windowBox);
    portal.append(backdrop);

    const isCarousel = () => Boolean(window.matchMedia?.(CAROUSEL_QUERY).matches);

    // --- Message box (the Registrar's confirm-only dialog) ---
    function showMessage(heading, message) {
        const ok = el('button', { type: 'button', className: 'wtp-expr-button', textContent: EXPRESSIONS.ok });
        const layer = el('div', { className: 'wtp-expr-backdrop wtp-expr-layer' }, [
            el('div', { className: 'wtp-expr-modal-box', attrs: { role: 'alertdialog' } }, [
                el('h1', { className: 'wtp-expr-modal-title', textContent: heading }),
                el('p', { className: 'wtp-expr-modal-message', textContent: message }),
                el('div', { className: 'wtp-expr-button-row' }, [ok]),
            ]),
        ]);
        ok.addEventListener('click', () => layer.remove());
        portal.append(layer);
        ok.focus();
    }

    // --- Sections ---
    const sections = OUTFITS.map(({ id, title: heading }) => {
        const grid = el('div', { className: 'wtp-expr-grid' });
        const items = EXPRESSION_LABELS.map((label) => {
            const remove = el('button', { type: 'button', className: 'wtp-expr-remove', title: EXPRESSIONS.remove }, [
                el('i', { className: 'fa-solid fa-xmark', attrs: { 'aria-hidden': 'true' } }),
            ]);
            remove.setAttribute('aria-label', `${EXPRESSIONS.remove}: ${label}`);
            const thumb = el('div', { className: 'wtp-expr-thumb', title: EXPRESSIONS.upload, tabIndex: 0, attrs: { role: 'button', 'aria-label': `${EXPRESSIONS.upload}: ${label}` } }, [
                el('i', { className: 'fa-solid fa-file-import wtp-expr-placeholder', attrs: { 'aria-hidden': 'true' } }),
            ]);
            const item = el('div', { className: 'wtp-expr-item', dataset: { expressionLabel: label } }, [
                el('div', { className: 'wtp-expr-item-head' }, [el('div', { className: 'wtp-expr-item-title', textContent: label }), remove]),
                thumb,
            ]);
            return { label, item, thumb, remove };
        });
        grid.append(...items.map(i => i.item));
        const section = el('div', { className: 'wtp-expr-section', dataset: { expressionVariation: id } }, [grid]);
        content.append(el('h2', { textContent: heading }), section);
        return { id, grid, items, section, centered: false };
    });

    function render() {
        for (const { id, items } of sections) {
            const byLabel = new Map((sets[id] ?? []).map(s => [String(s.label).toLowerCase(), s.path]));
            for (const { label, item, thumb } of items) {
                const path = byLabel.get(label);
                thumb.style.backgroundImage = path ? cssUrl(path) : '';
                thumb.classList.toggle('has-image', Boolean(path));
                item.classList.toggle('wtp-expr-busy', busy.has(`${label}|${id}`));
            }
        }
        sections.forEach(updateCarousel);
    }

    async function reload() {
        try {
            sets = await storage.listSets(avatarId);
        } catch (error) {
            console.warn('[Weyland-Persona] Listing expressions failed.', error);
            if (!closed) showMessage(EXPRESSIONS.failedTitle, EXPRESSIONS.loadFailed);
            sets = {};
        }
        if (!closed) render();
        return sets;
    }

    // --- Carousel (phones), as on the Registrar: the tile nearest the middle is the active one ---
    function updateCarousel(section) {
        const { grid, items } = section;
        if (!isCarousel()) {
            items.forEach(i => i.item.classList.remove('carousel-active'));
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
        items.forEach(i => i.item.classList.toggle('carousel-active', i.item === best));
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
        if (!isCarousel() || item.classList.contains('carousel-active')) return false;
        centerItem(section.grid, item, 'smooth');
        updateCarousel(section);
        return true;
    }

    // --- Crop dialog ---
    function openCrop(section, label, file) {
        const Cropper = getCropper();
        if (typeof Cropper !== 'function') {
            showMessage(EXPRESSIONS.failedTitle, EXPRESSIONS.noCropper);
            return;
        }
        const objectUrl = URL.createObjectURL(file);
        const img = el('img', { src: objectUrl, alt: 'Expression Upload Preview' });
        const loading = el('div', { className: 'wtp-crop-loading' }, [el('div', { className: 'wtp-crop-spinner' })]);
        const cancel = el('button', { type: 'button', className: 'wtp-expr-button wtp-expr-button-secondary', textContent: EXPRESSIONS.cancel });
        const save = el('button', { type: 'button', className: 'wtp-expr-button', textContent: EXPRESSIONS.save });
        const layer = el('div', { className: 'wtp-expr-backdrop wtp-expr-layer wtp-crop-layer' }, [
            el('div', { className: 'wtp-expr-modal-box wtp-crop-box', attrs: { role: 'dialog', 'aria-modal': 'true' } }, [
                el('h1', { className: 'wtp-expr-modal-title', textContent: EXPRESSIONS.cropTitle }),
                el('div', { className: 'wtp-crop-wrap' }, [img, loading]),
                el('div', { className: 'wtp-expr-button-row wtp-crop-buttons' }, [cancel, save]),
            ]),
        ]);
        portal.append(layer);

        let cropper = null;
        let saving = false;
        function closeCrop() {
            if (cropOpen !== closeCrop) return;
            cropOpen = null;
            try { cropper?.destroy(); } catch { /* already gone */ }
            URL.revokeObjectURL(objectUrl);
            layer.remove();
        }
        cropOpen = closeCrop;
        cancel.addEventListener('click', closeCrop);
        layer.addEventListener('click', (event) => {
            if (event.target === layer && !saving) closeCrop();
        });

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
            saving = true;
            busy.add(key);
            save.disabled = true;
            cancel.disabled = true;
            loading.classList.add('wtp-crop-loading-visible');
            try {
                const canvas = cropper.getCroppedCanvas({
                    width: CROP_WIDTH, height: CROP_HEIGHT, imageSmoothingEnabled: true, imageSmoothingQuality: 'high',
                });
                if (!canvas) throw new Error('The image could not be cropped.');
                // WebP where the browser can encode it (it falls back to PNG otherwise).
                const blob = await toBlob(canvas, 'image/webp', WEBP_QUALITY) ?? await toBlob(canvas, 'image/png');
                if (!blob) throw new Error('The image could not be encoded.');
                await storage.upload(avatarId, section.id, label, blob, extensionFor(blob.type));
                closeCrop();
                const fresh = await reload();
                onChanged(fresh);
            } catch (error) {
                console.warn('[Weyland-Persona] Uploading an expression failed.', error);
                showMessage(EXPRESSIONS.failedTitle, error?.message || EXPRESSIONS.failedTitle);
            } finally {
                saving = false;
                busy.delete(key);
                save.disabled = false;
                cancel.disabled = false;
                loading.classList.remove('wtp-crop-loading-visible');
                if (!closed) render();
            }
        });
    }

    function startUpload(section, entry, file) {
        if (busy.has(`${entry.label}|${section.id}`)) return;
        if (centerFirst(section, entry.item)) return;
        if (!isAllowedImage(file)) {
            showMessage(EXPRESSIONS.unsupportedTitle, EXPRESSIONS.unsupported);
            return;
        }
        openCrop(section, entry.label, file);
    }

    function pickFile(section, entry) {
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
        if (busy.has(key)) return;
        if (centerFirst(section, entry.item)) return;
        if (!entry.thumb.classList.contains('has-image')) return;
        busy.add(key);
        render();
        try {
            await storage.remove(avatarId, section.id, entry.label);
            const fresh = await reload();
            onChanged(fresh);
        } catch (error) {
            console.warn('[Weyland-Persona] Removing an expression failed.', error);
            showMessage(EXPRESSIONS.failedTitle, EXPRESSIONS.removeFailed);
        } finally {
            busy.delete(key);
            if (!closed) render();
        }
    }

    const hasFiles = (dt) => Boolean(dt) && (Array.from(dt.types ?? []).includes('Files') || Array.from(dt.items ?? []).some(i => i.kind === 'file'));
    for (const section of sections) {
        for (const entry of section.items) {
            const { item, thumb, remove } = entry;
            thumb.addEventListener('click', (event) => {
                event.preventDefault();
                if (centerFirst(section, item)) return;
                pickFile(section, entry);
            });
            thumb.addEventListener('keydown', (event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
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
    // A drop anywhere else in the window must not open the file in the browser tab.
    portal.addEventListener('dragover', (event) => { if (hasFiles(event.dataTransfer)) event.preventDefault(); });
    portal.addEventListener('drop', (event) => {
        event.preventDefault();
        portal.querySelectorAll('.wtp-expr-drop-active').forEach(n => n.classList.remove('wtp-expr-drop-active'));
    });

    function close() {
        if (closed) return;
        closed = true;
        cropOpen?.();
        cleanups.forEach(fn => fn());
        portal.remove();
        if (current?.close === close) current = null;
    }

    const onResize = () => sections.forEach(updateCarousel);
    window.addEventListener('resize', onResize);
    cleanups.push(() => window.removeEventListener('resize', onResize));
    const onKey = (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        // The topmost layer goes first: a message, then the crop dialog (not while it saves), then the window.
        const layers = portal.querySelectorAll('.wtp-expr-layer');
        const top = layers[layers.length - 1];
        if (!top) close();
        else if (!top.classList.contains('wtp-crop-layer')) top.remove();
        else if (!top.querySelector('.wtp-crop-loading-visible')) cropOpen?.();
    };
    document.addEventListener('keydown', onKey, true);
    cleanups.push(() => document.removeEventListener('keydown', onKey, true));
    closeButton.addEventListener('click', close);
    backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) close();
    });

    // Inside <body>, like the Pop Out portal: core's theme toggles are body-class scoped.
    document.body.append(portal);
    windowBox.focus();
    render();
    reload();

    current = { close };
    return current;
}

// Copied from Weyland-WorldInfoMonitor (separate repo, so no cross-extension import);
// differences: the dragging class prefix, drag start and reclampElement measuring the layout box, and the
// geometry helpers at the bottom.
const MOBILE_MEDIA_QUERY = '(max-width: 700px), (pointer: coarse)';

/**
 * Keeps a desktop tool window recoverable without forcing the entire frame
 * on-screen. The titlebar can never move above or fully below the viewport,
 * and at least minVisible horizontal pixels remain available to grab.
 *
 * @param {number} left
 * @param {number} top
 * @param {number} width
 * @param {number} height
 * @param {number} viewportWidth
 * @param {number} viewportHeight
 * @param {number} [minVisible]
 * @returns {{left: number, top: number}}
 */
export function clampPosition(left, top, width, height, viewportWidth, viewportHeight, minVisible = 120) {
    const safeWidth = Math.max(0, width);
    const safeViewportWidth = Math.max(0, viewportWidth);
    const safeViewportHeight = Math.max(0, viewportHeight);
    const visibleX = Math.min(Math.max(0, minVisible), safeWidth || safeViewportWidth);
    const visibleY = Math.min(80, Math.max(0, minVisible), Math.max(0, height) || safeViewportHeight);
    const minimumLeft = -safeWidth + visibleX;
    const maximumLeft = safeViewportWidth - visibleX;
    const maximumTop = Math.max(0, safeViewportHeight - visibleY);

    return {
        left: Math.max(minimumLeft, Math.min(maximumLeft, left)),
        top: Math.max(0, Math.min(maximumTop, top)),
    };
}

/**
 * @param {(query: string) => {matches: boolean}} [matchMediaFn]
 * @returns {boolean}
 */
export function isMobileLayout(matchMediaFn = (query) => window.matchMedia(query)) {
    return matchMediaFn(MOBILE_MEDIA_QUERY).matches;
}

/**
 * Applies the current viewport clamp to an element.
 *
 * @param {HTMLElement} windowElement
 * @param {Window} [windowRef]
 * @returns {{left: number, top: number}}
 */
export function reclampElement(windowElement, windowRef = window) {
    // Layout box, not getBoundingClientRect(): the open animation scales the window, and writing
    // that scaled rect back as left/top would nudge the window a few pixels on every open.
    const position = clampPosition(
        windowElement.offsetLeft,
        windowElement.offsetTop,
        windowElement.offsetWidth,
        windowElement.offsetHeight,
        windowRef.innerWidth,
        windowRef.innerHeight,
    );
    windowElement.style.left = `${position.left}px`;
    windowElement.style.top = `${position.top}px`;
    return position;
}

/**
 * Adds desktop mouse dragging to a titlebar. Interactive titlebar controls
 * never begin a drag. Every installed listener has a matching destroy path.
 *
 * @param {HTMLElement} handleElement
 * @param {HTMLElement} windowElement
 * @param {Window} [windowRef]
 * @returns {{destroy: () => void}}
 */
export function attachDragHandle(handleElement, windowElement, windowRef = window) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    function onMouseDown(event) {
        const target = event.target instanceof Element ? event.target : null;
        if (event.button !== 0 || target?.closest('button, input, select, textarea, a, label')) return;

        dragging = true;
        startX = event.clientX;
        startY = event.clientY;
        // Layout box, as in reclampElement: a grab during the open animation must not jump.
        startLeft = windowElement.offsetLeft;
        startTop = windowElement.offsetTop;
        handleElement.classList.add('wtp-is-dragging');
        event.preventDefault();
    }

    function onMouseMove(event) {
        if (!dragging) return;

        const rect = windowElement.getBoundingClientRect();
        const position = clampPosition(
            startLeft + event.clientX - startX,
            startTop + event.clientY - startY,
            rect.width,
            rect.height,
            windowRef.innerWidth,
            windowRef.innerHeight,
        );
        windowElement.style.left = `${position.left}px`;
        windowElement.style.top = `${position.top}px`;
    }

    function onMouseUp() {
        if (!dragging) return;
        dragging = false;
        handleElement.classList.remove('wtp-is-dragging');
    }

    handleElement.addEventListener('mousedown', onMouseDown);
    windowRef.addEventListener('mousemove', onMouseMove);
    windowRef.addEventListener('mouseup', onMouseUp);

    return {
        destroy() {
            dragging = false;
            handleElement.classList.remove('wtp-is-dragging');
            handleElement.removeEventListener('mousedown', onMouseDown);
            windowRef.removeEventListener('mousemove', onMouseMove);
            windowRef.removeEventListener('mouseup', onMouseUp);
        },
    };
}

/**
 * Re-clamps after viewport changes and native desktop resizing. ResizeObserver
 * is optional so the helper remains usable in older embedded browsers and in
 * pure unit tests.
 *
 * @param {HTMLElement} windowElement
 * @param {Window} [windowRef]
 * @param {typeof ResizeObserver|null} [ResizeObserverClass]
 * @returns {{reclamp: () => void, destroy: () => void}}
 */
export function attachViewportReclamp(
    windowElement,
    windowRef = window,
    ResizeObserverClass = windowRef.ResizeObserver ?? null,
) {
    function reclamp() {
        if (windowElement.hidden) return;
        reclampElement(windowElement, windowRef);
    }

    function onViewportResize() {
        reclamp();
    }

    const resizeObserver = ResizeObserverClass
        ? new ResizeObserverClass(() => reclamp())
        : null;

    windowRef.addEventListener('resize', onViewportResize);
    resizeObserver?.observe(windowElement);

    return {
        reclamp,
        destroy() {
            windowRef.removeEventListener('resize', onViewportResize);
            resizeObserver?.disconnect();
        },
    };
}

const GEOMETRY_KEYS = ['left', 'top', 'width', 'height'];
const MIN_SIZE = 200;

/**
 * Reads a saved window geometry. Anything malformed (bad JSON, missing or
 * non-finite numbers, a size too small to use) yields null: the window then
 * opens at its CSS default.
 *
 * @param {string|null|undefined} raw
 * @returns {{left: number, top: number, width: number, height: number}|null}
 */
export function parseGeometry(raw) {
    let value;
    try {
        value = JSON.parse(String(raw ?? ''));
    } catch {
        return null;
    }
    if (!value || typeof value !== 'object') return null;
    const geometry = {};
    for (const key of GEOMETRY_KEYS) {
        const number = value[key];
        if (typeof number !== 'number' || !Number.isFinite(number)) return null;
        geometry[key] = Math.round(number);
    }
    if (geometry.width < MIN_SIZE || geometry.height < MIN_SIZE) return null;
    return geometry;
}

/**
 * Fits a saved geometry into the current viewport: the size shrinks to leave a
 * 12px margin, then the position is clamped so the titlebar stays reachable.
 *
 * @param {{left: number, top: number, width: number, height: number}} geometry
 * @param {number} viewportWidth
 * @param {number} viewportHeight
 * @returns {{left: number, top: number, width: number, height: number}}
 */
export function fitGeometry(geometry, viewportWidth, viewportHeight) {
    const width = Math.max(0, Math.min(geometry.width, viewportWidth - 24));
    const height = Math.max(0, Math.min(geometry.height, viewportHeight - 24));
    const { left, top } = clampPosition(geometry.left, geometry.top, width, height, viewportWidth, viewportHeight);
    return { left, top, width, height };
}

/** Bounds for the pop-out's list/details split, as a percentage of the block's width. */
export const SPLIT_MIN = 20;
export const SPLIT_MAX = 80;

const clampSplit = (value) => Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, value));

/**
 * Reads a saved split percentage, clamped to the bounds; null when unusable.
 * @param {string|null|undefined} raw
 * @returns {number|null}
 */
export function parseSplit(raw) {
    if (raw === null || raw === undefined || String(raw).trim() === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) ? clampSplit(value) : null;
}

/**
 * The split percentage for a pointer at clientX over a block spanning [left, left + width].
 * @returns {number|null} null for a block with no width
 */
export function splitFromPointer(clientX, left, width) {
    if (!(width > 0)) return null;
    return clampSplit(((clientX - left) / width) * 100);
}

export { MOBILE_MEDIA_QUERY };

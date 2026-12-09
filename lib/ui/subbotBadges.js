// "S" badges on subbot-enabled personas in core's persona list (list and grid views).
// Core rebuilds the list's children on every render, so the badges are re-applied after each one.
// DOM is touched only inside mountSubbotBadges(), so this module imports cleanly in Node.

import { MODULE_NAME } from '../format.js';
import { SUBBOT_BADGE_TITLE } from './copy.js';

const LOG_PREFIX = `[${MODULE_NAME}]`;
const BADGE_CLASS = 'wtp-subbot-badge';

/**
 * @param {{ isSubbot: (avatarId: string) => boolean }} options
 * @returns {{ refresh: () => void }}
 */
export function mountSubbotBadges({ isSubbot }) {
    const list = document.getElementById('user_avatar_block');
    if (!list) {
        console.warn(`${LOG_PREFIX} #user_avatar_block not found; subbot badges are not shown.`);
        return { refresh() {} };
    }

    function refresh() {
        for (const container of list.querySelectorAll('.avatar-container[data-avatar-id]')) {
            const avatar = container.querySelector('.avatar');
            if (!avatar) continue;
            const existing = avatar.querySelector(`.${BADGE_CLASS}`);
            let on = false;
            try {
                on = isSubbot(container.getAttribute('data-avatar-id'));
            } catch (error) {
                console.error(`${LOG_PREFIX} Reading the subbot setting failed.`, error);
            }
            if (on && !existing) {
                const badge = document.createElement('span');
                badge.className = BADGE_CLASS;
                badge.textContent = 'S';
                badge.title = SUBBOT_BADGE_TITLE;
                badge.setAttribute('aria-label', SUBBOT_BADGE_TITLE);
                avatar.append(badge);
            } else if (!on && existing) {
                existing.remove();
            }
        }
    }

    // Only the list's direct children: our own badge inserts (deeper down) don't retrigger this.
    let queued = false;
    new MutationObserver(() => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => {
            queued = false;
            refresh();
        });
    }).observe(list, { childList: true });
    refresh();

    return { refresh };
}

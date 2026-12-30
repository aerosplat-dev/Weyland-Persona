// Keeps an open MuseBox showing what the panel just saved. MuseBox re-reads its data when its window gets focus,
// but not while a persona editor is open; that editor would then have its next Save refused as outdated. Uses only
// what MuseBox itself listens to (focus, museBack). Whenever something there could be lost it does nothing: the
// worst case is MuseBox refusing that Save, and it catches up when it is opened again.

/** Work in MuseBox that closing or redrawing a view would lose. */
function isBusy(museWindow) {
    const doc = museWindow.document;
    // The sprite studio, painter and dialogs sit on top; a reply being written would be cancelled.
    if (museWindow.__museStudioClose || museWindow.__musePainterClose) return true;
    if (doc.querySelector('.modal-backdrop') || doc.querySelector('.ask-stream')) return true;
    // A question typed to Muse. Its answers and suggestions are kept by MuseBox itself.
    return Boolean(doc.querySelector('.composer-input')?.value.trim());
}

/**
 * @param {Window|null|undefined} museWindow the MuseBox frame's window, if it is open
 * @param {string} personaName the persona that was saved
 */
export function refreshMuseBox(museWindow, personaName) {
    const doc = museWindow?.document;
    if (!doc || typeof museWindow.museBack !== 'function' || isBusy(museWindow)) return;
    const bar = doc.querySelector('.studio-bar');
    if (bar) {
        if (bar.querySelector('input')?.value.trim() !== personaName.trim()) return;
        // The button reads Save with unsaved changes and Saving… (also disabled) during a save.
        const button = bar.querySelector('button');
        if (!button?.disabled || button.textContent.trim() !== 'Saved') return;
        museWindow.museBack();
    }
    museWindow.dispatchEvent(new museWindow.Event('focus'));
}

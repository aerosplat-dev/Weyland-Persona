// Splits inclusion groups per matched species key so same-group species lore
// can all activate instead of competing. Only the top-level `group` is written.

export const SYNTHETIC_GROUP_TAG = '::wtp::';

export function exemptSpeciesEntries(lists, speciesText, matcher, substituteParams) {
    const text = String(substituteParams(speciesText) ?? '').trim();
    if (!text) return 0;
    let moved = 0;
    for (const list of lists) {
        for (const entry of list) {
            if (entry.disable || entry.constant || !entry.group || !Array.isArray(entry.key)) continue;
            const groups = String(entry.group).split(/,\s*/).filter(Boolean);
            if (!groups.length) continue;
            const k = matcher.firstActivatingKey(entry, text);
            if (k === null) continue;
            const tag = String(substituteParams(k) ?? '').trim().toLowerCase().replaceAll(',', '_');
            entry.group = groups.map(g => g + SYNTHETIC_GROUP_TAG + tag).join(',');
            moved++;
        }
    }
    return moved;
}

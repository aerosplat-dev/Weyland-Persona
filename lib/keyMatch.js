// Mirrors core World Info key matching (WorldInfoBuffer.matchKeys and the
// primary/secondary activation logic) against a species string only.
// No core imports: parseRegexFromString and substituteParams are injected.

const escapeRegex = (s) => s.replace(/[/\-\\^$*+?.()|[\]{}]/g, '\\$&');

export function createKeyMatcher({ substituteParams, parseRegexFromString, getCaseSensitive, getMatchWholeWords }) {
    function matchKey(text, key, entry) {
        // Core: `substituted && matchKeys(text, substituted.trim(), entry)` (truthy check before trim).
        const substituted = substituteParams(key);
        if (!substituted) return false;
        // Core scans the species through addInject, so its haystack segment is MATCHER + text.
        return matchResolved('\x01' + text, substituted.trim(), entry);
    }

    function matchResolved(text, needle, entry) {
        const keyRegex = parseRegexFromString(needle);
        if (keyRegex) return keyRegex.test(text);

        const caseSensitive = entry.caseSensitive ?? getCaseSensitive();
        const haystack = caseSensitive ? text : text.toLowerCase();
        const transformed = caseSensitive ? needle : needle.toLowerCase();
        const wholeWords = entry.matchWholeWords ?? getMatchWholeWords();

        if (!wholeWords) return haystack.includes(transformed);
        if (transformed.split(/\s+/).length > 1) return haystack.includes(transformed);
        return new RegExp(`(?:^|\\W)(${escapeRegex(transformed)})(?:$|\\W)`).test(haystack);
    }

    function secondariesPass(entry, text) {
        const logic = entry.selectiveLogic ?? 0;
        let any = false;
        let all = true;
        for (const k of entry.keysecondary) {
            const hit = matchKey(text, k, entry);
            if (hit) any = true; else all = false;
            if (logic === 0 && hit) return true;
            if (logic === 1 && !hit) return true;
        }
        if (logic === 2 && !any) return true;
        if (logic === 3 && all) return true;
        return false;
    }

    function firstActivatingKey(entry, text) {
        if (!Array.isArray(entry.key)) return null;
        const k = entry.key.find(key => matchKey(text, key, entry));
        if (k === undefined) return null;
        const hasSecondary = entry.selective && Array.isArray(entry.keysecondary) && entry.keysecondary.length;
        if (hasSecondary && !secondariesPass(entry, text)) return null;
        return k;
    }

    return { matchKey, firstActivatingKey };
}

// User-facing copy for the persona panel (spec §6). Plain data, no DOM.

export const LABELS = Object.freeze({
    fullName: 'Full Name',
    age: 'Age',
    gender: 'Gender',
    pronouns: 'Pronouns',
    species: 'Species',
    degree: 'Degree',
    description: 'Description',
    personality: 'Personality',
    room: 'Room',
    relationships: 'Relationships',
    history: 'History',
    exclude: 'Exclude',
    subbot: 'Use as subbot when inactive',
    subbotLocation: 'Room / Location',
    subbotSummary: 'Summary',
    expressions: 'Expressions',
    sideExpressions: 'Show on right while active',
});

/** Tooltip on the "S" badge in the persona list. */
export const SUBBOT_BADGE_TITLE = 'Use as subbot when inactive is on: an NPC while another persona is active';

/** Pop-out window copy. */
export const POPOUT = Object.freeze({
    button: 'Pop Out',
    buttonTitle: 'Open Persona Management in a floating window',
    title: 'PERSONA MANAGEMENT',
    close: 'Dock Persona Management back into this panel',
    note: 'Persona Management is open in a floating window.',
    dock: 'Dock',
    splitter: 'Drag to resize the persona list and the persona details',
});

/** Empty copy means no info icon for that field. */
export const TOOLTIPS = Object.freeze({
    fullName: 'Only text inside the persona block. {{user}} always comes from the persona\'s name at the top of this panel (the name set when the persona was created), not from this field.',
    age: 'Whole number, 19–90. Enter the persona\'s age in their Freshman year; Weyland\'s {{getvar::NNYO}} macro scales it automatically to the school year chosen in the scenario.',
    gender: '',
    pronouns: '',
    species: 'Also fed into World Info scanning, so lore for this species loads automatically (Weyland\'s species lore, or entries in your own lorebooks keyed on the same word). Hybrids work: "Demonid (Incubus)" loads both. Every word is matched against lorebook keywords, so stick to species names rather than extra description.',
    degree: '',
    description: '',
    personality: 'Write the persona\'s likes, dislikes and speech style here. This matters most for a persona used as a subbot: as an NPC, this is what the model goes on to portray the persona accurately.',
    room: '',
    relationships: '',
    history: 'Keep it short: 3–4 paragraphs at most, limited to what the model needs to understand the persona\'s existing relationships with NPCs who may show up. For longer, detailed history, use the persona lorebook (globe button above), which loads entries only when relevant.',
    subbot: 'While another persona is active, this one appears in the character roster and loads as an NPC whenever its name comes up in chat, like Weyland\'s own subbots. Room / Location and Summary appear only in its roster line.',
    subbotLocation: '',
    subbotSummary: 'A few words for the roster line, 100 characters at most.',
    exclude: 'Keeps what you\'ve written but leaves it out of the persona until you untick it.',
    expressions: 'Portraits for this persona, in a Registrar character\'s three sets. With Use as subbot when inactive on, they show when this persona speaks in roleplay (__Name:__) while another persona is active; changes show after a page reload once that name has appeared.',
    sideExpressions: 'While you play as this persona, the right-hand side-character portrait shows this persona instead, in the main character\'s outfit and in the mood of your last message. Needs at least one uploaded expression.',
});

/** Upload Expressions window copy (spec §10): the Registrar's Expressions section, adapted. */
export const EXPRESSIONS = Object.freeze({
    button: 'Upload Expressions',
    buttonTitle: 'Upload, replace or remove this persona\'s expression images',
    count: (n, total) => `${n} / ${total}`,
    title: (name) => `EXPRESSIONS · ${String(name).toLocaleUpperCase()}`,
    close: 'Close',
    intro: 'Images of your persona which will appear in Weyland Tavern: when the persona speaks as a subbot, and on the right while you play as them if that option is ticked. Each image is saved as soon as you upload it.',
    rules: [
        ['All images will be cropped and resized to 768 x 1280.'],
        ['Only the ', { tech: 'avif' }, ', ', { tech: 'png' }, ', and ', { tech: 'webp' }, ' formats are supported.'],
        ['For best results, frame your character from mid-thigh up.'],
        ['Tools like ', { link: 'Photoroom', href: 'https://photoroom.com' }, ' are ideal for removing backgrounds.'],
    ],
    remove: 'Remove Expression',
    upload: 'Upload Expression',
    cropTitle: (label) => `CROP · ${String(label).toLocaleUpperCase()}`,
    cropAlt: 'Expression to crop',
    cancel: 'Cancel',
    save: 'Upload',
    unsupportedTitle: 'UNSUPPORTED FORMAT',
    unsupported: 'Expression uploads support PNG, WebP, and AVIF only.',
    failedTitle: 'UPLOAD FAILED',
    uploadFailed: 'The image could not be uploaded.',
    cropFailed: 'The image could not be cropped.',
    removeFailedTitle: 'REMOVE FAILED',
    removeFailed: 'Removing the expression failed.',
    loadFailedTitle: 'LOADING FAILED',
    loadFailed: 'The expressions could not be loaded.',
    noCropper: 'The image cropper is not available.',
    ok: 'OK',
});

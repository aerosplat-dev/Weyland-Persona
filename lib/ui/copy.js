// User-facing copy for the persona panel (spec §6). Plain data, no DOM.

export const LABELS = Object.freeze({
    fullName: 'Full Name',
    age: 'Age',
    gender: 'Gender',
    pronouns: 'Pronouns',
    species: 'Species',
    degree: 'Degree',
    other: 'Other',
    appearance: 'Appearance',
    personality: 'Personality',
    room: 'Room',
    relationships: 'Relationships',
    history: 'History',
    exclude: 'Exclude',
    include: 'Include in Active Persona',
    subbotExtras: 'Subbot Extras',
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

/** Messages while saving. */
export const SAVE = Object.freeze({
    title: 'Persona',
    failed: 'Your persona changes could not be saved. They are kept in the panel and saved with your next change.',
    conflict: 'This field was also changed in MuseBox or another window. That version was kept.',
});

/** Extension settings: the one-time repair. */
export const REPAIR = Object.freeze({
    title: 'Weyland Persona',
    button: 'Fix Old Persona Formatting',
    hint: 'For personas made before Weyland Tavern got MuseBox. If one shows leftover tags or its text ended up in the wrong field, this puts it in the current format. Personas that are fine are left alone.',
    nothing: 'All your personas are already in the current format.',
    confirmTitle: 'Fix old persona formatting?',
    confirm: (names) => `These personas will be rewritten: ${names.join(', ')}.`,
    confirmMore: 'Only the old tags are removed; if a field was filled in twice, both texts are kept. Personality, Relationships and History move under Subbot Extras. For a copy first, use Backup in Persona Management.',
    fixed: (names) => `Fixed: ${names.join(', ')}. Have a quick look at their fields.`,
    failed: (names) => `Could not be saved: ${names.join(', ')}. Nothing was changed there; try again.`,
});

/** Empty copy means no info icon for that field. */
export const TOOLTIPS = Object.freeze({
    fullName: 'Only text inside the persona block. {{user}} always comes from the persona\'s name at the top of this panel (the name set when the persona was created), not from this field.',
    age: 'Whole number, 19–90. Enter the persona\'s age in their Freshman year; Weyland\'s {{getvar::NNYO}} macro scales it automatically to the school year chosen in the scenario.',
    gender: '',
    pronouns: '',
    species: 'Also fed into World Info scanning, so lore for this species loads automatically (Weyland\'s species lore, or entries in your own lorebooks keyed on the same word). Hybrids work: "Demonid (Incubus)" loads both. Every word is matched against lorebook keywords, so stick to species names rather than extra description.',
    degree: '',
    other: 'Text in this persona that doesn\'t belong to any field here, for example something you added in MuseBox. It is sent like everything else. Move it into a field, or leave it.',
    appearance: 'The same text as Appearance in MuseBox: change it in either place. The outfit is separate and comes from MuseBox.',
    personality: 'Write the persona\'s likes, dislikes and speech style here. As a subbot, this is what the model goes on to portray the persona accurately, so it is always sent then.',
    room: '',
    relationships: 'Who this persona knows and how they get along. Always sent when the persona is used as a subbot.',
    history: 'Always sent when the persona is used as a subbot. Keep it short: 3–4 paragraphs at most, limited to what the model needs to understand the persona\'s existing relationships with NPCs who may show up. For longer, detailed history, use the persona lorebook (globe button above), which loads entries only when relevant.',
    subbot: 'While another persona is active, this one appears in the character roster and loads as an NPC whenever its name comes up in chat, like Weyland\'s own subbots. Room / Location and Summary appear only in its roster line.',
    subbotLocation: '',
    subbotSummary: 'A few words for the roster line, 100 characters at most.',
    exclude: 'Keeps what you\'ve written but leaves it out of the persona until you untick it.',
    include: 'Off: kept in this persona\'s Notes in MuseBox and left out while you play as them. MuseBox\'s Ten-Minute Rule: a persona holds only what others could notice within ten minutes of meeting them. On: moved into the persona itself and sent with every message. Subbots always get it.',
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

// Settings for sharing readers' fill-in-the-blank words.
// Leave the links empty and sharing stays switched off: readers' words are
// still saved on their own device.
window.FRAGMENTS_CONFIG = {
  // Google Form that collects shared words. Paste its "formResponse" link here,
  // e.g. https://docs.google.com/forms/d/e/FORM_ID/formResponse
  shareFormUrl: 'https://docs.google.com/forms/d/e/1FAIpQLScFn84IhF6MYLITWB-udO-fOHHyYBjHZTNehsV-1LYtTEwAVQ/formResponse',
  // The form's question ids (entry.XXXXXXXX) for each piece of information.
  fields: {
    fragment: 'entry.1423104404',     // Fragment
    words: 'entry.92188050',          // Words
    name: 'entry.1042873562',         // Name
    showPublicly: 'entry.1740415340'  // Show publicly ("Yes" or "No")
  },
  // A published Google Sheet (File > Share > Publish to web > CSV) that lists
  // only the responses Tatianna has approved. Columns: fragment, words, name
  // PASTE THE PUBLISHED CSV LINK BETWEEN THE QUOTES BELOW
  approvedCsvUrl: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQ0NCP0wYUPVxPnnteCvCiFOtY8qIxlyKh_FTIPxMQEHHtxkcqKjvK6hbd4PrwdQ8o6nYmUPAtTufq4/pub?gid=707191640&single=true&output=csv'
};

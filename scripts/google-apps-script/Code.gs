/** @OnlyCurrentDoc  (asks Google for access to this one Sheet only, not all your files) */

/**
 * Al-Zahra Library: a read-only feed of the "Cataloged Books" tab, for the website.
 *
 * This code lives in the Google Sheet itself (Extensions > Apps Script). It is kept here only so
 * there is a copy with the website's code. Pasting a new version into the Sheet's editor does not
 * change anything until you also choose Deploy > Manage deployments > Edit > New version.
 *
 * What it gives:
 *   <web app URL>                  { version, tab, readAt, values }   every cell of the tab, as shown
 *   <web app URL>?versionOnly=1    { version }                        just the fingerprint (quick check)
 *
 * "version" is a fingerprint of everything in the tab: it changes whenever any cell changes, and
 * stays the same otherwise. The website keeps the version it was built from, so the hourly check
 * can tell whether the Sheet has changed since.
 *
 * Only this tab can be read through the feed. The rest of the Sheet stays private. Anyone who has
 * the web app's URL can read this tab, so keep the URL secret (it goes in GitHub's secrets only).
 * The feed never changes the Sheet. (fillWebsiteIds, below, is separate: it runs on its own hourly timer.)
 */
const TAB = "Cataloged Books";

function doGet(e) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB);
  if (!sheet) return json({ error: `No tab named "${TAB}"` });
  const values = sheet.getDataRange().getDisplayValues(); // the text as shown in the Sheet
  const version = fingerprint(JSON.stringify(values));
  if (e && e.parameter && e.parameter.versionOnly) return json({ version });
  return json({ version, tab: TAB, readAt: new Date().toISOString(), values });
}

/** The first 16 characters of the SHA-256 of the text: a short, stable fingerprint. */
function fingerprint(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return bytes.map((b) => ((b + 256) % 256).toString(16).padStart(2, "0")).join("").slice(0, 16);
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------------------------------------------------------------------------------------
 * Website IDs for new books, filled in by the Sheet itself once an hour.
 *
 * Every book has a Website ID: the number in its web address (e.g. /books/774-…/). This gives each
 * new book the next free number, so its address never changes. It writes ONLY into empty cells of
 * the "Website ID" column; numbers already there are never changed, and no other column is touched.
 * The numbers are the same ones the website gives new books for the time being.
 *
 * To switch it on: choose "setUpHourlyIds" in the menu at the top of the editor and click Run, once.
 * (It numbers any new books straight away, then every hour.) To switch it off: Triggers (the clock
 * icon on the left) > the "fillWebsiteIds" row > ⋮ > Delete trigger.
 * ------------------------------------------------------------------------------------------- */

function setUpHourlyIds() {
  for (const t of ScriptApp.getProjectTriggers()) {
    if (t.getHandlerFunction() === "fillWebsiteIds") ScriptApp.deleteTrigger(t); // never two of them
  }
  ScriptApp.newTrigger("fillWebsiteIds").timeBased().everyHours(1).create();
  fillWebsiteIds();
}

function fillWebsiteIds() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return; // already running
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB);
    if (!sheet) throw new Error(`No tab named "${TAB}"`);
    const values = sheet.getDataRange().getDisplayValues();
    const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, " ");
    const col = values[0].findIndex((h) => norm(h) === "website id");
    if (col < 0) throw new Error('No "Website ID" column');

    // The numbers already given. A mistake here is left for a person to fix: nothing is written.
    const seen = new Set();
    let highest = 0;
    for (let r = 1; r < values.length; r++) {
      const v = values[r][col].trim();
      if (!v) continue;
      if (!/^\d+$/.test(v)) throw new Error(`Row ${r + 1}: Website ID "${v}" is not a number. Nothing was written.`);
      if (seen.has(v)) throw new Error(`Website ID ${v} is used twice. Nothing was written.`);
      seen.add(v);
      highest = Math.max(highest, Number(v));
    }
    if (!seen.size) return; // no IDs at all yet: leave the first numbering to the website's sync

    // Also never reuse the number of a book that was deleted: remember the highest number ever given.
    const props = PropertiesService.getScriptProperties();
    let next = Math.max(highest, Number(props.getProperty("highestId") || 0)) + 1;
    let filled = 0;
    for (let r = 1; r < values.length; r++) {
      const row = values[r];
      if (row[col].trim()) continue; // has a number already
      if (!row.some((v) => String(v).trim() !== "")) continue; // an empty row
      sheet.getRange(r + 1, col + 1).setValue(next);
      next++;
      filled++;
    }
    props.setProperty("highestId", String(next - 1));
    if (filled) console.log(`Gave ${filled} new book(s) a Website ID (up to ${next - 1}).`);
  } finally {
    lock.releaseLock();
  }
}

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
 * The feed never changes the Sheet.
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

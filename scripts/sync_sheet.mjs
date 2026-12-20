#!/usr/bin/env node
/**
 * Sync the website with the librarian's Google Sheet (the "source of truth").
 *
 *   npm run sync-sheet                               read the sheet, back it up, rebuild the site's data
 *   npm run sync-sheet -- --write-back --dry-run     also SHOW what would be written into the sheet
 *   npm run sync-sheet -- --write-back               also WRITE it (empty cells only)
 *   npm run sync-sheet -- --feed                     read the tab through the Sheet's own web link instead
 *                                                    (no key file needed; this is what every deploy runs)
 *
 * What it does:
 *  1. Reads the "Cataloged Books" tab with a Google service account
 *     (key file: private/google-service-account.json, never committed).
 *  2. Saves a full backup of the tab in private/sheet/backups/ before anything else.
 *  3. Gives every book a fixed Website ID (column "Website ID"). The very first time, the ID is the
 *     book's position in the list, which matches the website's existing book links. Books added
 *     later get the next free number. IDs never change after that, even if rows are moved.
 *  4. Description edits made in the sheet are used on the website (a librarian's edit always wins).
 *     "Needs Review" = yes hides that book's description (never the book itself) until someone clears it.
 *     Unconfirmed drafts are written to the sheet, highlighted pink, and are NOT shown on the website;
 *     when a librarian clears their "Needs Review" cell, the (possibly corrected) draft goes on the site.
 *  5. Rebuilds data/books.json with scripts/clean_catalog.py (the original CSV is not touched).
 *  6. With --write-back, fills the program's own columns at the far right (see NEW_COLUMNS). The
 *     librarian's columns are never touched. A program cell is written only if it is empty, or still
 *     holds exactly what this program last wrote there (record: data/sheet-written.json), so
 *     anything a person typed wins. --dry-run shows the changes without making them.
 *
 * --feed: reads the tab through the Apps Script web link (scripts/google-apps-script/Code.gs), whose
 * address is the secret SHEET_FEED_URL (in GitHub's secrets, or in .env.local on this computer).
 * It does steps 3-5 (IDs, books.json, description edits) and writes public/data-version.json, the Sheet's
 * fingerprint, so the hourly check (.github/workflows/sheet-check.yml) can tell whether the live site is
 * up to date. It never writes to the Sheet: that is the ordinary run's --write-back, done by hand.
 */
import { createSign } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const KEY_FILE = join(ROOT, "private/google-service-account.json");
const SHEET_DIR = join(ROOT, "private/sheet");
const SPREADSHEET_ID = "1I3lNcZaAubWvXZXaQkD7j6_QlY73FGdYUWRVxVqZXUU";
const TAB = "Cataloged Books";
const SITE = "https://al-zahra-library.vercel.app";

const args = process.argv.slice(2);
const WRITE_BACK = args.includes("--write-back");
const DRY_RUN = args.includes("--dry-run");
const FEED = args.includes("--feed");

/** The Sheet's web link: from the environment (GitHub), or from .env.local (this computer). Never printed. */
function feedUrl() {
  if (process.env.SHEET_FEED_URL) return process.env.SHEET_FEED_URL.trim();
  const env = join(ROOT, ".env.local");
  const line = existsSync(env) ? readFileSync(env, "utf8").split(/\r?\n/).find((l) => l.startsWith("SHEET_FEED_URL=")) : undefined;
  if (!line) throw new Error("SHEET_FEED_URL is not set (GitHub secret, or a line in .env.local).");
  return line.slice("SHEET_FEED_URL=".length).trim();
}

/** Reads the tab through the Sheet's web link. */
async function readFeed() {
  let res;
  try {
    res = await fetch(feedUrl(), { redirect: "follow" });
  } catch {
    throw new Error("Could not reach the Sheet's web link.");
  }
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`The Sheet's web link did not send data (HTTP ${res.status}). Is the Apps Script deployed with access for "Anyone"?`);
  }
  if (json.error) throw new Error(`The Sheet's web link says: ${json.error}`);
  if (!json.version || !Array.isArray(json.values)) throw new Error("The Sheet's web link sent something unexpected.");
  return json;
}

// The librarian's columns, in the order the cleaner expects (found by name, so moving them is fine).
const CORE = [
  ["title"],
  ["author"],
  ["publisher (enter if author not mentioned)", "publisher"],
  ["copies"],
  ["category"],
  ["sub category", "subcategory"],
  ["cateory #", "category #", "cat #"],
  ["sub category #", "sub cat #"],
  ["book number", "book #"],
  [""], // an unnamed column between Book Number and Comments (empty today)
  ["comments"],
];
const NEW_COLUMNS = ["Website ID", "Website Link", "Cover URL", "Description", "Cover Source", "Description Source", "Author Photo URL", "Photo Credit", "Confidence", "Needs Review", "Last Updated"];

// ---------- Google sign-in (service account, no extra packages) ----------
async function accessToken(scope) {
  if (!existsSync(KEY_FILE)) throw new Error("Key file not found: private/google-service-account.json");
  const key = JSON.parse(readFileSync(KEY_FILE, "utf8"));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: key.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3000 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
  });
  const json = await res.json();
  if (!json.access_token) throw new Error(`Google sign-in failed: ${json.error} ${json.error_description ?? ""}`);
  return json.access_token;
}

async function sheetsApi(token, path, init = {}) {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const json = await res.json();
  if (json.error) throw new Error(`Google Sheets error ${json.error.code}: ${json.error.message}`);
  return json;
}

const colLetter = (i) => {
  let s = "";
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
};
const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
const writeJson1 = (rel, data) => writeFileSync(join(ROOT, rel), JSON.stringify(data, null, 1));

async function main() {
  if (FEED && WRITE_BACK) throw new Error("--feed only reads. Use the ordinary run for --write-back.");
  let token, meta, values, feedVersion;
  if (FEED) {
    // 1. Read, through the Sheet's web link
    const feed = await readFeed();
    if (feed.tab !== TAB) throw new Error(`The web link sends the tab "${feed.tab}", not "${TAB}".`);
    meta = { properties: { title: "the Sheet's web link" } };
    values = feed.values;
    feedVersion = feed.version;
  } else {
    const scope = WRITE_BACK && !DRY_RUN ? "https://www.googleapis.com/auth/spreadsheets" : "https://www.googleapis.com/auth/spreadsheets.readonly";
    token = await accessToken(scope);

    // 1. Read
    meta = await sheetsApi(token, "?fields=properties.title");
    const got = await sheetsApi(token, `/values/${encodeURIComponent(TAB)}?valueRenderOption=FORMATTED_VALUE`);
    values = got.values ?? [];
  }
  const readAt = new Date().toISOString();
  if (values.length < 2) throw new Error(`The "${TAB}" tab looks empty. Stopping.`);

  // 2. Back up
  const stamp = readAt.replace(/[:.]/g, "-");
  mkdirSync(join(SHEET_DIR, "backups"), { recursive: true });
  writeFileSync(join(SHEET_DIR, "backups", `${stamp}-cataloged-books.json`), JSON.stringify({ readAt, tab: TAB, values }));
  console.log(`Read ${values.length - 1} rows from "${meta.properties.title}" → backup saved in private/sheet/backups/`);

  // Find columns by name
  const header = values[0].map((h) => String(h ?? ""));
  const findCol = (names) => header.findIndex((h, i) => names.includes(norm(h)) && (names[0] !== "" || i > 0));
  const core = CORE.map((names, n) => {
    if (names[0] === "") {
      // the unnamed column: the blank-headed column just before "Comments", if there is one
      const c = findCol(["comments"]);
      return c > 0 && norm(header[c - 1]) === "" ? c - 1 : -1;
    }
    return findCol(names);
  });
  for (const [n, i] of core.entries()) if (i < 0 && CORE[n][0] !== "" && n !== 10) throw new Error(`Column "${CORE[n][0]}" not found in the sheet header. Stopping.`);
  const newCol = Object.fromEntries(NEW_COLUMNS.map((name) => [name, header.findIndex((h) => norm(h) === norm(name))]));

  // 3. Fixed Website IDs
  const cell = (row, i) => (i >= 0 ? String(row[i] ?? "") : "");
  const dataRows = values
    .map((row, i) => ({ row, sheetRow: i + 1, position: i }))
    .slice(1)
    .filter(({ row }) => row.some((v) => String(v ?? "").trim() !== ""));
  const idCol = newCol["Website ID"];
  const existing = new Map();
  for (const r of dataRows) {
    const raw = cell(r.row, idCol).trim();
    if (!raw) continue;
    if (!/^\d+$/.test(raw)) throw new Error(`Row ${r.sheetRow}: Website ID "${raw}" is not a number. Please fix it in the sheet.`);
    if (existing.has(raw)) throw new Error(`Website ID ${raw} is used twice (rows ${existing.get(raw)} and ${r.sheetRow}). Please fix it in the sheet.`);
    existing.set(raw, r.sheetRow);
  }
  let next = Math.max(0, ...[...existing.keys()].map(Number)) + 1;
  const firstTime = existing.size === 0;
  for (const r of dataRows) {
    const raw = cell(r.row, idCol).trim();
    r.id = raw ? Number(raw) : firstTime ? r.position : next++;
    r.newId = !raw;
  }
  if (firstTime) console.log("No Website IDs in the sheet yet: using each book's position, which matches the current website links.");
  else if (dataRows.some((r) => r.newId)) console.log(`New books given IDs: ${dataRows.filter((r) => r.newId).map((r) => `row ${r.sheetRow} → ${r.id}`).join(", ")}`);

  // 4. Hand the rows to the cleaner and rebuild data/books.json
  const catalog = {
    title: meta.properties.title,
    tab: TAB,
    readAt,
    header: CORE.map((names, n) => (core[n] >= 0 ? header[core[n]] : names[0])),
    rows: dataRows.map((r) => ({ id: r.id, sheetRow: r.sheetRow, cells: core.map((i) => cell(r.row, i)) })),
  };
  writeFileSync(join(SHEET_DIR, "catalog.json"), JSON.stringify(catalog, null, 1));
  execFileSync("python3", [join(ROOT, "scripts/clean_catalog.py"), "--sheet", join(SHEET_DIR, "catalog.json")], { stdio: "inherit" });
  const books = readJson("data/books.json");
  const bookById = new Map(books.map((b) => [b.id, b]));
  console.log(`Website data rebuilt: ${books.length} books shown.`);
  if (FEED) {
    // The Sheet's fingerprint, published with the site as /data-version.json for the hourly check.
    writeFileSync(join(ROOT, "public/data-version.json"), JSON.stringify({ version: feedVersion, readAt, books: books.length }) + "\n");
    console.log(`Sheet version ${feedVersion} → public/data-version.json`);
    if (dataRows.some((r) => r.newId)) console.log("Note: books without a Website ID were numbered for this build only (the Sheet's hourly Apps Script task saves their IDs).");
  }

  // 5. What the librarian changed in the sheet comes back to the website.
  //    A cell counts as the librarian's when it no longer holds exactly what this program last wrote
  //    there (data/sheet-written.json). The librarian's version always wins.
  const descriptions = readJson("data/descriptions.json");
  const covers = readJson("data/covers.json");
  // The library's own drawn covers (scripts/render_drawn_covers.mjs), for books with no real cover picture.
  const drawn = existsSync(join(ROOT, "data/drawn-covers.json")) ? readJson("data/drawn-covers.json") : {};
  const finds = existsSync(join(ROOT, "data/web-finds.json")) ? readJson("data/web-finds.json").books : {};
  // What this program last wrote into the Sheet (kept with the code, so the hourly update can tell a
  // librarian's edit from our own text too). It holds only the program's own values, never the librarian's.
  const WRITTEN_FILE = join(ROOT, "data/sheet-written.json");
  const OLD_WRITTEN_FILE = join(SHEET_DIR, "written.json"); // where it used to be kept (this computer only)
  if (!existsSync(WRITTEN_FILE) && existsSync(OLD_WRITTEN_FILE)) writeFileSync(WRITTEN_FILE, readFileSync(OLD_WRITTEN_FILE));
  const written = existsSync(WRITTEN_FILE) ? JSON.parse(readFileSync(WRITTEN_FILE, "utf8")) : {}; // { websiteId: { column: value, _pink: { field: original colour } } }
  const descText = (d) => (d?.paragraphs ?? []).join("\n\n");
  const parseSource = (s) => {
    const url = (s.match(/https?:\/\/\S+/) ?? [""])[0];
    const label = s.replace(url, "").replace(/^Summary based on\s+/i, "").replace(/\s*\(grammar lightly corrected\)/i, "").replace(/[\s—–-]+$/, "").trim();
    return { url, label: label || (url ? new URL(url).hostname.replace(/^www\./, "") : "") };
  };
  const ours = (key, name) => written[key]?.[name];
  // How the Description Source box reads: says whether the text is the source's own words or our summary.
  const srcText = (source, url, paraphrased, edited) =>
    `${paraphrased && url ? "Summary based on " : ""}${source ?? ""}${!paraphrased && edited ? " (grammar lightly corrected)" : ""}${url ? ` — ${url}` : ""}`;
  const isYes = (v) => /^\s*yes\b/i.test(String(v ?? ""));
  let edited = 0, hidden = 0, confirmed = 0;
  for (const r of dataRows) {
    const key = String(r.id);
    const sheetDesc = cell(r.row, newCol["Description"]).trim();
    const reviewCell = cell(r.row, newCol["Needs Review"]);
    const draft = finds[key]?.needsReview ? finds[key] : null;
    const weWroteReview = ours(key, "Needs Review") !== undefined;
    // An unconfirmed draft the librarian has now confirmed: they cleared (or changed) our "yes" in Needs Review.
    if (draft && weWroteReview && !isYes(reviewCell) && descriptions[key]?.origin !== "sheet") {
      const text = sheetDesc || (draft.description?.text ?? []).join("\n\n");
      if (text) {
        const src = parseSource(cell(r.row, newCol["Description Source"]) || `${draft.description?.source ?? ""} ${draft.description?.url ?? ""}`);
        descriptions[key] = { paragraphs: text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), source: src.label || "Al-Zahra Library", url: src.url || undefined, paraphrased: Boolean(src.url), origin: "sheet", confirmedBy: "librarian" };
        confirmed++;
      }
      continue;
    }
    if (draft && descriptions[key]?.origin !== "sheet") continue; // still waiting: nothing about it is shown
    // A description the librarian typed or edited.
    const last = ours(key, "Description");
    const librarianEdit = sheetDesc && (last === undefined ? sheetDesc !== descText(descriptions[key]).trim() : sheetDesc !== String(last).trim());
    if (librarianEdit && sheetDesc !== descText(descriptions[key]).trim()) {
      const src = parseSource(cell(r.row, newCol["Description Source"]));
      descriptions[key] = { paragraphs: sheetDesc.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), source: src.label || "Al-Zahra Library", url: src.url || undefined, paraphrased: Boolean(src.url), origin: "sheet" };
      edited++;
    }
    // "Needs Review" = yes typed by the librarian hides that book's description (the book itself stays).
    const review = isYes(reviewCell) && reviewCell !== ours(key, "Needs Review");
    if (descriptions[key] && Boolean(descriptions[key].hidden) !== review) {
      if (review) descriptions[key].hidden = true;
      else delete descriptions[key].hidden;
      hidden += review ? 1 : 0;
    }
  }
  if (edited || hidden || confirmed) {
    writeJson1("data/descriptions.json", descriptions);
    console.log(`From the sheet: ${edited} description edits used, ${confirmed} drafts confirmed by the librarian, ${hidden} descriptions newly hidden (Needs Review = yes).`);
  }

  if (FEED) {
    console.log("Done. The Sheet was only read.");
    return;
  }
  if (!WRITE_BACK) {
    console.log("Done. The sheet was only read. (Add --write-back --dry-run to see what would be filled in.)");
    return;
  }

  // 6. Write back. Columns A–L (the librarian's) are never touched. In the program's own columns a cell is
  //    written only if it is empty and was never written, or still holds exactly what we last wrote there.
  const writes = []; // {col, row, value, key, name}
  const headerWrites = [];
  const lastUsed = (row) => row.reduce((last, v, i) => (String(v ?? "").trim() !== "" ? i + 1 : last), 0);
  let nextFree = Math.max(...values.map(lastUsed));
  for (const name of NEW_COLUMNS) {
    if (newCol[name] < 0) {
      newCol[name] = nextFree++;
      headerWrites.push({ col: newCol[name], row: 1, value: name });
    }
  }
  const firstProgramCol = Math.min(...NEW_COLUMNS.map((n) => newCol[n]));
  const lastProgramCol = Math.max(...NEW_COLUMNS.map((n) => newCol[n]));
  if (firstProgramCol <= Math.max(...core)) throw new Error("A program column would overlap the librarian's columns. Stopping.");

  // Author photos (never for holy figures; same rules as the website).
  const photoData = readJson("data/authors.json");
  const nameGroups = readJson("data/author-names.json").groups;
  const nameFor = new Map(Object.entries(nameGroups).flatMap(([n, sp]) => sp.map((s) => [s, n])));
  const NEVER = new Set(photoData.neverPhoto);
  const HOLY = /\b(prophet|rasul|fatima|fatimah|zahra|zaynab bint|imam (ali|hasan|hassan|husayn|hussain|husain|al-husayn|sajjad|zayn|zain|muhammad al-baqir|baqir|ja'?far|musa al-kadhim|musa al-kazim|kadhim|ali al-ridha|ali al-rida|ridha|rida|jawad|muhammad al-jawad|ali al-hadi|hadi|hasan al-askari|askari|mahdi)\b|zaynul|zayn al-abidin|amir al-mu'?m)/i;
  const photoOf = (credit) => {
    if (!credit) return null;
    const tries = [credit, credit.split(/\s*(?:,|;|&|\band\b|translated by:?)\s*/i)[0]].map((s) => s.replace(/^(compiled by:?|translated by:?)\s*/i, "").trim());
    for (const t of tries) {
      const name = nameFor.get(t) ?? t;
      if (NEVER.has(name) || HOLY.test(name)) return null;
      const e = photoData.authors[name];
      if (e?.photo && e.source && e.license) return e;
    }
    return null;
  };

  const today = readAt.slice(0, 10);
  // Pink marks only the box that is unsure (e.g. the Description cell, or the Author cell), nothing else.
  const fieldCol = (f) => ({ Title: core[0], Author: core[1], Publisher: core[2] })[f] ?? newCol[f];
  const pinkCells = []; // {row, key, col, field}
  const unpinkCells = [];
  const wanted = (r) => {
    const key = String(r.id);
    const b = bookById.get(r.id);
    const d = descriptions[key];
    const c = covers[key];
    const draft = finds[key]?.needsReview && d?.origin !== "sheet" ? finds[key] : null;
    const shown = d && !d.hidden && !draft ? d : null;
    const p = b ? photoOf(b.author) : null;
    const img = c?.images?.[0];
    const conf = shown ? (shown.origin === "sheet" ? "confirmed by librarian" : shown.confidence ?? "high (title and author matched)") : "";
    return {
      "Website ID": r.id,
      "Website Link": b ? `${SITE}/books/${b.slug}/` : "",
      "Cover URL": img?.src ? `${SITE}${img.large ?? img.src}` : drawn[key] ? `${SITE}${drawn[key]}` : "",
      Description: shown ? descText(shown) : draft ? (draft.description?.text ?? []).join("\n\n") : "",
      "Cover Source": img && c.sourceUrl ? `${c.source} — ${c.sourceUrl}` : drawn[key] ? "Drawn by the Al-Zahra Library (no cover picture found)" : "",
      "Description Source": shown ? srcText(shown.source, shown.url, shown.paraphrased, shown.edited) : draft?.description ? srcText(draft.description.source, draft.description.url, !draft.description.quoted, draft.description.edited) : "",
      "Author Photo URL": p ? `${SITE}${p.photo}` : "",
      "Photo Credit": p ? `${p.creator}, ${p.license} — ${p.source}` : "",
      Confidence: draft ? "NOT CONFIRMED" : conf,
      "Needs Review": draft
        ? `Yes: NOT shown on the website and NOT confirmed. A librarian needs to check: ${draft.toConfirm ?? "that this information matches the book"} (To confirm, check the book, correct anything in this row, then clear this cell.)`
        : "",
      _pink: draft ? draft.unsureFields ?? ["Description"] : [],
    };
  };
  for (const r of dataRows) {
    const key = String(r.id);
    const w = wanted(r);
    const rowWrites = [];
    for (const name of NEW_COLUMNS) {
      if (name === "Last Updated") continue;
      const v = w[name];
      if (v === "" || v === undefined) continue;
      const now = cell(r.row, newCol[name]).trim();
      const last = ours(key, name);
      const mayWrite = (now === "" && last === undefined) || (last !== undefined && now === String(last).trim());
      if (!mayWrite || now === String(v).trim()) continue;
      rowWrites.push({ col: newCol[name], row: r.sheetRow, value: v, key, name });
    }
    if (rowWrites.length) {
      const now = cell(r.row, newCol["Last Updated"]).trim();
      const last = ours(key, "Last Updated");
      if ((now === "" && last === undefined) || (last !== undefined && now === String(last).trim()))
        rowWrites.push({ col: newCol["Last Updated"], row: r.sheetRow, value: today, key, name: "Last Updated" });
    }
    writes.push(...rowWrites);
    const was = written[key]?._pink ?? {}; // { field: original background colour or null }
    for (const f of w._pink) if (!(f in was) && fieldCol(f) >= 0) pinkCells.push({ row: r.sheetRow, key, col: fieldCol(f), field: f });
    for (const f of Object.keys(was)) if (!w._pink.includes(f)) unpinkCells.push({ row: r.sheetRow, key, col: fieldCol(f), field: f, restore: was[f] });
  }

  const perCol = Object.fromEntries(NEW_COLUMNS.map((n) => [n, writes.filter((w) => w.col === newCol[n]).length]));
  console.log(`\n${DRY_RUN ? "DRY RUN: nothing will be written." : "Writing to the sheet."}`);
  console.log(`  Matching rows by Website ID (column ${colLetter(newCol["Website ID"])}). No text in columns A–${colLetter(firstProgramCol - 1)} is changed.`);
  for (const h of headerWrites) console.log(`  New column ${colLetter(h.col)}: "${h.value}"`);
  for (const n of NEW_COLUMNS) console.log(`  ${n.padEnd(19)} column ${colLetter(newCol[n])}: ${perCol[n]} cells to fill`);
  console.log(`  Boxes to highlight pink (unsure, NOT shown on the website): ${pinkCells.length}${pinkCells.length ? " → " + pinkCells.map((p) => `${colLetter(p.col)}${p.row} (${p.field})`).join(", ") : ""}`);
  console.log("  (Only the colour of those boxes changes; no text in the librarian's columns is changed.)");
  if (unpinkCells.length) console.log(`  Boxes to clear pink (now confirmed): ${unpinkCells.map((p) => `${colLetter(p.col)}${p.row}`).join(", ")}`);
  const rowsTouched = new Set(writes.map((w) => w.row));
  console.log(`  Rows that get at least one new cell: ${rowsTouched.size}`);
  const sample = (row) => {
    const ws = writes.filter((w) => w.row === row);
    if (!ws.length) return;
    console.log(`  — Sheet row ${row}:`);
    for (const w of ws) console.log(`      ${colLetter(w.col)}${w.row} ${w.name}: ${String(w.value).replace(/\s+/g, " ").slice(0, 150)}`);
  };
  console.log("  Examples:");
  const exampleRows = [...new Set([...writes.filter((w) => w.name === "Author Photo URL").slice(0, 1), ...writes.filter((w) => w.name === "Cover URL").slice(0, 1)].map((w) => w.row)), ...[...new Set(pinkCells.map((p) => p.row))].slice(0, 2)];
  for (const row of exampleRows) sample(row);
  const all = [...headerWrites, ...writes];
  if (DRY_RUN || (all.length === 0 && !pinkCells.length && !unpinkCells.length)) {
    console.log(all.length || pinkCells.length ? "Run again without --dry-run to write these." : "Nothing to fill in.");
    return;
  }

  // Make sure the tab has enough columns, then write in chunks.
  const sheetInfo = await sheetsApi(token, "?fields=sheets.properties");
  const props = sheetInfo.sheets.map((s) => s.properties).find((p) => p.title === TAB);
  const needCols = lastProgramCol + 1;
  if (needCols > props.gridProperties.columnCount) {
    await sheetsApi(token, ":batchUpdate", {
      method: "POST",
      body: JSON.stringify({ requests: [{ appendDimension: { sheetId: props.sheetId, dimension: "COLUMNS", length: needCols - props.gridProperties.columnCount } }] }),
    });
  }
  // The program's own columns clip long text at the box edge (instead of wrapping it), so rows stay one
  // line tall and the sheet reads as it did before. Only the program's columns are touched.
  await sheetsApi(token, ":batchUpdate", {
    method: "POST",
    body: JSON.stringify({ requests: [{ repeatCell: { range: { sheetId: props.sheetId, startColumnIndex: firstProgramCol, endColumnIndex: lastProgramCol + 1 }, cell: { userEnteredFormat: { wrapStrategy: "CLIP" } }, fields: "userEnteredFormat.wrapStrategy" } }] }),
  });
  const q = () => `'${TAB.replace(/'/g, "''")}'`;
  for (let i = 0; i < all.length; i += 500) {
    const data = all.slice(i, i + 500).map((w) => ({ range: `${q()}!${colLetter(w.col)}${w.row}`, values: [[w.value]] }));
    await sheetsApi(token, "/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data }) });
    for (const w of all.slice(i, i + 500)) if (w.key) (written[w.key] ??= {})[w.name] = w.value;
    writeFileSync(WRITTEN_FILE, JSON.stringify(written, null, 1));
  }
  // Pink on the unsure boxes only. Before colouring, remember each box's own colour so it can be put back
  // exactly as it was once a librarian confirms the information.
  if (pinkCells.length || unpinkCells.length) {
    const before = {};
    if (pinkCells.length) {
      const ranges = pinkCells.map((p) => `ranges=${encodeURIComponent(`${q()}!${colLetter(p.col)}${p.row}`)}`).join("&");
      const g = await sheetsApi(token, `?${ranges}&fields=sheets.data.rowData.values.userEnteredFormat.backgroundColor`);
      (g.sheets?.[0]?.data ?? []).forEach((d, i) => (before[i] = d.rowData?.[0]?.values?.[0]?.userEnteredFormat?.backgroundColor ?? null));
    }
    const box = (p, rgb) => ({
      repeatCell: {
        range: { sheetId: props.sheetId, startRowIndex: p.row - 1, endRowIndex: p.row, startColumnIndex: p.col, endColumnIndex: p.col + 1 },
        cell: { userEnteredFormat: rgb ? { backgroundColor: rgb } : {} },
        fields: "userEnteredFormat.backgroundColor",
      },
    });
    const requests = [...pinkCells.map((p) => box(p, { red: 0.98, green: 0.8, blue: 0.87 })), ...unpinkCells.map((p) => box(p, p.restore))];
    await sheetsApi(token, ":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
    pinkCells.forEach((p, i) => (((written[p.key] ??= {})._pink ??= {})[p.field] = before[i] ?? null));
    for (const p of unpinkCells) delete written[p.key]._pink[p.field];
    writeFileSync(WRITTEN_FILE, JSON.stringify(written, null, 1));
  }
  console.log(`Wrote ${all.length} cells and coloured ${pinkCells.length} boxes pink. A backup of the sheet from before this run is in private/sheet/backups/${stamp}-cataloged-books.json`);
}

main().catch((e) => {
  console.error(`\nStopped: ${e.message}`);
  process.exit(1);
});

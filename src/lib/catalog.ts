// Everything the site knows about the books comes from data/books.json,
// which is produced by scripts/clean_catalog.py from the original spreadsheet.
import rawBooks from "@data/books.json";
import rawCovers from "@data/covers.json";
import rawDescriptions from "@data/descriptions.json";
import authorNames from "@data/author-names.json";
import subTopicTexts from "@data/subtopic-descriptions.json";
import { setRefFor } from "./setIndex";
import { categoryDescriptions, DISPLAY_NAMES, FEATURED_CATEGORIES, MORE_TO_EXPLORE } from "./categoryInfo";
import { withBase } from "./paths";
import { displayName, hasTitle, photoFor, type AuthorPhoto } from "./authorPhotos";
import type { CoverPhoto } from "@/components/ArchCover";

export type Book = {
  id: number;
  slug: string;
  title: string;
  author: string | null;
  publisher: string | null;
  titleMissing: boolean;
  copies: number;
  copiesAssumed: boolean;
  available: boolean;
  category: string;
  categorySlug: string;
  subCategory: string;
  subCategorySlug: string;
  catNo: string | null;
  subCatNo: string | null;
  bookNo: string | null;
  callNumber: string | null;
  booklet: boolean;
  removed: boolean;
  note: string | null;
  sourceRow: number;
};

export type CoverImage = {
  src: string; // 1000px tall: sharp on retina screens and phones
  srcSet?: string; // the 500px and 1000px versions, so each screen loads the size it needs
  width: number;
  height: number;
  thumb?: string; // tiny, for lists
  large?: string; // biggest available, loaded only in the enlarged view
  largeWidth?: number;
  largeHeight?: number;
};
export type CoverInfo = {
  source: string;
  sourceUrl: string;
  matchedTitle: string;
  matchedAuthor: string;
  images: CoverImage[];
};

/** The two sizes of a cover (scripts/hd_covers.mjs saves <name>-md.webp at 500px and <name>.webp at
 *  1000px tall), for an <img srcSet>. The browser picks one from the shown width and the screen. */
export const coverSrcSet = (src: string, width: number, height: number) =>
  `${src.replace(/\.webp$/, "-md.webp")} ${Math.round((width / height) * 500)}w, ${src} ${Math.round((width / height) * 1000)}w`;

// Cover art found by scripts/fetch_covers.mjs, keyed by book id.
// Image paths get the site's base folder added here, once, for everything.
const covers: Record<string, CoverInfo> = Object.fromEntries(
  Object.entries(rawCovers as Record<string, CoverInfo>).map(([id, c]) => [
    id,
    { ...c, images: c.images.map((img) => ({
        ...img,
        src: withBase(img.src),
        srcSet: coverSrcSet(withBase(img.src), img.width, img.height),
        thumb: withBase(img.thumb ?? img.src),
        large: withBase(img.large ?? img.src),
        largeWidth: img.largeWidth ?? img.width,
        largeHeight: img.largeHeight ?? img.height,
      })),
    },
  ]),
);
export const getCover = (id: number): CoverInfo | undefined => covers[String(id)];
/** The front cover (first image) for small thumbnails, if we have one. */
export const getThumb = (id: number): CoverImage | undefined => covers[String(id)]?.images[0];

export type SubCategory = {
  name: string;
  slug: string;
  number: string | null;
  count: number;
};

export type Category = {
  name: string;
  slug: string;
  number: string | null;
  description: string;
  count: number;
  subCategories: SubCategory[];
};

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

const shown = (name: string) => DISPLAY_NAMES[name] ?? name;

/** Books shown on the website (books marked "removed" are hidden), with display names applied. */
export const books: Book[] = (rawBooks as Book[])
  .filter((b) => !b.removed)
  .map((b) => ({ ...b, category: shown(b.category), subCategory: shown(b.subCategory) }));

const byShelfThenTitle = (a: Book, b: Book) =>
  Number(a.subCatNo ?? 9999) - Number(b.subCatNo ?? 9999) || collator.compare(a.title, b.title);

function mostCommon(values: (string | null)[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  for (const [v, n] of counts) if (best === null || n > counts.get(best)!) best = v;
  return best;
}

function buildCategories(): Category[] {
  const groups = new Map<string, Book[]>();
  for (const b of books) {
    if (!groups.has(b.categorySlug)) groups.set(b.categorySlug, []);
    groups.get(b.categorySlug)!.push(b);
  }

  const categories = [...groups.values()].map((list): Category => {
    const subs = new Map<string, Book[]>();
    for (const b of list) {
      if (!subs.has(b.subCategorySlug)) subs.set(b.subCategorySlug, []);
      subs.get(b.subCategorySlug)!.push(b);
    }
    const subCategories = [...subs.values()]
      .map((s) => ({
        name: s[0].subCategory,
        slug: s[0].subCategorySlug,
        number: mostCommon(s.map((b) => b.subCatNo)),
        count: s.length,
      }))
      .sort(
        (a, b) =>
          Number(a.name === "General") - Number(b.name === "General") ||
          Number(a.number ?? 9999) - Number(b.number ?? 9999) ||
          collator.compare(a.name, b.name),
      );
    const name = list[0].category;
    return {
      name,
      slug: list[0].categorySlug,
      number: mostCommon(list.map((b) => b.catNo)),
      description: categoryDescriptions[name] ?? "",
      count: list.length,
      subCategories,
    };
  });

  // Numbered shelves first (100, 200 …), then the rest, "Uncategorized" last.
  return categories.sort(
    (a, b) =>
      Number(a.name === "Uncategorized") - Number(b.name === "Uncategorized") ||
      Number(a.number ?? 99999) - Number(b.number ?? 99999) ||
      collator.compare(a.name, b.name),
  );
}

export const categories = buildCategories();

/** Look up categories by name, in the given order. A typo in a name stops the build. */
function pick(names: string[]): Category[] {
  return names.map((name) => {
    const c = categories.find((x) => x.name === name);
    if (!c) throw new Error(`Home page lists a category that doesn't exist: "${name}"`);
    return c;
  });
}

export const featuredCategories = pick(FEATURED_CATEGORIES);
export const moreToExplore = pick(MORE_TO_EXPLORE);

export const getCategory = (slug: string) => categories.find((c) => c.slug === slug);

export const getBook = (slug: string) => books.find((b) => b.slug === slug);

/** All books in one category, in shelf order (Browse by categories). */
export const booksInCategory = (catSlug: string) => books.filter((b) => b.categorySlug === catSlug).sort(byShelfThenTitle);

/** Books in one sub-category (used for "More in …" on book pages). */
export const booksInSubCategory = (catSlug: string, subSlug: string) =>
  books.filter((b) => b.categorySlug === catSlug && b.subCategorySlug === subSlug).sort(byShelfThenTitle);

/** Text in the publisher column that is really a person's credit, e.g. "Compiled by: …". */
const isPersonCredit = (s: string) => /^(compiled|prepared|translated|edited|compiler)\b/i.test(s);

/**
 * One short line naming who wrote or produced the book, for cards and lists.
 * Author if known → otherwise the publisher → otherwise "Unknown".
 */
export function creditLine(b: Pick<Book, "author" | "publisher">): string {
  if (b.author) return shownCredit(b.author);
  if (b.publisher) return isPersonCredit(b.publisher) ? b.publisher : `Published by ${b.publisher}`;
  return "Unknown";
}

/** Label for the publisher row on a book page. */
export const publisherLabel = (publisher: string) => (isPersonCredit(publisher) ? "Credit" : "Publisher");

export const copiesText = (copies: number) => (copies === 1 ? "1 copy" : `${copies} copies`);

/** The author photo for a book's drawn cover: only when the book has one author and that author has a
 *  usable photo (holy figures never; see lib/authorPhotos). Otherwise the plain drawn cover is used. */
export function coverPhotoFor(b: Book): CoverPhoto | undefined {
  const a = authorOf(b);
  const p = a ? photoFor(a.name) : null;
  if (!p) return undefined;
  return { src: withBase(p.photoLarge ?? p.photo), focus: coverFocus(p), originalWidth: p.originalWidth, originalHeight: p.originalHeight };
}

/** The cover may use its own zoom ("coverZoom"); otherwise the photo's own framing is used. */
function coverFocus(p: AuthorPhoto): AuthorPhoto["focus"] {
  return p.focus && p.coverZoom ? { ...p.focus, zoom: p.coverZoom } : p.focus;
}

/** The small set of fields a book needs to appear in a list. */
export const toListItem = (b: Book) => ({
  slug: b.slug,
  title: b.title,
  credit: creditLine(b),
  creditParts: creditParts(b),
  category: b.category,
  categorySlug: b.categorySlug,
  subCategory: b.subCategory,
  callNumber: b.callNumber,
  thumb: getThumb(b.id)?.thumb,
  available: b.available,
  set: setRefFor(b.id),
  coverPhoto: getThumb(b.id) ? undefined : coverPhotoFor(b),
});

/** What a book card in the big Explore grid needs: a sharper cover and a short description. */
export type GridItem = ReturnType<typeof toListItem> & {
  cover?: { src: string; srcSet?: string; width: number; height: number };
  blurb?: string;
};
export const toGridItem = (b: Book): GridItem => {
  const img = getCover(b.id)?.images[0];
  const d = getDescription(b.id);
  return {
    ...toListItem(b),
    cover: img ? { src: img.src, srcSet: img.srcSet, width: img.width, height: img.height } : undefined,
    blurb: d ? shortDescription(d, 190) : undefined,
  };
};

/** One sentence about a sub-topic (data/subtopic-descriptions.json), or a standard one. */
export function subTopicText(cat: Category, sub: SubCategory): string {
  const texts = subTopicTexts as Record<string, string>;
  return texts[`${cat.slug}/${sub.slug}`] ?? `Books in ${cat.name} that are listed under ${sub.name}.`;
}

/** The sub-topics in order, with the one before and the one after (for Previous / Next). */
export function subTopicNeighbours(cat: Category, subSlug: string) {
  const i = cat.subCategories.findIndex((s) => s.slug === subSlug);
  return {
    prev: i > 0 ? cat.subCategories[i - 1] : null,
    next: i >= 0 && i < cat.subCategories.length - 1 ? cat.subCategories[i + 1] : null,
    /** After the last sub-topic: the next category, if there is one. */
    nextCategory: i === cat.subCategories.length - 1 ? (categories[categories.indexOf(cat) + 1] ?? null) : null,
  };
}

// ---------- Shelves (Cat # = shelf, Sub Cat # = section on that shelf) ----------

export type Shelf = {
  slug: string; // "100", "200" … or "none"
  number: string | null;
  label: string; // "100" or "No shelf number"
  categories: string[]; // categories kept on this shelf
  count: number;
};

export type ShelfSection = {
  key: string; // used in the web address, e.g. /shelves/300/#s50
  heading: string;
  description?: string;
  href?: string;
  books: Book[];
};

const NO_SHELF = "none";
const shelfOf = (b: Book) => b.catNo ?? NO_SHELF;
/** Which section of its shelf a book is in: Sub Cat # on numbered shelves, category otherwise. */
const sectionKeyOf = (b: Book) => (b.catNo ? (b.subCatNo ? `s${b.subCatNo}` : "unnumbered") : b.categorySlug);

export const shelves: Shelf[] = (() => {
  const byNo = new Map<string, Book[]>();
  for (const b of books) {
    const key = shelfOf(b);
    if (!byNo.has(key)) byNo.set(key, []);
    byNo.get(key)!.push(b);
  }
  return [...byNo.entries()]
    .sort(([a], [b]) => (a === NO_SHELF ? 1 : b === NO_SHELF ? -1 : Number(a) - Number(b)))
    .map(([key, list]) => ({
      slug: key,
      number: key === NO_SHELF ? null : key,
      label: key === NO_SHELF ? "No number" : key,
      categories: [...new Set(list.map((b) => b.category))],
      count: list.length,
    }));
})();

export const getShelf = (slug: string) => shelves.find((s) => s.slug === slug);

const byTitle = (a: Book, b: Book) => collator.compare(a.title, b.title);
/** Inside a shelf: by Book # (a real number, so 9 before 10), then by title where Book # is missing. */
const byBookNoThenTitle = (a: Book, b: Book) =>
  Number(a.bookNo ?? Infinity) - Number(b.bookNo ?? Infinity) || byTitle(a, b);

/** Books on one shelf, grouped into sections by Sub Cat # (10, 20 …). */
export function shelfSections(slug: string): ShelfSection[] {
  const list = books.filter((b) => shelfOf(b) === slug).sort(byBookNoThenTitle);

  // Books with no shelf number at all: group them by category, with its description.
  if (slug === NO_SHELF) {
    return categories
      .filter((c) => list.some((b) => b.categorySlug === c.slug))
      .map((c) => ({
        key: c.slug,
        heading: c.name,
        description: c.description,
        books: list.filter((b) => b.categorySlug === c.slug),
      }));
  }

  const sections = new Map<string, Book[]>();
  for (const b of list) {
    const key = sectionKeyOf(b);
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key)!.push(b);
  }
  const num = (k: string) => (k === "unnumbered" ? Infinity : Number(k.slice(1)));
  return [...sections.entries()]
    .sort(([a], [b]) => num(a) - num(b))
    .map(([key, group]) => ({
      key,
      heading:
        key === "unnumbered"
          ? "No section number recorded"
          : `${slug} · ${key.slice(1)} — ${[...new Set(group.map((b) => b.subCategory))].join(", ")}`,
      books: group,
    }));
}

/** "All shelves": one entry per sub-shelf, strictly by Cat # and then Sub Cat # (300 · 10, 300 · 20 …,
 *  then the next Cat #). Books with no Sub Cat # come last on their shelf; books with no Cat # come
 *  at the very end, grouped by category. Numbers are compared as numbers, so 20 comes before 100. */
export function allShelfSections(): (ShelfSection & { tile: { number: string | null; name: string }; subject: string })[] {
  const out: (ShelfSection & { tile: { number: string | null; name: string }; subject: string })[] = [];
  for (const sh of shelves) {
    if (!sh.number) {
      for (const sec of shelfSections(sh.slug)) {
        out.push({
          key: `shelf-none-${sec.key}`,
          heading: `No number · ${sec.heading}`,
          href: "/shelves/none/",
          books: sec.books,
          subject: "No Cat # or Sub Cat # recorded",
          tile: { number: null, name: sec.heading },
        });
      }
      continue;
    }
    for (const sec of shelfSections(sh.slug)) {
      const sub = sec.key === "unnumbered" ? null : sec.key.slice(1);
      const names = [...new Set(sec.books.map((b) => b.subCategory))].join(", ");
      const cats = [...new Set(sec.books.map((b) => b.category))].join(", ");
      out.push({
        key: `shelf-${sh.slug}-${sec.key}`,
        heading: sub ? `${sh.slug} · ${sub} — ${names}` : `${sh.slug} · no sub number — ${names}`,
        href: `/shelves/${sh.slug}/#${sec.key}`,
        books: sec.books,
        subject: cats,
        tile: { number: sub ? `${sh.slug} · ${sub}` : `${sh.slug} · no sub number`, name: names },
      });
    }
  }
  return out;
}

// ---------- Descriptions (from scripts/fetch_descriptions.mjs, never written by hand) ----------

export type Description = {
  paragraphs: string[];
  source: string; // "Google Books", "Open Library", "Al-Islam.org" …
  url?: string; // empty when the librarian wrote the description in the Google Sheet with no source
  matchedTitle?: string;
  matchedAuthor?: string;
  /** True when the source had no usable blurb, so the text is the library's own summary of it. */
  paraphrased?: boolean;
  /** Set when the source's own wording was kept but spelling, grammar or punctuation was corrected. */
  edited?: string;
  confidence?: "high" | "medium" | "low";
  origin?: "web" | "sheet"; // "sheet": edited in the librarian's Google Sheet (scripts/sync_sheet.mjs)
  /** "Needs Review" = yes in the Google Sheet: kept, but not shown until someone clears it. */
  hidden?: boolean;
};

const descriptions = rawDescriptions as Record<string, Description>;
export const getDescription = (id: number): Description | undefined => {
  const d = descriptions[String(id)];
  return d && !d.hidden ? d : undefined;
};

// ---------- Read online (Al-Islam.org) ----------
// Al-Islam.org is a free online library. When the book's description came from its page on
// Al-Islam.org, readers can read the book there too. Only the site's own book pages count: matches
// to a journal article, a book list, a foreword or a passing mention are not offered.
//   high confidence   = that page is this book
//   medium confidence = the same work, in another edition, translation or volume (said so on the page)
export type ReadOnline = { url: string; sameEdition: boolean };
export const getReadOnline = (id: number): ReadOnline | undefined => {
  const d = descriptions[String(id)];
  if (!d || d.hidden || !d.url || d.source !== "Al-Islam.org") return undefined;
  let host = "";
  try {
    host = new URL(d.url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
  if (host !== "al-islam.org") return undefined;
  if (d.confidence === "high") return { url: d.url, sameEdition: true };
  if (d.confidence === "medium") return { url: d.url, sameEdition: false };
  return undefined;
};

/** The start of a description, cut at a sentence or word, for small spaces like the slider. */
export function shortDescription(d: Description, maxChars = 300): string {
  const text = d.paragraphs.join(" ");
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (sentence > maxChars * 0.6) return cut.slice(0, sentence + 1);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:\s-]+$/, "") + "…";
}

// ---------- Authors ----------
// Many authors are spelled several ways in the catalog. data/author-names.json lists,
// for each person, the name to show and every spelling used. Every author has a page at
// /authors/<slug>/. A cell naming several people ("A & B", "A, B and C",
// "X Translated by: Y") is split so each person gets their own link and page.

export type Author = { name: string; display: string; slug: string; count: number; books: Book[] };
/** A piece of a credit line: plain text (", ", "Compiled by: ") or a linked author name. */
export type CreditPart = { text: string; slug?: string };

const nameFor = new Map<string, string>(
  Object.entries((authorNames as { groups: Record<string, string[]> }).groups).flatMap(([name, spellings]) =>
    spellings.map((s) => [s, name] as [string, string]),
  ),
);

export const slugifyName = (s: string) => slugify(s);

const slugify = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Last word of a name, for sorting A–Z by surname ("Ali Shariati" → "shariati"). */
const surname = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .trim()
    .split(/\s+/)
    .pop()!
    .replace(/^(al|as|at|an|ar|ash)-/i, "")
    .toLowerCase();

const ROLE = /^(compiled by:?|compiler:|translated by:?)\s*/i;
const SEPARATOR = /(,\s*and\s+|\s*[,;&]\s*|\s+and\s+|\s+(?=translated by:?\s))/i;
const DEGREE = /^(m\.?\s?d\.?|ph\.?\s?d\.?|phd)$/i;
/** The name shown for an author (spelling variants become one name). */
export const authorName = (raw: string) => nameFor.get(raw) ?? raw;

/**
 * Split a credit cell into plain text and author names, keeping the original wording:
 * "Ali Shariati Translated By: Laleh Bakhtiar and Husayn Salih" →
 * [Ali Shariati] [ Translated By: ] [Laleh Bakhtiar] [ and ] [Husayn Salih].
 */
function splitCredit(raw: string): { text: string; name?: string }[] {
  const one = (cell: string) => {
    const role = ROLE.exec(cell)?.[0] ?? "";
    const rest = cell.slice(role.length);
    const name = nameFor.get(cell) ?? nameFor.get(rest) ?? rest;
    return role ? [{ text: role }, { text: rest, name }] : [{ text: cell, name }];
  };
  if (nameFor.has(raw) || !SEPARATOR.test(raw)) return one(raw);
  const bits = raw.split(SEPARATOR); // names at even positions, separators at odd ones
  const names: string[] = [];
  const seps: string[] = [];
  for (let k = 0; k < bits.length; k++) {
    if (k % 2 === 1) seps.push(bits[k]);
    else if (DEGREE.test(bits[k].trim()) && names.length) names[names.length - 1] += seps.pop() + bits[k]; // "Syed M. Rizvi, M.D."
    else names.push(bits[k]);
  }
  // A one-word piece ("Abbas & Shaheen Merali", "H & T ...") means it isn't really a list: keep it whole.
  if (names.some((n) => n.replace(ROLE, "").trim().split(/\s+/).length < 2)) return one(raw);
  const out: { text: string; name?: string }[] = [];
  names.forEach((n, k) => {
    if (k > 0) out.push({ text: seps[k - 1] });
    out.push(...one(n.trim()));
  });
  return out;
}

/** How one person's name is written on a book (e.g. "Allamah Mutahhari"), or undefined. */
export function spellingOn(b: Book, name: string): string | undefined {
  if (!b.author) return undefined;
  const p = splitCredit(b.author).find((x) => x.name === name);
  return p?.text;
}

/** The people credited on a book (spellings merged), for author pages. */
export const authorsOfBook = (b: Book) => (b.author ? splitCredit(b.author).flatMap((p) => (p.name ? [p.name] : [])) : []);

export const authors: Author[] = (() => {
  const groups = new Map<string, Book[]>();
  for (const b of books) {
    if (b.titleMissing) continue;
    for (const name of new Set(authorsOfBook(b))) {
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name)!.push(b);
    }
  }
  const list = [...groups.entries()]
    .map(([name, books]) => ({ name, display: displayName(name), slug: slugify(name), count: books.length, books: books.sort(byTitle) }))
    .sort((a, b) => collator.compare(surname(a.name), surname(b.name)) || collator.compare(a.name, b.name));
  const seen = new Map<string, string>();
  for (const a of list) {
    if (seen.has(a.slug)) throw new Error(`Two authors share the address /authors/${a.slug}/: "${seen.get(a.slug)}" and "${a.name}". Add one of them to data/author-names.json.`);
    seen.set(a.slug, a.name);
  }
  return list;
})();

/** Every author grouped A–Z by the first letter of their surname ("Ali Shariati" is under S). */
export function authorsByLetter(): Map<string, Author[]> {
  const byLetter = new Map<string, Author[]>();
  for (const a of authors) {
    const l = surname(a.name)[0]?.toUpperCase() ?? "#";
    if (!byLetter.has(l)) byLetter.set(l, []);
    byLetter.get(l)!.push(a);
  }
  return byLetter;
}

const bySlug = new Map(authors.map((a) => [a.slug, a]));
const byName = new Map(authors.map((a) => [a.name, a]));
export const getAuthor = (slug: string) => bySlug.get(slug);
export const getAuthorByName = (name: string) => byName.get(name);

/** A book's credit line in pieces, with each author linked (a publisher shown instead is not linked). */
export function creditParts(b: Pick<Book, "author" | "publisher">): CreditPart[] {
  if (!b.author) return [{ text: creditLine(b) }];
  return splitCredit(b.author).map((p) => {
    const text = p.name && hasTitle(p.name) ? displayName(p.name) : p.text;
    return p.name && byName.has(p.name) ? { text, slug: byName.get(p.name)!.slug } : { text };
  });
}

/** A credit line as shown on the site: authors with a title (e.g. Ayatullah) are written with it. */
function shownCredit(author: string): string {
  return splitCredit(author)
    .map((p) => (p.name && hasTitle(p.name) ? displayName(p.name) : p.text))
    .join("");
}

/** The author page for this book's author, when the book has exactly one author. */
export function authorOf(b: Book): Author | undefined {
  const names = authorsOfBook(b);
  return names.length === 1 ? byName.get(names[0]) : undefined;
}

/** Authors with the most books, for the home page. */
export const topAuthors = (n: number) => [...authors].sort((a, b) => b.count - a.count || collator.compare(a.name, b.name)).slice(0, n);

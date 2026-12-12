// The Book of the Month (data/book-of-the-month.json), and the past ones ("past", newest first).
// When the library holds the book (bookId), its catalog page and shelf are shown; otherwise readers are
// sent to the source (Al-Islam.org) to read it.
import data from "@data/book-of-the-month.json";
import { books, getAuthorByName, type Book } from "./catalog";

type Cover = { src: string; width: number; height: number; source?: string; sourceUrl?: string };
export type PastBookOfTheMonth = {
  month: string;
  title: string;
  author: string;
  url: string;
  source: string;
  cover: Cover;
  bookId?: number;
  /** Set here: the library's copy, when it holds the book. */
  book?: Book;
};
export type BookOfTheMonth = {
  month: string;
  title: string;
  author: string;
  authorInCatalogue?: string;
  bookId?: number;
  edition?: string;
  translators?: string;
  publisher?: string;
  published?: string;
  isbn?: string;
  description: string[];
  url: string;
  source: string;
  cover: Cover;
  past: PastBookOfTheMonth[];
  /** Set here: the author's page, if the author is in the catalogue. */
  authorSlug?: string;
  /** Set here: the library's copy, when it holds the book. */
  book?: Book;
};

const held = (id?: number) => (id === undefined ? undefined : books.find((b) => b.id === id && !b.removed));

const raw = data as Omit<BookOfTheMonth, "authorSlug" | "book">;
if (raw.bookId !== undefined && !held(raw.bookId)) throw new Error(`Book of the Month: no book with Website ID ${raw.bookId} in the catalog`);

if (raw.authorInCatalogue && !getAuthorByName(raw.authorInCatalogue)) throw new Error(`Book of the Month: no author named "${raw.authorInCatalogue}" in the catalog (use the spelling on their author page)`);

export const bookOfTheMonth: BookOfTheMonth = {
  ...raw,
  authorSlug: raw.authorInCatalogue ? getAuthorByName(raw.authorInCatalogue)?.slug : undefined,
  book: held(raw.bookId),
  past: (raw.past ?? []).map((p) => ({ ...p, book: held(p.bookId) })),
};

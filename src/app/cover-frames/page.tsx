import type { Metadata } from "next";
import ArchCover, { type PhotoFrame } from "@/components/ArchCover";
import { books, coverPhotoFor, creditLine, getCover, type Book } from "@/lib/catalog";

// A test page for choosing the author-photo frame on the library's drawn covers. Not linked from the menus.
export const metadata: Metadata = {
  title: "Test: cover photo frames",
  robots: { index: false, follow: false },
};

const FIRST_BOOK = 505; // Islam and Schools of Economics, Ayatullah Baqir al-Sadr
const MORE_AUTHORS = 6;

const VERSIONS: { frame: PhotoFrame; label: string }[] = [
  { frame: "circle", label: "1. Now (round)" },
  { frame: "rect", label: "2. Rectangle" },
  { frame: "arch", label: "3. Mihrab (arch)" },
];

/** Books drawn by the library (no real cover) that show an author photo: Baqir al-Sadr's first, then one book
 *  each from the authors with the most such books. */
function examples(): { b: Book; photo: NonNullable<ReturnType<typeof coverPhotoFor>> }[] {
  const drawn = books.filter((b) => !b.removed && !getCover(b.id) && coverPhotoFor(b));
  const byAuthor = new Map<string, Book[]>();
  for (const b of drawn) {
    const src = coverPhotoFor(b)!.src;
    if (!byAuthor.has(src)) byAuthor.set(src, []);
    byAuthor.get(src)!.push(b);
  }
  const first = drawn.find((b) => b.id === FIRST_BOOK)!;
  const firstSrc = coverPhotoFor(first)!.src;
  const others = [...byAuthor.entries()]
    .filter(([src]) => src !== firstSrc)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, MORE_AUTHORS)
    .map(([, list]) => list[0]);
  return [first, ...others].map((b) => ({ b, photo: coverPhotoFor(b)! }));
}

export default function CoverFramesPage() {
  return (
    <div className="container section">
      <h1>Cover photo frames: test</h1>
      <p className="section-lede">
        The library&rsquo;s drawn covers for seven authors, each with three different frames around the author&rsquo;s photo. Only the frame
        changes.
      </p>
      {examples().map(({ b, photo }) => (
        <section key={b.id} className="frame-test-book">
          <h2>
            <em>{b.title}</em> <span>· {creditLine(b)}</span>
          </h2>
          <ul className="frame-test">
            {VERSIONS.map((v) => (
              <li key={v.frame}>
                <p>{v.label}</p>
                <ArchCover title={b.title} author={creditLine(b)} seed={b.slug} photo={photo} frame={v.frame} />
                <div className="frame-test-thumb">
                  <ArchCover title={b.title} author={creditLine(b)} seed={b.slug} photo={photo} frame={v.frame} size="small" />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

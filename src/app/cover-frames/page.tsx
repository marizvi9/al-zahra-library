import type { Metadata } from "next";
import ArchCover, { type PhotoFrame } from "@/components/ArchCover";
import { books, coverPhotoFor, creditLine } from "@/lib/catalog";

// A test page for choosing the author-photo frame on the library's drawn covers. Not linked from the menus.
export const metadata: Metadata = {
  title: "Test: cover photo frames",
  robots: { index: false, follow: false },
};

const BOOK_ID = 505; // Islam and Schools of Economics, Ayatullah Baqir al-Sadr

const VERSIONS: { frame: PhotoFrame; label: string; note: string }[] = [
  { frame: "circle", label: "1. What we have now", note: "Round frame" },
  { frame: "rect", label: "2. Rectangular frame", note: "Upright, softly rounded corners" },
  { frame: "arch", label: "3. Mihrab (arch) frame", note: "Like the Featured Authors photos" },
];

export default function CoverFramesPage() {
  const b = books.find((x) => x.id === BOOK_ID)!;
  const photo = coverPhotoFor(b);
  if (!photo) throw new Error("The test book needs an author photo");
  return (
    <div className="container section">
      <h1>Cover photo frames: test</h1>
      <p className="section-lede">
        The same drawn cover for <em>{b.title}</em> with three different frames around the author&rsquo;s photo. Only the frame changes.
      </p>
      <ul className="frame-test">
        {VERSIONS.map((v) => (
          <li key={v.frame}>
            <h2>{v.label}</h2>
            <p>{v.note}</p>
            <ArchCover title={b.title} author={creditLine(b)} seed={b.slug} photo={photo} frame={v.frame} />
            <p className="frame-test-small">Small size, as in lists:</p>
            <div className="frame-test-thumb">
              <ArchCover title={b.title} author={creditLine(b)} seed={b.slug} photo={photo} frame={v.frame} size="small" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

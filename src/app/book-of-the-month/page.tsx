// The Book of the Month's own page (opened from the home page). It describes the book in its source's
// words (Al-Islam.org), shows where to find it when the library holds it, and links to the free online
// copy. At the bottom: the past Books of the Month, newest first.
import type { Metadata } from "next";
import Link from "next/link";
import Breadcrumbs from "@/components/Breadcrumbs";
import { bookOfTheMonth as b } from "@/lib/bookOfTheMonth";
import { withBase } from "@/lib/paths";

export const metadata: Metadata = {
  title: `Book of the Month: ${b.title}`,
  description: b.description[0],
};

export default function BookOfTheMonthPage() {
  // Only the details the source gives are listed.
  const facts = (
    [
      ["Edition", b.edition],
      ["Translated by", b.translators],
      ["Publisher", b.publisher],
      ["Published", b.published],
      ["ISBN", b.isbn],
    ] as const
  ).filter(([, v]) => v);

  return (
    <div className="container page botm-page">
      <Breadcrumbs items={[{ href: "/", label: "Home" }, { label: "Book of the Month" }]} />
      <div className="botm-page-grid">
        <a href={b.url} target="_blank" rel="noopener noreferrer" className="botm-page-cover" aria-label={`Read ${b.title} on ${b.source}`}>
          <img src={withBase(b.cover.src)} alt={`Cover of ${b.title}`} width={b.cover.width} height={b.cover.height} />
        </a>
        <div className="botm-page-body">
          <p className="botm-label">Book of the Month · {b.month}</p>
          <h1>{b.title}</h1>
          <p className="botm-page-author">
            by{" "}
            {b.authorSlug ? <Link href={`/authors/${b.authorSlug}/`}>{b.author}</Link> : b.author}
          </p>
          {facts.length > 0 && (
            <dl className="botm-facts">
              {facts.map(([label, value]) => (
                <div key={label} className="botm-fact">
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {b.description.map((p, i) => (
            <p key={i} className="botm-desc">
              {p}
            </p>
          ))}
          <div className="botm-read">
            {b.book ? (
              <>
                <p>
                  <strong>This book is in our library.</strong>{" "}
                  {b.book.catNo ? (
                    <>
                      Find it on shelf {b.book.catNo}
                      {b.book.callNumber ? <>, call number {b.book.callNumber}</> : null}.
                    </>
                  ) : (
                    "Please ask at the library desk."
                  )}
                </p>
                <Link className="button botm-button" href={`/books/${b.book.slug}/`}>
                  See it in our catalog
                </Link>
                <p className="botm-also">
                  You can also read it free on{" "}
                  <a href={b.url} target="_blank" rel="noopener noreferrer">
                    {b.source} ↗
                  </a>
                </p>
              </>
            ) : (
              <>
                <p>
                  <strong>This book is not in our library.</strong> You can read the whole book free on {b.source}.
                </p>
                <a className="button botm-button" href={b.url} target="_blank" rel="noopener noreferrer">
                  Read it on {b.source} ↗
                </a>
              </>
            )}
          </div>
          {b.authorSlug && (
            <p className="muted">
              <Link href={`/authors/${b.authorSlug}/`}>More books by {b.authorInCatalogue ?? b.author} in our library →</Link>
            </p>
          )}
          <aside className="sources-note" aria-label="Sources">
            <h2 className="sources-title">Sources</h2>
            <ul>
              <li>
                <span className="sources-label">{b.cover.source ? "Description and details:" : "Description, cover and details:"}</span>{" "}
                <a href={b.url} target="_blank" rel="noopener noreferrer">
                  {b.source}
                </a>
              </li>
              {b.cover.source && (
                <li>
                  <span className="sources-label">Cover:</span>{" "}
                  {b.cover.sourceUrl ? (
                    <a href={b.cover.sourceUrl} target="_blank" rel="noopener noreferrer">
                      {b.cover.source}
                    </a>
                  ) : (
                    b.cover.source
                  )}
                </li>
              )}
            </ul>
          </aside>
        </div>
      </div>

      {b.past.length > 0 && (
        <section className="botm-past" aria-labelledby="botm-past-title">
          <h2 id="botm-past-title">Past Books of the Month</h2>
          <ul className="botm-past-list">
            {b.past.map((p) => (
              <li key={p.month + p.title} className="botm-past-item">
                <img src={withBase(p.cover.src)} alt="" width={p.cover.width} height={p.cover.height} loading="lazy" decoding="async" />
                <div>
                  <p className="botm-past-month">{p.month}</p>
                  <h3 className="botm-past-title">{p.title}</h3>
                  <p className="botm-past-author">{p.author}</p>
                  {p.book ? (
                    <Link href={`/books/${p.book.slug}/`}>See it in our catalog →</Link>
                  ) : (
                    <a href={p.url} target="_blank" rel="noopener noreferrer">
                      Read it free on {p.source} ↗
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

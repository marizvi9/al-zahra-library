// The library's own drawn cover, used for every book that has no real cover picture.
// (The file keeps its old name, ArchCover, so every list and page uses it automatically.)
//
// Each cover is drawn as SVG from the book's own details, so nothing is downloaded:
//  - a bold title (wrapped over several lines; long titles shrink to fit),
//  - the library's flower emblem at the top,
//  - the author at the bottom, or "Unknown",
//  - a colour taken from the book itself (navy / gold / parchment family), different for almost every book,
//    with text that is always easy to read against it,
//  - a geometric Islamic star pattern behind. No people, animals, Quran verses or sacred names.
// It looks the same on the server and in the browser (it only depends on the title, author and slug).

import { FLOWER_PATHS } from "./Emblem";
import { circleLayout, type PhotoShape } from "@/lib/photoLayout";

/** An author photo to show on the cover (only real authors with a usable licence; see lib/authorPhotos). */
export type CoverPhoto = PhotoShape & { src: string };

type Props = {
  title: string;
  /** The author as written in the catalog (or "Unknown"). */
  author?: string | null;
  /** Anything stable and unique for the book (its slug); it picks the colours and pattern. */
  seed?: string;
  size?: "large" | "small";
  className?: string;
  /** The author's photo, drawn in a round frame like al-islam.org's covers. Leave out for the plain cover. */
  photo?: CoverPhoto | null;
  /** The shape of the photo's frame: round (the default), a rectangle, or an arch like the featured authors. */
  frame?: PhotoFrame;
};

export type PhotoFrame = "circle" | "rect" | "arch";

// ---------- Colour ----------

type Scheme = { bg: string; panel: string; title: string; accent: string; ink: string };

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

const hsl = (h: number, s: number, l: number) => `hsl(${Math.round(h)} ${Math.round(s)}% ${l.toFixed(1)}%)`;

function luminance(h: number, s: number, l: number) {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(f(0)) + 0.7152 * lin(f(8)) + 0.0722 * lin(f(4));
}
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** Five families, each shifted a little per book so neighbours on a shelf don't look alike. */
function scheme(seed: string): Scheme {
  const n = hash(seed);
  const family = n % 5;
  const j = (k: number, range: number) => ((n >>> (k * 3)) % 1000) / 1000 * range - range / 2; // small, repeatable shifts
  const gold = hsl(43 + j(1, 6), 62, 52);
  const parch = hsl(42 + j(2, 6), 52, 92);
  const navyInk = hsl(218, 70, 9);
  let bgH: number, bgS: number, bgL: number, panelL: number;
  switch (family) {
    case 0: // deep navy, parchment title
      bgH = 218 + j(3, 26); bgS = 62; bgL = 13 + j(4, 5);
      return build(bgH, bgS, bgL, bgL + 7, parch, gold, parch);
    case 1: // parchment, navy title
      bgH = 41 + j(3, 8); bgS = 48; bgL = 86 + j(4, 6);
      return build(bgH, bgS, bgL, bgL + 5, hsl(220, 72, 14), hsl(40, 66, 38), navyInk);
    case 2: // gold, navy title
      bgH = 42 + j(3, 8); bgS = 58; bgL = 52 + j(4, 6);
      return build(bgH, bgS, bgL, bgL + 9, hsl(220, 80, 8), hsl(220, 70, 14), navyInk);
    case 3: // royal navy-blue, gold title
      bgH = 214 + j(3, 20); bgS = 50; bgL = 25 + j(4, 6);
      return build(bgH, bgS, bgL, bgL - 8, gold, hsl(43, 70, 62), parch);
    default: // ink navy with gold edges, light-gold title
      bgH = 226 + j(3, 18); bgS = 54; bgL = 9 + j(4, 3);
      return build(bgH, bgS, bgL, bgL + 6, hsl(44, 72, 70), gold, parch);
  }
  void panelL;
}

function build(h: number, s: number, l: number, panelL: number, title: string, accent: string, ink: string): Scheme {
  const bg = hsl(h, s, l);
  const panel = hsl(h, s, Math.max(3, Math.min(97, panelL)));
  // Safety net: if a colour combination ever reads poorly, use plain navy + parchment.
  const titleLum = (() => {
    const m = /hsl\((\d+) (\d+)% ([\d.]+)%\)/.exec(title)!;
    return luminance(+m[1], +m[2], +m[3]);
  })();
  if (contrast(titleLum, luminance(h, s, Math.max(3, Math.min(97, panelL)))) < 5) {
    return { bg: "hsl(218 62% 13%)", panel: "hsl(218 62% 19%)", title: "hsl(42 52% 92%)", accent: "hsl(43 62% 52%)", ink: "hsl(42 52% 92%)" };
  }
  return { bg, panel, title, accent, ink: ink === title ? title : ink };
}

// ---------- Text ----------

const RTL = /[֐-߿ﭐ-﷿ﹰ-﻾]/;

/** Rough text width (units of font size) per character; Arabic-script letters are a little narrower. */
const charW = (ch: number) => (ch >= 0x600 ? 0.5 : 0.6);
const widthOf = (text: string, size: number) => {
  let w = 0;
  for (const c of text) w += charW(c.codePointAt(0)!) * size;
  return w;
};

function wrap(text: string, size: number, maxW: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (widthOf(next, size) <= maxW || !line) {
      line = next;
    } else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

/** Biggest size at which the title fits the panel: wraps over several lines, shrinks when long. */
function fitTitle(title: string, maxW: number, maxH: number) {
  for (let size = 44; size >= 15; size -= 1) {
    const lines = wrap(title, size, maxW);
    const longest = Math.max(...lines.map((l) => widthOf(l, size)));
    if (lines.length * size * 1.18 <= maxH && longest <= maxW + 0.5) return { size, lines };
  }
  // Extremely long: cut it so it still fits, with an ellipsis.
  const size = 15;
  const max = Math.floor(maxH / (size * 1.18));
  const lines = wrap(title, size, maxW).slice(0, max);
  lines[lines.length - 1] = lines[lines.length - 1].replace(/[\s,;:.-]*$/, "") + "…";
  return { size, lines };
}

function fitAuthor(author: string, maxW: number): { size: number; lines: string[] } {
  for (let size = 19; size >= 12; size -= 1) {
    const lines = wrap(author, size, maxW);
    if (lines.length <= 2) return { size, lines };
  }
  // Too long even at the smallest size: write "Ayatullah" as "Ayt." before cutting the name off.
  if (/\bAyatullah /.test(author)) return fitAuthor(author.replace(/\bAyatullah /g, "Ayt. "), maxW);
  const lines = wrap(author, 12, maxW).slice(0, 2);
  // don't end on a lone title ("…, Ayt…")
  lines[1] = (lines[1] ?? "").replace(/[\s,;:.-]*(?:\b(?:Shaheed\s+)?(?:Ayt\.?|Ayatullah)|\bShaheed)?[\s,;:.-]*$/, "") + "…";
  return { size: 12, lines };
}

// ---------- Pattern ----------

function Pattern({ id, kind, stroke }: { id: string; kind: number; stroke: string }) {
  const common = { fill: "none", stroke, strokeWidth: 1.2, strokeLinejoin: "round" as const };
  if (kind === 0)
    return (
      <pattern id={id} width="60" height="60" patternUnits="userSpaceOnUse">
        <g {...common}>
          <path d="M17 17H43V43H17Z" />
          <path d="M30 12L48 30L30 48L12 30Z" />
          <path d="M30 0V12M30 48V60M0 30H12M48 30H60M0 0L17 17M60 0L43 17M0 60L17 43M60 60L43 43" />
          <circle cx="30" cy="30" r="4.5" />
        </g>
      </pattern>
    );
  if (kind === 1)
    return (
      <pattern id={id} width="48" height="48" patternUnits="userSpaceOnUse">
        <g {...common}>
          <path d="M24 0L48 24L24 48L0 24Z" />
          <path d="M24 10L38 24L24 38L10 24Z" />
          <circle cx="24" cy="24" r="3" />
          <circle cx="0" cy="0" r="3" />
          <circle cx="48" cy="0" r="3" />
          <circle cx="0" cy="48" r="3" />
          <circle cx="48" cy="48" r="3" />
        </g>
      </pattern>
    );
  return (
    <pattern id={id} width="52" height="60" patternUnits="userSpaceOnUse">
      <g {...common}>
        <path d="M26 6L46 18V42L26 54L6 42V18Z" />
        <path d="M26 18L36 24V36L26 42L16 36V24Z" />
        <path d="M26 0V6M26 54V60M0 18L6 18M46 18L52 18M0 42L6 42M46 42L52 42" />
      </g>
    </pattern>
  );
}

// ---------- The cover ----------

/** The photo inside its round frame. Uses the same framing as the author badges (head centred, stored zoom);
 *  when the frame reaches past the photo's edge, a blurred copy of the photo fills the gap. */
function PhotoCircle({ photo, cx, cy, r, id, ring, frame = "circle" }: { photo: CoverPhoto; cx: number; cy: number; r: number; id: string; ring: string; frame?: PhotoFrame }) {
  const { fg, padded: paddedSquare } = circleLayout(photo);
  // A rectangle or arch is a little taller than the circle (and narrower), so it looks the same size:
  // the photo is laid out in a square as tall as the frame and fills it.
  if (frame !== "circle") r = 58;
  id = `${id}-${frame}`; // each frame shape gets its own clip, even when the same book is drawn twice
  const side = r * 2;
  const pct = (v: unknown) => parseFloat(String(v)) / 100;
  const x0 = cx - r, y0 = cy - r;
  const img = { x: x0 + pct(fg.left) * side, y: y0 + pct(fg.top) * side, w: pct(fg.width) * side, h: pct(fg.height) * side };
  // Rectangle and arch: the photo always fills the frame, drawn plainly with no blurred, faded sides. If it is too
  // small at its usual zoom, it is enlarged just enough, around the face, and then slid to cover the frame.
  let padded = paddedSquare;
  if (frame !== "circle") {
    const fx0 = cx - FRAME_HALF_WIDTH, fx1 = cx + FRAME_HALF_WIDTH, fy0 = cy - r, fy1 = cy + r;
    const k = Math.max(1, (fx1 - fx0) / img.w, (fy1 - fy0) / img.h);
    if (k > 1) {
      const f = photo.focus ?? { x: 50, y: 35 };
      const px = img.x + (f.x / 100) * img.w, py = img.y + (f.y / 100) * img.h; // the face, which stays put
      img.x = px - (px - img.x) * k;
      img.y = py - (py - img.y) * k;
      img.w *= k;
      img.h *= k;
    }
    img.x = Math.min(fx0, Math.max(fx1 - img.w, img.x));
    img.y = Math.min(fy0, Math.max(fy1 - img.h, img.y));
    padded = false;
  }
  return (
    <g>
      <defs>
        <clipPath id={`${id}-c`}>
          <FrameShape frame={frame} cx={cx} cy={cy} r={r} inset={0} />
        </clipPath>
        {padded && (
          <>
            <filter id={`${id}-b`} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation={r / 6} />
            </filter>
            <linearGradient id={`${id}-gx`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset="0.16" stopColor="#fff" />
              <stop offset="0.84" stopColor="#fff" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`${id}-gy`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset="0.16" stopColor="#fff" />
              <stop offset="0.84" stopColor="#fff" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <mask id={`${id}-mx`} maskContentUnits="userSpaceOnUse">
              <rect x={img.x} y={img.y} width={img.w} height={img.h} fill={img.w < side - 0.5 ? `url(#${id}-gx)` : "#fff"} />
            </mask>
            <mask id={`${id}-my`} maskContentUnits="userSpaceOnUse">
              <rect x={img.x} y={img.y} width={img.w} height={img.h} fill={img.h < side - 0.5 ? `url(#${id}-gy)` : "#fff"} />
            </mask>
          </>
        )}
      </defs>
      <FrameShape frame={frame} cx={cx} cy={cy} r={r} inset={-7} fill="none" stroke={ring} strokeWidth="1" opacity="0.8" />
      <g clipPath={`url(#${id}-c)`}>
        <rect x={x0} y={y0} width={side} height={side} fill="#1a1d24" />
        {padded && <image href={photo.src} x={x0 - r * 0.25} y={y0 - r * 0.25} width={side * 1.5} height={side * 1.5} preserveAspectRatio="xMidYMid slice" filter={`url(#${id}-b)`} />}
        <g mask={padded ? `url(#${id}-my)` : undefined}>
          <image href={photo.src} x={img.x} y={img.y} width={img.w} height={img.h} preserveAspectRatio="none" mask={padded ? `url(#${id}-mx)` : undefined} />
        </g>
      </g>
      <FrameShape frame={frame} cx={cx} cy={cy} r={r} inset={0} fill="none" stroke={ring} strokeWidth="3" />
    </g>
  );
}

const FRAME_HALF_WIDTH = 47;

/** The outline of the photo frame, `inset` units inside it (negative: outside, for the thin outer ring).
 *  rect and arch are 94 wide and as tall as the square (2r); the arch's top is half an ellipse. */
function FrameShape({ frame, cx, cy, r, inset, ...rest }: { frame: PhotoFrame; cx: number; cy: number; r: number; inset: number } & React.SVGProps<SVGPathElement>) {
  if (frame === "circle") return <circle cx={cx} cy={cy} r={r - inset} {...(rest as React.SVGProps<SVGCircleElement>)} />;
  const hw = FRAME_HALF_WIDTH - inset, top = cy - r + inset, bottom = cy + r - inset, x0 = cx - hw, x1 = cx + hw;
  if (frame === "rect") return <rect x={x0} y={top} width={hw * 2} height={bottom - top} rx={Math.max(2, 4 - inset / 2)} {...(rest as React.SVGProps<SVGRectElement>)} />;
  const ry = hw * 0.85; // the arch's rise, like the featured authors' frame
  const c = Math.max(2, 4 - inset / 2);
  return <path d={`M${x0} ${top + ry}A${hw} ${ry} 0 0 1 ${x1} ${top + ry}V${bottom - c}Q${x1} ${bottom} ${x1 - c} ${bottom}H${x0 + c}Q${x0} ${bottom} ${x0} ${bottom - c}Z`} {...rest} />;
}

export default function ArchCover({ title, author, seed, size = "large", className = "", photo, frame }: Props) {
  if (photo) return <PhotoCover title={title} author={author} seed={seed} size={size} className={className} photo={photo} frame={frame} />;
  const key = seed || title;
  const c = scheme(key);
  const kind = (hash(key + "p") >>> 3) % 3;
  const pid = `gc-${hash(key).toString(36)}`;
  const rtl = RTL.test(title);

  const t = fitTitle(title.trim() || "Untitled", 224, 196);
  const who = author && !/^published by/i.test(author) && author.trim() ? author.trim() : "Unknown";
  const a = fitAuthor(who, 224);

  const titleH = t.lines.length * t.size * 1.18;
  const titleTop = 118 + (196 - titleH) / 2; // centred in the panel (panel spans y 118–314)
  const authorTop = 366 - ((a.lines.length - 1) * a.size * 1.2) / 2;

  return (
    <svg
      className={`generated-cover generated-cover-${size} ${className}`}
      viewBox="0 0 300 440"
      role="img"
      aria-label={`Cover drawn by the library: ${title}, ${who}`}
      focusable="false"
    >
      <defs>
        <Pattern id={pid} kind={kind} stroke={c.accent} />
      </defs>
      <rect width="300" height="440" rx="6" fill={c.bg} />
      <rect width="300" height="440" rx="6" fill={`url(#${pid})`} opacity="0.3" />
      {/* double frame */}
      <rect x="10" y="10" width="280" height="420" rx="3" fill="none" stroke={c.accent} strokeWidth="3" />
      <rect x="18" y="18" width="264" height="404" rx="2" fill="none" stroke={c.accent} strokeWidth="1" opacity="0.8" />

      {/* emblem: the library's flower */}
      <svg x="110" y="30" width="80" height="62" viewBox="-8 0 582 432" aria-hidden="true">
        <g fill="none" stroke={c.accent} strokeWidth="22" strokeLinejoin="miter" strokeLinecap="butt">
          {Object.entries(FLOWER_PATHS).map(([name, d]) => (
            <path key={name} d={d} />
          ))}
        </g>
      </svg>
      <text x="150" y="108" textAnchor="middle" fontSize="9.5" letterSpacing="2.6" fill={c.accent} style={{ fontFamily: "var(--font-ui), sans-serif", fontWeight: 700 }}>
        AL-ZAHRA ISLAMIC LIBRARY
      </text>

      {/* title panel */}
      <rect x="30" y="118" width="240" height="196" rx="8" fill={c.panel} opacity="0.86" />
      <text
        x="150"
        y={titleTop}
        textAnchor="middle"
        direction={rtl ? "rtl" : "ltr"}
        fill={c.title}
        fontSize={t.size}
        style={{ fontFamily: "var(--font-head), Georgia, serif", fontWeight: 800 }}
      >
        {t.lines.map((l, i) => (
          <tspan key={i} x="150" dy={i === 0 ? t.size * 0.95 : t.size * 1.18}>
            {l}
          </tspan>
        ))}
      </text>

      {/* divider */}
      <path d="M70 336H138M162 336H230" stroke={c.accent} strokeWidth="1.5" />
      <path d="M150 329L157 336L150 343L143 336Z" fill={c.accent} />

      {/* author */}
      <text
        x="150"
        y={authorTop}
        textAnchor="middle"
        fill={c.ink}
        fontSize={a.size}
        direction={RTL.test(who) ? "rtl" : "ltr"}
        style={{ fontFamily: "var(--font-head), Georgia, serif", fontWeight: 600 }}
      >
        {a.lines.map((l, i) => (
          <tspan key={i} x="150" dy={i === 0 ? a.size * 0.35 : a.size * 1.2}>
            {l}
          </tspan>
        ))}
      </text>
    </svg>
  );
}

// ---------- The cover with an author photo ----------
// Same look as the plain cover, rearranged: emblem and title at the top, the author's photo in a round
// frame in the middle, and the author's name underneath.
function PhotoCover({ title, author, seed, size, className, photo, frame }: Props & { photo: CoverPhoto }) {
  const key = seed || title;
  const c = scheme(key);
  const kind = (hash(key + "p") >>> 3) % 3;
  const pid = `gc-${hash(key).toString(36)}`;
  const rtl = RTL.test(title);
  const t = fitTitle(title.trim() || "Untitled", 224, 112);
  const who = author && !/^published by/i.test(author) && author.trim() ? author.trim() : "Unknown";
  const a = fitAuthor(who, 224);
  const titleH = t.lines.length * t.size * 1.18;
  const titleTop = 92 + (124 - titleH) / 2; // centred in the panel (y 92–216)
  const authorTop = 398 - ((a.lines.length - 1) * a.size * 1.2) / 2;
  return (
    <svg
      className={`generated-cover generated-cover-${size} ${className}`}
      viewBox="0 0 300 440"
      role="img"
      aria-label={`Cover drawn by the library: ${title}, ${who}`}
      focusable="false"
    >
      <defs>
        <Pattern id={pid} kind={kind} stroke={c.accent} />
      </defs>
      <rect width="300" height="440" rx="6" fill={c.bg} />
      <rect width="300" height="440" rx="6" fill={`url(#${pid})`} opacity="0.3" />
      <rect x="10" y="10" width="280" height="420" rx="3" fill="none" stroke={c.accent} strokeWidth="3" />
      <rect x="18" y="18" width="264" height="404" rx="2" fill="none" stroke={c.accent} strokeWidth="1" opacity="0.8" />

      <svg x="122" y="26" width="56" height="44" viewBox="-8 0 582 432" aria-hidden="true">
        <g fill="none" stroke={c.accent} strokeWidth="24" strokeLinejoin="miter" strokeLinecap="butt">
          {Object.entries(FLOWER_PATHS).map(([name, d]) => (
            <path key={name} d={d} />
          ))}
        </g>
      </svg>
      <text x="150" y="83" textAnchor="middle" fontSize="8.5" letterSpacing="2.4" fill={c.accent} style={{ fontFamily: "var(--font-ui), sans-serif", fontWeight: 700 }}>
        AL-ZAHRA ISLAMIC LIBRARY
      </text>

      <rect x="30" y="92" width="240" height="124" rx="8" fill={c.panel} opacity="0.86" />
      <text x="150" y={titleTop} textAnchor="middle" direction={rtl ? "rtl" : "ltr"} fill={c.title} fontSize={t.size} style={{ fontFamily: "var(--font-head), Georgia, serif", fontWeight: 800 }}>
        {t.lines.map((l, i) => (
          <tspan key={i} x="150" dy={i === 0 ? t.size * 0.95 : t.size * 1.18}>
            {l}
          </tspan>
        ))}
      </text>

      <PhotoCircle photo={photo} cx={150} cy={292} r={56} id={`${pid}-ph`} ring={c.accent} frame={frame} />

      <path d="M70 368H138M162 368H230" stroke={c.accent} strokeWidth="1.5" />
      <path d="M150 361L157 368L150 375L143 368Z" fill={c.accent} />
      <text x="150" y={authorTop} textAnchor="middle" fill={c.ink} fontSize={a.size} direction={RTL.test(who) ? "rtl" : "ltr"} style={{ fontFamily: "var(--font-head), Georgia, serif", fontWeight: 600 }}>
        {a.lines.map((l, i) => (
          <tspan key={i} x="150" dy={i === 0 ? a.size * 0.35 : a.size * 1.2}>
            {l}
          </tspan>
        ))}
      </text>
    </svg>
  );
}

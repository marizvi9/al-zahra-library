// Makes the book covers we did NOT make ourselves (from Google Books, Open Library, al-islam.org)
// sharp on every screen. Our own drawn covers (public/covers/drawn) are never touched.
//
// It always starts from the untouched originals in covers-backup/ (never from its own output), so it
// can be run again safely. It also uses bigger originals of the SAME cover saved in .cache/hd-originals/
// (<id>-<n>.img, or botm.img for the Book of the Month, each with a .json saying where it came from:
// Open Library's full-size upload or al-islam.org's full-size cover, kept only when its fingerprint matched
// the cover in use). For each cover it takes the biggest copy that exists, then:
//   - 1000px tall or more: shrinks that real original (no AI; the detail is already there);
//   - 450-999px: enlarges it 4x with Real-ESRGAN (realesr-animevideov3, the model that kept the
//     lettering most faithful in tests), then resizes;
//   - under 450px: a high-quality Lanczos resize with a light sharpen. At this size AI upscalers turn
//     small print into invented letters, so they are not used.
// Each cover is saved as WebP in three heights, keeping its shape:
//   <name>.webp 1000px (retina and phones), <name>-md.webp 500px (ordinary screens),
//   <name>-thumb.webp 160px (small pictures in lists and search suggestions).
// The separate big "-lg" originals used by the zoom view are left exactly as they are.
// The cover list (data/covers.json) and all book data are not changed.
//
// Usage: REALESRGAN=/path/to/realesrgan-ncnn-vulkan node scripts/hd_covers.mjs
// (Real-ESRGAN: free, open source, https://github.com/xinntao/Real-ESRGAN)
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const BACKUP = path.join(ROOT, "covers-backup");
const ORIGINALS = path.join(ROOT, ".cache/hd-originals");
const PUB = path.join(ROOT, "public");
const BIN = process.env.REALESRGAN;
if (!BIN || !fs.existsSync(BIN)) throw new Error("Set REALESRGAN to the realesrgan-ncnn-vulkan program.");
if (!fs.existsSync(path.join(BACKUP, "covers.json"))) throw new Error("covers-backup/ is missing: make the backup first.");

const MAIN = 1000, MD = 500, THUMB = 160, AI_MIN = 450;
const covers = JSON.parse(fs.readFileSync(path.join(ROOT, "data/covers.json"), "utf8"));
const botm = JSON.parse(fs.readFileSync(path.join(ROOT, "data/book-of-the-month.json"), "utf8"));

// Every external cover: where its originals are in the backup, and where the results go.
const jobs = [];
for (const [id, info] of Object.entries(covers)) {
  info.images.forEach((img, i) => {
    const copies = [...new Set([img.src, img.large].filter(Boolean))].map((p) => path.join(BACKUP, p));
    copies.push(path.join(ORIGINALS, `${id}-${i + 1}.img`));
    jobs.push({ key: `${id}-${i + 1}`, label: `book ${id}${i ? ` (image ${i + 1})` : ""}`, copies, out: img.src });
  });
}
const b = botm.book ?? botm;
const botmSrc = b.cover?.src ?? JSON.stringify(botm).match(/"src":\s*"([^"]+)"/)?.[1];
if (botmSrc) jobs.push({ key: "botm", label: "Book of the Month", copies: [path.join(BACKUP, botmSrc), path.join(ORIGINALS, "botm.img")], out: botmSrc, botm: true });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hd-covers-"));
const report = [];
const variant = (p, suffix) => p.replace(/\.webp$/, `${suffix}.webp`);
const save = (img, h, file) =>
  img.clone().resize({ height: h, kernel: "lanczos3" }).webp({ quality: 84, effort: 5 }).toFile(path.join(PUB, file));

for (const [n, job] of jobs.entries()) {
  // the biggest existing copy
  let best = null;
  for (const f of job.copies) {
    if (!fs.existsSync(f)) continue;
    const m = await sharp(f).metadata();
    if (!best || m.height > best.h) best = { f, w: m.width, h: m.height };
  }
  if (!best) { report.push({ ...job, method: "missing" }); continue; }

  let source, method;
  if (best.h >= MAIN) {
    source = sharp(best.f); method = best.f.startsWith(ORIGINALS) ? "new full-size original" : "original (shrunk)";
  } else if (best.h >= AI_MIN) {
    const inPng = path.join(tmp, `${job.key}.png`), outPng = path.join(tmp, `${job.key}-x4.png`);
    await sharp(best.f).removeAlpha().png().toFile(inPng);
    execFileSync(BIN, ["-i", inPng, "-o", outPng, "-n", "realesr-animevideov3", "-s", "4", "-f", "png"], {
      cwd: path.dirname(BIN), stdio: "ignore",
    });
    source = sharp(outPng); method = "Real-ESRGAN";
  } else {
    source = sharp(await sharp(best.f).resize({ height: MAIN, kernel: "lanczos3" }).sharpen({ sigma: 1 }).toBuffer());
    method = "Lanczos resize";
  }
  await save(source, MAIN, job.out);
  if (!job.botm) {
    await save(source, MD, variant(job.out, "-md"));
    await save(source, THUMB, variant(job.out, "-thumb"));
  }
  report.push({ ...job, from: best.h, method });
  if ((n + 1) % 20 === 0) console.log(`${n + 1} of ${jobs.length} done`);
}
fs.rmSync(tmp, { recursive: true, force: true });

const count = (m) => report.filter((r) => r.method === m).length;
console.log(`\n${report.length} covers: ${count("Real-ESRGAN")} Real-ESRGAN, ${count("Lanczos resize")} Lanczos resize, ${count("original (shrunk)")} from a big original, ${count("new full-size original")} from a new full-size original, ${count("missing")} missing.`);
fs.writeFileSync(
  path.join(BACKUP, "hd-report.csv"),
  "cover,biggest_existing_height,method\n" + report.map((r) => `${r.label},${r.from ?? ""},${r.method}`).join("\n") + "\n",
);

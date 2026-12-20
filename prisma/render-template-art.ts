/**
 * Renders the Studio template thumbnails: public/templates/<key>.webp (720×900).
 * Each one is a roster creator's on-set photo plus the graphic that defines the format
 * (an open box for an unboxing, step pins for a how-to, a split screen for old vs new…),
 * so a brand can tell what a template does without reading it.
 *
 * The files are committed; re-run only to change the art or after adding a template.
 * Needs the imported roster (import-loar-roster.ts) and the Lato font.
 * Run: npx tsx prisma/render-template-art.ts [key…]
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { VIDEO_TEMPLATES } from "../src/lib/video/templates";

const W = 720;
const H = 900;
const ACCENT = "#e8522a";
const INK = "#16150f";
const OUT = path.join(process.cwd(), "public", "templates");

const db = new PrismaClient();
const cache = new Map<number, string>();

/** A core creator's realistic photo (864×1080) as a data URI, by roster rank. */
async function photo(rank: number): Promise<string> {
  const hit = cache.get(rank);
  if (hit) return hit;
  const m = await db.ugcModel.findFirst({ where: { coreRank: rank }, include: { styles: { where: { style: "realistic", status: "ready" } } } });
  const url = m?.styles[0]?.previewUrl;
  if (!url) throw new Error(`No realistic photo for roster rank ${rank}. Run prisma/import-loar-roster.ts first.`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Photo for rank ${rank}: HTTP ${res.status}`);
  const uri = `data:image/jpeg;base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  cache.set(rank, uri);
  return uri;
}

type Box = [x: number, y: number, w: number, h: number];

/** The photo cropped to `src` (photo pixels) and fitted into `dst` (canvas pixels). */
async function img(rank: number, dst: Box = [0, 0, W, H], src: Box = [0, 0, 864, 1080], extra = ""): Promise<string> {
  return `<svg x="${dst[0]}" y="${dst[1]}" width="${dst[2]}" height="${dst[3]}" viewBox="${src.join(" ")}" preserveAspectRatio="xMidYMid slice"><image href="${await photo(rank)}" width="864" height="1080" ${extra}/></svg>`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function text(s: string, x: number, y: number, size: number, o: { fill?: string; weight?: number; anchor?: string; extra?: string } = {}): string {
  return `<text x="${x}" y="${y}" font-family="Lato" font-size="${size}" font-weight="${o.weight ?? 900}" fill="${o.fill ?? "#fff"}" text-anchor="${o.anchor ?? "start"}" ${o.extra ?? ""}>${esc(s)}</text>`;
}

const rect = (x: number, y: number, w: number, h: number, r: number, fill: string, extra = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;

const SHADOW = `filter="url(#shadow)"`;

/** A label pill centred on (cx, cy). */
function pill(s: string, cx: number, cy: number, w: number, fill: string, color = "#fff", size = 46): string {
  const h = size * 1.6;
  return `<g ${SHADOW}>${rect(cx - w / 2, cy - h / 2, w, h, h / 2, fill)}</g>${text(s, cx, cy + size * 0.35, size, { fill: color, anchor: "middle" })}`;
}

const check = (cx: number, cy: number, s: number, color: string) =>
  `<path d="M${cx - s} ${cy} l${s * 0.7} ${s * 0.7} l${s * 1.3} ${-s * 1.4}" fill="none" stroke="${color}" stroke-width="${s * 0.5}" stroke-linecap="round" stroke-linejoin="round"/>`;

/** Darkens the lower part of the photo so overlays read. */
const fade = (from = 450) => `<rect x="0" y="${from}" width="${W}" height="${H - from}" fill="url(#fade)"/>`;

/** One scene per template key. Coordinates are canvas pixels. */
const SCENES: Record<string, () => Promise<string>> = {
  // Your words go in a prompt box.
  freestyle: async () => `${await img(32)}${fade()}
    <g ${SHADOW}>${rect(36, 590, 648, 270, 36, "#fff")}</g>
    ${text("Upbeat ad for busy", 76, 672, 52, { fill: INK, weight: 800 })}
    ${text("parents, 20 seconds", 76, 738, 52, { fill: INK, weight: 800 })}
    ${rect(540, 694, 6, 56, 3, ACCENT)}
    ${rect(76, 782, 190, 48, 24, "#efede6")}${text("Prompt", 171, 816, 32, { fill: "#6b6a62", weight: 700, anchor: "middle" })}
    <circle cx="622" cy="800" r="38" fill="${ACCENT}"/>
    <path d="M622 818 v-36 m-16 16 l16 -16 l16 16" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`,

  // Straight to camera, with captions.
  "talking-head": async () => `${await img(26)}${fade(520)}
    <path d="M40 130 V40 H130 M590 40 H680 V130 M40 770 V860 H130 M590 860 H680 V770" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
    ${rect(516, 66, 138, 58, 14, "#d92d20")}<circle cx="545" cy="95" r="11" fill="#fff"/>${text("REC", 568, 109, 38)}
    ${text("Not drinking", 360, 702, 74, { anchor: "middle", extra: `stroke="#000" stroke-width="14" stroke-linejoin="round" paint-order="stroke"` })}
    <g ${SHADOW}>${rect(76, 730, 568, 100, 20, ACCENT)}</g>${text("enough water?", 360, 804, 74, { anchor: "middle" })}`,

  // The product comes up out of an open shipping box.
  unboxing: async () => `${await img(14)}
    <path d="M330 372 V300 M190 410 L148 350 M470 410 L512 350 M110 510 L44 482 M560 500 L626 472" stroke="#ffd23f" stroke-width="14" stroke-linecap="round"/>
    <g ${SHADOW}>
      <path d="M70 716 L-30 640 L-60 720 L50 800 Z" fill="#b98550"/>
      <path d="M650 716 L750 640 L780 720 L670 800 Z" fill="#b98550"/>
      <path d="M60 716 H660 L640 910 H80 Z" fill="#d6a46b"/>
      <path d="M60 716 H660 L690 790 H30 Z" fill="#e6bb85"/>
    </g>
    <path d="M30 790 H690" stroke="#a87542" stroke-width="4"/>
    <path d="M322 716 H398 L402 790 H318 Z" fill="#f4dfbf"/>
    ${text("UNBOXING", 360, 872, 66, { fill: "#5d3b18", anchor: "middle", extra: `letter-spacing="4"` })}`,

  // A numbered list.
  "three-reasons": async () => `${await img(53)}
    ${["Leak-proof", "Keeps it cold", "Fits any bag"]
      .map((s, i) => {
        const y = 500 + i * 124;
        return `<g ${SHADOW}>${rect(28, y, 412, 104, 52, "#fff")}</g><circle cx="80" cy="${y + 52}" r="42" fill="${ACCENT}"/>${text(String(i + 1), 80, y + 72, 58, { anchor: "middle" })}${text(s, 140, y + 68, 46, { fill: INK })}`;
      })
      .join("")}`,

  // The caption sets up the scene.
  pov: async () => `${await img(33)}
    <g ${SHADOW}>${rect(70, 600, 400, 98, 18, "#fff")}${rect(70, 686, 500, 98, 18, "#fff")}</g>
    ${rect(70, 660, 400, 60, 0, "#fff")}
    ${text("POV: you", 100, 672, 68, { fill: INK })}
    ${text("finally found it", 100, 758, 64, { fill: INK })}
    <path d="M570 690 C560 850 620 905 690 880 C735 860 735 700 690 672 C640 650 585 660 566 720" fill="none" stroke="${ACCENT}" stroke-width="11" stroke-linecap="round"/>`,

  // Left: the problem. Right: the product fixing it.
  "problem-solution": async () => `<rect width="${W}" height="${H}" fill="#2a0f12"/><rect width="320" height="${H}" fill="url(#bad)"/>
    <g transform="translate(0 -80)"><g fill="none" stroke="#ff9d94" stroke-width="22" stroke-linecap="round">
      <path d="M62 330 Q155 240 248 330" opacity=".35"/><path d="M92 378 Q155 320 218 378" opacity=".35"/><path d="M122 424 Q155 396 188 424"/>
    </g><circle cx="155" cy="466" r="17" fill="#ff9d94"/>
    <path d="M62 250 L248 486" stroke="#2a0f12" stroke-width="34"/><path d="M62 250 L248 486" stroke="#ff5a4d" stroke-width="16" stroke-linecap="round"/>
    ${text("Buffering…", 145, 580, 42, { anchor: "middle" })}
    ${rect(45, 612, 220, 16, 8, "#ffffff33")}${rect(45, 612, 46, 16, 8, "#ff5a4d")}</g>
    <svg x="310" y="0" width="410" height="${H}" viewBox="225 0 492 1080" preserveAspectRatio="xMidYMid slice"><image href="${await photo(92)}" width="864" height="1080"/></svg>
    <rect x="306" y="0" width="10" height="${H}" fill="#fff"/>
    <g ${SHADOW}><circle cx="311" cy="450" r="50" fill="#fff"/></g>
    <path d="M288 450 H332 M314 430 L334 450 L314 470" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
    ${pill("Problem", 155, 640, 240, "#d92d20", "#fff", 44)}${pill("Fix", 515, 640, 150, "#1f9d5c", "#fff", 44)}`,

  // Numbered steps on the real thing.
  "how-to": async () => `${await img(25)}
    <path d="M520 190 C680 250 690 330 640 396 M640 480 C660 600 610 640 560 660" fill="none" stroke="#fff" stroke-width="9" stroke-dasharray="4 22" stroke-linecap="round"/>
    ${[
      ["Grind", 530, 120, 272],
      ["Brew", 570, 440, 260],
      ["Pour", 470, 800, 260],
    ]
      .map(([s, cx, cy, w], i) => {
        const x = (cx as number) - (w as number) / 2;
        return `<g ${SHADOW}>${rect(x, (cy as number) - 48, w as number, 96, 48, "#fff")}</g><circle cx="${x + 48}" cy="${cy}" r="39" fill="${ACCENT}"/>${text(String(i + 1), x + 48, (cy as number) + 19, 54, { anchor: "middle" })}${text(s as string, x + 104, (cy as number) + 18, 52, { fill: INK })}`;
      })
      .join("")}`,

  // A routine, with the product as one step.
  grwm: async () => `${await img(80)}
    <g ${SHADOW}>${rect(30, 610, 660, 258, 36, "#fff")}</g>
    ${text("Get ready with me", 70, 686, 50, { fill: INK })}
    <path d="M140 752 H580" stroke="#e4e2da" stroke-width="10"/><path d="M140 752 H360" stroke="${ACCENT}" stroke-width="10"/>
    <circle cx="140" cy="752" r="32" fill="${ACCENT}"/>${check(140, 753, 15, "#fff")}
    <circle cx="360" cy="752" r="40" fill="#fff" stroke="${ACCENT}" stroke-width="12"/><circle cx="360" cy="752" r="18" fill="${ACCENT}"/>
    <circle cx="580" cy="752" r="32" fill="#e4e2da"/>
    ${text("Cleanse", 140, 838, 42, { fill: "#6b6a62", weight: 700, anchor: "middle" })}${text("Serum", 360, 842, 46, { fill: ACCENT, anchor: "middle" })}${text("SPF", 580, 838, 42, { fill: "#6b6a62", weight: 700, anchor: "middle" })}`,

  // Myth struck out, fact confirmed.
  "myth-fact": async () => `${await img(84)}${fade(420)}
    <g transform="rotate(-6 250 610)" ${SHADOW}>${rect(36, 540, 480, 136, 20, "#d92d20")}${text("MYTH", 70, 644, 104)}
      <path d="M420 580 L476 636 M476 580 L420 636" stroke="#fff" stroke-width="18" stroke-linecap="round"/></g>
    <g transform="rotate(3 450 780)" ${SHADOW}>${rect(228, 706, 450, 146, 20, "#1f9d5c")}${text("FACT", 262, 818, 112)}${check(610, 784, 32, "#fff")}</g>`,

  // A question sticker the creator answers.
  "reply-comment": async () => `${await img(72)}
    <g ${SHADOW}><path d="M140 640 L176 590 L214 640 Z" fill="#fff"/>${rect(36, 630, 648, 232, 36, "#fff")}</g>
    <circle cx="108" cy="704" r="40" fill="#cfe8ee"/><circle cx="108" cy="693" r="14" fill="#2b7f95"/><path d="M82 730 a26 22 0 0 1 52 0 Z" fill="#2b7f95"/>
    ${text("Replying to a comment", 168, 718, 40, { fill: "#6b6a62", weight: 700 })}
    ${text("OK for sensitive skin?", 72, 818, 58, { fill: INK })}`,

  // Extreme close-up and sound.
  asmr: async () => `${await img(17, [0, 0, W, H], [0, 375, 400, 500])}<rect width="${W}" height="${H}" fill="url(#vignette)"/>
    ${text("tap… tap…", 360, 112, 80, { anchor: "middle", weight: 700, extra: `font-style="italic"` })}
    ${Array.from({ length: 23 }, (_, i) => {
      const h = 26 + Math.abs(Math.sin(i * 1.15) * Math.cos(i * 0.31)) * 130;
      return rect(54 + i * 27, 800 - h / 2, 13, h, 6.5, i < 11 ? ACCENT : "#fff");
    }).join("")}`,

  // Bold opinion, filmed in a parked vehicle.
  "hot-take": async () => `${await img(76)}${fade(480)}
    <g transform="rotate(-4 360 720)" ${SHADOW}>${rect(34, 600, 620, 122, 14, "#fff")}${rect(104, 714, 520, 132, 14, "#d92d20")}
      ${text("UNPOPULAR", 344, 692, 92, { fill: INK, anchor: "middle" })}${text("OPINION", 364, 816, 102, { anchor: "middle" })}</g>
    <g ${SHADOW} transform="translate(590 440) scale(1.1)"><path d="M50 0 C60 32 98 46 98 92 C98 126 74 146 48 146 C20 146 0 124 0 96 C0 70 16 58 22 36 C32 46 36 54 36 64 C48 48 54 24 50 0 Z" fill="#ff7a1a"/><path d="M50 70 C56 86 74 94 74 114 C74 130 62 140 48 140 C34 140 24 130 24 116 C24 102 34 98 38 86 C44 92 48 84 50 70 Z" fill="#ffd23f"/></g>`,

  // Wrapped, with a tag saying who it's for.
  "gift-guide": async () => `${await img(15)}
    <g ${SHADOW}><rect x="582" y="0" width="66" height="${H}" fill="#c8102e"/><rect x="0" y="780" width="${W}" height="66" fill="#c8102e"/></g>
    <path d="M594 0 V${H} M636 0 V${H} M0 792 H${W} M0 834 H${W}" stroke="#e8c15a" stroke-width="5"/>
    <g ${SHADOW}>
      <path d="M612 812 L540 900 L596 900 L616 850 L640 900 L694 900 Z" fill="#a00d25"/>
      <path d="M615 812 C560 690 440 690 448 780 C454 850 560 850 615 812 Z" fill="#e0203f"/>
      <path d="M615 812 C650 690 750 680 760 770 C760 850 680 850 615 812 Z" fill="#e0203f"/>
      <path d="M600 806 C560 750 500 740 496 780 C500 810 560 818 600 806 Z M630 804 C660 750 720 740 728 776 C726 808 670 816 630 804 Z" fill="#a00d25"/>
      <rect x="584" y="778" width="62" height="66" rx="18" fill="#f2415d"/>
    </g>
    <g transform="rotate(-5 230 800)" ${SHADOW}><path d="M30 762 L72 720 H420 V862 H72 L30 820 Z" fill="#fff8e7"/><circle cx="66" cy="791" r="11" fill="#c8102e"/>
      ${text("Gift for the", 96, 778, 42, { fill: "#6b6a62", weight: 700 })}${text("watch lover", 96, 834, 56, { fill: INK })}</g>`,

  // Same job, two ways.
  "old-vs-new": async () => `
    ${await img(76, [0, 0, W, 445], [395, 830, 400, 247], `filter="url(#gray)"`)}
    ${await img(44, [0, 455, W, 445], [0, 150, 864, 534])}
    <rect y="445" width="${W}" height="10" fill="#fff"/>
    ${pill("Old way", 156, 384, 244, "#3d3c37", "#fff", 48)}${pill("New way", 162, 838, 256, ACCENT, "#fff", 48)}`,
};

const DEFS = `<defs>
  <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#000" flood-opacity=".35"/></filter>
  <filter id="gray"><feColorMatrix type="saturate" values="0"/></filter>
  <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></linearGradient>
  <linearGradient id="bad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5c1a1c"/><stop offset="1" stop-color="#2a0f12"/></linearGradient>
  <radialGradient id="vignette" cx=".5" cy=".5" r=".75"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></radialGradient>
</defs>`;

async function main() {
  const only = process.argv.slice(2);
  await mkdir(OUT, { recursive: true });
  for (const { key } of VIDEO_TEMPLATES) {
    if (only.length && !only.includes(key)) continue;
    const scene = SCENES[key];
    if (!scene) throw new Error(`No scene for template "${key}". Add one to SCENES.`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${DEFS}${await scene()}</svg>`;
    const info = await sharp(Buffer.from(svg), { unlimited: true }).webp({ quality: 82 }).toFile(path.join(OUT, `${key}.webp`));
    console.log(`${key}.webp ${Math.round(info.size / 1024)} KB`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

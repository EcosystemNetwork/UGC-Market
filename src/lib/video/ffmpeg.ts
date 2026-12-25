import "server-only";
import { spawn, execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";

/** Final output format: 9:16 1080p, 30 fps, H.264 + AAC. Every clip is normalized to this before concat. */
export const OUT_W = 1080;
export const OUT_H = 1920;
const FPS = 30;
const VCODEC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(FPS)];
const ACODEC = ["-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2"];

export function ffmpegBin() {
  return process.env.FFMPEG_PATH || "ffmpeg";
}

let fontCache: string | null = null;
/** A bold sans font file for drawtext. Override with VIDEO_FONT. */
export function fontFile(): string {
  if (fontCache) return fontCache;
  if (process.env.VIDEO_FONT) return (fontCache = process.env.VIDEO_FONT);
  try {
    fontCache = execFileSync("fc-match", ["-f", "%{file}", "sans:bold"], { encoding: "utf8" }).trim();
  } catch {
    fontCache = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
  }
  return fontCache;
}

export async function run(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let errText = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (errText = (errText + d).slice(-4000)));
    p.on("error", (e) => reject(new Error(`${bin} could not start: ${e.message}. Is ffmpeg installed?`)));
    p.on("close", (code) => {
      if (code === 0) return resolve(out);
      // Brands see this message, so the technical detail goes to the log only.
      console.error(`[video] ${bin} exited with ${code}: ${errText.split("\n").slice(-6).join(" ")}`);
      reject(new Error("Video processing failed on our side. Try the render again."));
    });
  });
}

export async function probe(file: string): Promise<{ seconds: number; hasAudio: boolean }> {
  const bin = process.env.FFPROBE_PATH || "ffprobe";
  const out = await run(bin, ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file]);
  const j = JSON.parse(out) as { format?: { duration?: string }; streams?: { codec_type: string }[] };
  return { seconds: Number(j.format?.duration ?? 0), hasAudio: Boolean(j.streams?.some((s) => s.codec_type === "audio")) };
}

/** drawtext reads text from a file, which avoids escaping user text inside the filter graph. */
async function textFile(dir: string, name: string, text: string) {
  const f = path.join(dir, name);
  await writeFile(f, text, "utf8");
  return f;
}

/** Paths inside a filter graph: escape the characters drawtext treats specially. */
const esc = (p: string) => p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");

function drawText(file: string, opts: { size: number; y: string; box?: boolean; x?: string }) {
  const parts = [
    `fontfile='${esc(fontFile())}'`,
    `textfile='${esc(file)}'`,
    `fontsize=${opts.size}`,
    "fontcolor=white",
    "text_align=C",
    `x=${opts.x ?? "(w-text_w)/2"}`,
    `y=${opts.y}`,
    "line_spacing=12",
  ];
  if (opts.box) parts.push("box=1", "boxcolor=black@0.55", "boxborderw=22");
  else parts.push("borderw=5", "bordercolor=black");
  return `drawtext=${parts.join(":")}`;
}

/** Crop a persona image to a 9:16 720x1280 JPEG, the shape the video model is asked for. */
export async function portraitFrame(input: string, output: string) {
  await run(ffmpegBin(), ["-y", "-v", "error", "-i", input, "-vf", "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280", "-frames:v", "1", "-q:v", "3", output]);
}

/** Convert any image to a JPEG without cropping, on white where it was transparent. */
export async function toJpeg(input: string, output: string) {
  const graph = "[0:v]format=rgba,split[a][b];[a]drawbox=c=white:t=fill:replace=1[bg];[bg][b]overlay=format=auto,format=yuvj420p";
  await run(ffmpegBin(), ["-y", "-v", "error", "-i", input, "-filter_complex", graph, "-frames:v", "1", "-f", "image2", "-c:v", "mjpeg", "-q:v", "2", output]);
}

/**
 * Normalize one generated clip and burn in its overlays: caption (the spoken line),
 * headline, the real product image, and the always-on AI disclosure label.
 */
export async function finishClip(o: {
  input: string;
  output: string;
  workDir: string;
  index: number;
  caption: string;
  headline: string;
  productImage: string | null;
  /** `productImage` is a screenshot of an app or website: shown larger, so it can be read. */
  screenshot?: boolean;
  label: string;
}) {
  const { hasAudio, seconds } = await probe(o.input);
  const cap = await textFile(o.workDir, `cap-${o.index}.txt`, o.caption);
  const head = o.headline ? await textFile(o.workDir, `head-${o.index}.txt`, o.headline) : null;
  const lab = await textFile(o.workDir, `label-${o.index}.txt`, o.label);

  const args = ["-y", "-v", "error", "-i", o.input];
  let next = 1;
  const productIdx = o.productImage ? next++ : -1;
  if (o.productImage) args.push("-i", o.productImage);
  const silenceIdx = hasAudio ? -1 : next++;
  if (!hasAudio) args.push("-f", "lavfi", "-t", String(seconds || 8), "-i", "anullsrc=r=48000:cl=stereo");

  const chain = [
    `[0:v]scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase,crop=${OUT_W}:${OUT_H},setsar=1,fps=${FPS}[base]`,
  ];
  let v = "base";
  if (productIdx > 0) {
    chain.push(`[${productIdx}:v]scale=${o.screenshot ? "460:520" : "330:330"}:force_original_aspect_ratio=decrease,pad=iw+16:ih+16:8:8:white[prod]`);
    chain.push(`[${v}][prod]overlay=W-w-48:H*0.40[withprod]`);
    v = "withprod";
  }
  const texts = [drawText(cap, { size: 58, y: "h*0.70" }), drawText(lab, { size: 30, y: "64", x: "48", box: true })];
  if (head) texts.push(drawText(head, { size: 62, y: "h*0.12", box: true }));
  chain.push(`[${v}]${texts.join(",")}[vout]`);

  args.push("-filter_complex", chain.join(";"), "-map", "[vout]", "-map", hasAudio ? "0:a:0" : `${silenceIdx}:a:0`);
  args.push(...VCODEC, ...ACODEC, "-shortest", "-movflags", "+faststart", o.output);
  await run(ffmpegBin(), args);
}

/** A short end card: product image (if any), call to action, link (apps and websites) and brand name. */
export async function endCard(o: { output: string; workDir: string; cta: string; brand: string; productImage: string | null; link?: string; label: string; seconds?: number }) {
  const t = String(o.seconds ?? 2.5);
  const cta = await textFile(o.workDir, "end-cta.txt", o.cta);
  const brand = await textFile(o.workDir, "end-brand.txt", o.brand);
  const lab = await textFile(o.workDir, "end-label.txt", o.label);
  const link = o.link ? await textFile(o.workDir, "end-link.txt", o.link) : null;
  const args = ["-y", "-v", "error", "-f", "lavfi", "-t", t, "-i", `color=c=0x111111:s=${OUT_W}x${OUT_H}:r=${FPS}`];
  args.push("-f", "lavfi", "-t", t, "-i", "anullsrc=r=48000:cl=stereo");
  const chain: string[] = [];
  let v = "0:v";
  if (o.productImage) {
    args.push("-i", o.productImage);
    chain.push(`[2:v]scale=620:620:force_original_aspect_ratio=decrease[prod]`, `[0:v][prod]overlay=(W-w)/2:H*0.18[bg]`);
    v = "bg";
  }
  chain.push(
    `[${v}]${drawText(cta, { size: 70, y: "h*0.54" })},${link ? `${drawText(link, { size: 48, y: "h*0.77" })},` : ""}${drawText(brand, { size: 44, y: "h*0.84" })},${drawText(lab, { size: 30, y: "64", x: "48", box: true })}[vout]`,
  );
  args.push("-filter_complex", chain.join(";"), "-map", "[vout]", "-map", "1:a:0", ...VCODEC, ...ACODEC, "-shortest", o.output);
  await run(ffmpegBin(), args);
}

/** Join normalized clips. All inputs share codec settings, so streams are copied. */
export async function concat(files: string[], output: string, workDir: string) {
  const list = await textFile(workDir, "concat.txt", files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n"));
  await run(ffmpegBin(), ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", output]);
}

/** Offline stand-in for a generated clip: slow push-in on the presenter image, silent. */
export async function stillClip(image: string, output: string, seconds: number) {
  await run(ffmpegBin(), [
    // One input frame: zoompan emits d frames per input frame, so a looped input would multiply the length.
    "-y", "-v", "error", "-i", image,
    "-vf", `scale=${OUT_W * 1.5}:${OUT_H * 1.5}:force_original_aspect_ratio=increase,crop=${OUT_W * 1.5}:${OUT_H * 1.5},zoompan=z='min(zoom+0.0008,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${seconds * FPS}:s=${OUT_W}x${OUT_H}:fps=${FPS}`,
    ...VCODEC, "-an", output,
  ]);
}

/** Pull a clip's audio track out as WAV (input for the voice changer). */
export async function extractAudio(video: string, output: string) {
  await run(ffmpegBin(), ["-y", "-v", "error", "-i", video, "-vn", "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", output]);
}

/**
 * Replace a clip's audio with `audio`, keeping the video untouched. The new audio is padded with
 * silence or cut so the clip keeps its length (lip sync is driven by the original timing).
 */
export async function replaceAudio(video: string, audio: string, output: string) {
  const { seconds } = await probe(video);
  await run(ffmpegBin(), [
    "-y", "-v", "error", "-i", video, "-i", audio,
    "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", ...ACODEC,
    "-af", "apad", "-t", String(seconds || 8), "-movflags", "+faststart", output,
  ]);
}

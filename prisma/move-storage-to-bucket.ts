// Move videos, deliveries and product images already on disk into the configured S3 bucket.
// Optional: the app keeps serving files from disk until they're moved. Safe to re-run.
//   npx tsx --env-file=.env prisma/move-storage-to-bucket.ts
import { readdir } from "node:fs/promises";
import path from "node:path";
import { bucketEnabled, moveToBucket } from "../src/lib/storage";

const TYPES: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
// Same folders as videoPath(), deliveryPath() and uploadPath().
const FOLDERS: [string, string | undefined][] = [
  ["videos", process.env.VIDEO_STORAGE_DIR],
  ["deliveries", process.env.DELIVERY_STORAGE_DIR],
  ["uploads", process.env.UPLOAD_STORAGE_DIR],
];

async function main() {
  if (!bucketEnabled()) throw new Error("Set S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY first.");
  for (const [prefix, dir] of FOLDERS) {
    const root = path.resolve(dir || path.join("storage", prefix));
    let moved = 0;
    for (const e of await readdir(root, { recursive: true, withFileTypes: true }).catch(() => [])) {
      const type = TYPES[e.name.split(".").pop() ?? ""];
      if (!e.isFile() || e.name.startsWith(".") || !type) continue;
      const local = path.join(e.parentPath, e.name);
      await moveToBucket({ key: `${prefix}/${path.relative(root, local).split(path.sep).join("/")}`, local }, type);
      moved++;
    }
    console.log(`${prefix}: moved ${moved} file(s) from ${root}`);
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});

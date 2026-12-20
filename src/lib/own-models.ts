import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { MODEL_STYLE_KEYS, type ModelStyleKey } from "./models";
import { deleteStored, moveToBucket } from "./storage";
import { CONTENT_TYPES, MAX_UPLOAD_BYTES, UPLOAD_PREFIX, imageExt, uploadFile, uploadName } from "./uploads";

/**
 * Models an organization uploads for its own campaigns (UgcModel with ownerOrgId set). They are
 * never shown to other organizations. Files live with the organization's other uploads.
 */

export const MAX_OWN_MODELS = 50;
/** All styles plus a consent file at the size limit would be far more; normal uploads are well below this. */
export const MAX_FORM_BYTES = 60 * 1024 * 1024;

export type CheckedFile = { ext: string; bytes: Buffer };

/** Read and check an uploaded file by its content, not its name. Returns an error message when it isn't usable. */
export async function checkFile(f: File, label: string, kind: "image" | "consent"): Promise<CheckedFile | string> {
  if (f.size > MAX_UPLOAD_BYTES) return `${label} is over ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`;
  const bytes = Buffer.from(await f.arrayBuffer());
  if (kind === "consent" && bytes.subarray(0, 5).toString("latin1") === "%PDF-") return { ext: "pdf", bytes };
  const ext = imageExt(bytes);
  if (!ext || ext === "gif") return `${label} must be a JPEG, PNG or WebP image${kind === "consent" ? ", or a PDF" : ""}.`;
  return { ext, bytes };
}

/** The style images in a form, sent as fields named "image_<style>". */
export async function styleImages(form: FormData): Promise<{ style: ModelStyleKey; file: CheckedFile }[] | string> {
  const out: { style: ModelStyleKey; file: CheckedFile }[] = [];
  for (const style of MODEL_STYLE_KEYS) {
    const f = form.get(`image_${style}`);
    if (!f || typeof f === "string" || f.size === 0) continue;
    const file = await checkFile(f, f.name, "image");
    if (typeof file === "string") return file;
    out.push({ style, file });
  }
  return out;
}

/** Store a checked file for an organization and return its "/api/uploads/…" reference. */
export async function storeFile(orgId: string, f: CheckedFile): Promise<string> {
  const name = `${randomUUID()}.${f.ext}`;
  const dest = uploadFile(orgId, name);
  if (!dest) throw new Error("Invalid storage path");
  await mkdir(path.dirname(dest.local), { recursive: true });
  await writeFile(dest.local, f.bytes);
  try {
    await moveToBucket(dest, CONTENT_TYPES[f.ext]);
  } catch (e) {
    await deleteStored(dest).catch(() => {});
    throw e;
  }
  return `${UPLOAD_PREFIX}${name}`;
}

/** Delete stored files by reference. Failures are logged, not thrown. */
export async function dropFiles(orgId: string, refs: (string | null)[]) {
  for (const ref of refs) {
    const name = ref && uploadName(ref);
    const file = name ? uploadFile(orgId, name) : null;
    if (file) await deleteStored(file).catch((e) => console.error("[own-models] delete", e));
  }
}

/** Parse a multipart body, refusing oversized ones before reading them. */
export async function readForm(req: Request): Promise<FormData | string> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_FORM_BYTES) return `Upload at most ${MAX_FORM_BYTES / 1024 / 1024} MB at once. You can add more styles afterwards.`;
  try {
    return await req.formData();
  } catch {
    return "Send the model as a form.";
  }
}

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { derivedColumns, findCampaign } from "@/lib/campaigns";
import { normalizeInput } from "@/lib/campaign-schema";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import { CONTENT_TYPES, MAX_PRODUCT_IMAGES, MAX_UPLOAD_BYTES, UPLOAD_PREFIX, imageExt, imageList, uploadFile, uploadName } from "@/lib/uploads";
import { deleteStored, moveToBucket } from "@/lib/storage";

async function saveImages(campaignId: string, input: ReturnType<typeof normalizeInput>, images: string[]) {
  input.product.images = images.join("\n");
  await db.campaign.update({
    where: { id: campaignId },
    data: { input: input as unknown as Prisma.InputJsonValue, ...derivedColumns(input) },
  });
}

/**
 * Upload product photos (multipart field "file", one or more) or add an image link ({ url }).
 * Returns the campaign's full product image list.
 */
export async function POST(req: Request, { params }: RouteContext<"/api/campaigns/[id]/product-images">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  if (!rateLimit(`upload:${ctx.org.id}`, 60, 60 * 60 * 1000).ok) return err("Too many uploads this hour. Try again shortly.", 429);

  const input = normalizeInput(c.input);
  const images = imageList(input.product.images);

  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    const body = await readJson<{ url?: string }>(req);
    const url = typeof body?.url === "string" ? body.url.trim() : "";
    if (!/^https:\/\/\S+$/i.test(url) || url.length > 2000) return err("Enter an https:// image link.");
    if (images.includes(url)) return json({ images });
    if (images.length >= MAX_PRODUCT_IMAGES) return err(`You can add up to ${MAX_PRODUCT_IMAGES} product images.`);
    images.push(url);
    await saveImages(c.id, input, images);
    return json({ images });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return err("Upload the images as a form.");
  }
  const files = form.getAll("file").filter((f): f is File => typeof f !== "string");
  if (!files.length) return err("Choose at least one image.");
  if (images.length + files.length > MAX_PRODUCT_IMAGES) return err(`You can add up to ${MAX_PRODUCT_IMAGES} product images. Remove some first.`);

  const added: string[] = [];
  for (const f of files) {
    if (f.size > MAX_UPLOAD_BYTES) return err(`${f.name} is over ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
    const buf = Buffer.from(await f.arrayBuffer());
    const ext = imageExt(buf);
    if (!ext) return err(`${f.name} isn't a JPEG, PNG, WebP or GIF image.`);
    const name = `${randomUUID()}.${ext}`;
    const dest = uploadFile(ctx.org.id, name);
    if (!dest) return err("Invalid storage path.", 500);
    await mkdir(path.dirname(dest.local), { recursive: true });
    await writeFile(dest.local, buf);
    try {
      await moveToBucket(dest, CONTENT_TYPES[ext]);
    } catch (e) {
      console.error("[uploads] upload to storage", e);
      return err(`Couldn't store ${f.name}. Try again in a minute.`, 502);
    }
    added.push(`${UPLOAD_PREFIX}${name}`);
  }
  images.push(...added);
  await saveImages(c.id, input, images);
  await audit(ctx.org.id, ctx.user.id, "campaign.product_images_uploaded", "campaign", c.id);
  return json({ images });
}

/** Remove one product image ({ ref }), or reorder the list ({ order: string[] }). Uploaded files are deleted. */
export async function DELETE(req: Request, { params }: RouteContext<"/api/campaigns/[id]/product-images">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const body = await readJson<{ ref?: string }>(req);
  const ref = typeof body?.ref === "string" ? body.ref : "";
  const input = normalizeInput(c.input);
  const images = imageList(input.product.images);
  if (!images.includes(ref)) return err("That image isn't on this campaign.", 404);
  await saveImages(c.id, input, images.filter((i) => i !== ref));
  const name = uploadName(ref);
  const file = name ? uploadFile(ctx.org.id, name) : null;
  // Another campaign (a duplicate) may still use the same upload.
  if (file) {
    const rest = await db.campaign.findMany({ where: { organizationId: ctx.org.id, id: { not: c.id } }, select: { input: true } });
    const templates = await db.campaignTemplate.findMany({ where: { organizationId: ctx.org.id }, select: { templateData: true } });
    const inUse = [...rest.map((r) => r.input), ...templates.map((t) => t.templateData)].some((v) => JSON.stringify(v).includes(ref));
    if (!inUse) await deleteStored(file).catch((e) => console.error("[uploads] delete", e));
  }
  return json({ images: images.filter((i) => i !== ref) });
}

/** Make one image the primary product image (first in the list; used in videos by default). */
export async function PATCH(req: Request, { params }: RouteContext<"/api/campaigns/[id]/product-images">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const body = await readJson<{ primary?: string }>(req);
  const ref = typeof body?.primary === "string" ? body.primary : "";
  const input = normalizeInput(c.input);
  const images = imageList(input.product.images);
  if (!images.includes(ref)) return err("That image isn't on this campaign.", 404);
  const next = [ref, ...images.filter((i) => i !== ref)];
  await saveImages(c.id, input, next);
  return json({ images: next });
}

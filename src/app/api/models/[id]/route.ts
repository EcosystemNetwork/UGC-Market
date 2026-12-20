import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import { dropFiles, readForm, storeFile, styleImages } from "@/lib/own-models";

/** One of this organization's own models. Core models and other organizations' models are never editable here. */
const own = (orgId: string, id: string) => db.ugcModel.findFirst({ where: { id, ownerOrgId: orgId, isCore: false, status: { not: "retired" } }, include: { styles: true } });

/** Add or replace style images (multipart fields image_<style>, plus rights = "yes"). */
export async function POST(req: Request, { params }: RouteContext<"/api/models/[id]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const model = await own(ctx.org.id, (await params).id);
  if (!model) return err("Model not found", 404);
  if (!rateLimit(`model-upload:${ctx.org.id}`, 30, 60 * 60 * 1000).ok) return err("Too many uploads this hour. Try again shortly.", 429);
  const form = await readForm(req);
  if (typeof form === "string") return err(form);
  if (form.get("rights") !== "yes") return err("Confirm that you have the rights to use these images.");
  const images = await styleImages(form);
  if (typeof images === "string") return err(images);
  if (!images.length) return err("Choose an image.");

  for (const { style, file } of images) {
    let ref: string | null = null;
    try {
      ref = await storeFile(ctx.org.id, file);
      await db.ugcModelStyle.upsert({
        where: { modelId_style: { modelId: model.id, style } },
        create: { modelId: model.id, style, status: "ready", previewUrl: ref, assets: [] },
        update: { status: "ready", previewUrl: ref },
      });
    } catch (e) {
      console.error("[own-models] style", e);
      await dropFiles(ctx.org.id, [ref]);
      return err("Couldn't save the image. Try again in a minute.", 502);
    }
    await dropFiles(ctx.org.id, [model.styles.find((s) => s.style === style)?.previewUrl ?? null]);
  }
  await audit(ctx.org.id, ctx.user.id, "model.style_uploaded_rights_confirmed", "ugc_model", model.id);
  return json({ ok: true });
}

/** Pause a model or make it available again. */
export async function PATCH(req: Request, { params }: RouteContext<"/api/models/[id]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const model = await own(ctx.org.id, (await params).id);
  if (!model) return err("Model not found", 404);
  const status = (await readJson<{ status?: unknown }>(req))?.status;
  if (status !== "active" && status !== "paused") return err("Status must be active or paused.");
  await db.ugcModel.update({ where: { id: model.id }, data: { status } });
  await audit(ctx.org.id, ctx.user.id, `model.${status}`, "ugc_model", model.id);
  return json({ ok: true });
}

/**
 * Remove a model: it leaves every shortlist and pending application, and its images are deleted.
 * The row and any signed consent stay, because past hires and finished videos refer to them.
 */
export async function DELETE(_req: Request, { params }: RouteContext<"/api/models/[id]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const model = await own(ctx.org.id, (await params).id);
  if (!model) return err("Model not found", 404);
  const busy = await db.application.count({ where: { modelId: model.id, status: "accepted", hireStatus: { notIn: ["approved", "released", "refunded"] } } });
  if (busy) return err(`${model.name} is hired on an open brief. Finish that hire first, or pause the model to stop new ones.`, 409);

  await db.$transaction([
    db.ugcModel.update({ where: { id: model.id }, data: { status: "retired" } }),
    db.ugcModelStyle.updateMany({ where: { modelId: model.id }, data: { status: "pending", previewUrl: null } }),
    db.campaignModel.updateMany({ where: { modelId: model.id }, data: { status: "removed" } }),
    db.application.updateMany({ where: { modelId: model.id, status: "applied" }, data: { status: "withdrawn" } }),
  ]);
  await dropFiles(ctx.org.id, model.styles.map((s) => s.previewUrl));
  await audit(ctx.org.id, ctx.user.id, "model.removed", "ugc_model", model.id);
  return json({ ok: true });
}

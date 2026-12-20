import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { apiCtx, err, json } from "@/lib/http";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import { CREATIVE_STYLES, PLATFORMS } from "@/lib/campaign-schema";
import { MODEL_AGE_RANGES, MODEL_ORIGINS } from "@/lib/models";
import { MAX_OWN_MODELS, checkFile, dropFiles, readForm, storeFile, styleImages } from "@/lib/own-models";

/**
 * Upload a model for this organization's own campaigns. Multipart fields: name, bio, look, ageRange, origin,
 * niches and languages (comma-separated), platforms and tone (repeated), image_<style> (at least one),
 * rights ("yes"), and consent (a signed release file) when origin is "real_person".
 */
export async function POST(req: Request) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  if (!rateLimit(`model-upload:${ctx.org.id}`, 30, 60 * 60 * 1000).ok) return err("Too many uploads this hour. Try again shortly.", 429);
  const form = await readForm(req);
  if (typeof form === "string") return err(form);

  const text = (k: string, max: number) => {
    const v = form.get(k);
    return typeof v === "string" ? v.trim().slice(0, max) : "";
  };
  const list = (k: string) => [...new Set(text(k, 600).split(",").map((s) => s.trim().slice(0, 60)).filter(Boolean))].slice(0, 12);
  const chosen = (k: string, allowed: readonly string[]) => allowed.filter((a) => form.getAll(k).includes(a));

  const name = text("name", 80);
  const ageRange = text("ageRange", 10);
  const origin = text("origin", 20);
  if (!name) return err("Give the model a name.");
  if (!(MODEL_AGE_RANGES as readonly string[]).includes(ageRange)) return err("Pick an age range. Models must be adults.");
  if (!(MODEL_ORIGINS as readonly string[]).includes(origin)) return err("Say whether this is a real person or an AI character.");
  if (form.get("rights") !== "yes") return err("Confirm that you have the rights to use these images.");

  const images = await styleImages(form);
  if (typeof images === "string") return err(images);
  if (!images.length) return err("Add an image for at least one style.");

  let consent = null;
  if (origin === "real_person") {
    const f = form.get("consent");
    if (!f || typeof f === "string" || f.size === 0) return err("Upload the person's signed consent. Without it, their likeness can't be used.");
    consent = await checkFile(f, "The consent file", "consent");
    if (typeof consent === "string") return err(consent);
  }
  if ((await db.ugcModel.count({ where: { ownerOrgId: ctx.org.id, status: { not: "retired" } } })) >= MAX_OWN_MODELS) {
    return err(`You can have up to ${MAX_OWN_MODELS} models. Remove one first.`);
  }

  const stored: string[] = [];
  const store = async (f: Parameters<typeof storeFile>[1]) => {
    const ref = await storeFile(ctx.org.id, f);
    stored.push(ref);
    return ref;
  };
  try {
    const styles = [];
    for (const i of images) styles.push({ style: i.style, status: "ready", previewUrl: await store(i.file), assets: [] });
    const languages = list("languages");
    const model = await db.ugcModel.create({
      data: {
        slug: `own-${randomUUID()}`,
        name,
        ownerOrgId: ctx.org.id,
        origin,
        consentRef: consent ? await store(consent) : null,
        status: "active",
        bio: text("bio", 600),
        look: text("look", 300),
        ageRange,
        languages: languages.length ? languages : ["English"],
        niches: list("niches"),
        platforms: chosen("platforms", PLATFORMS),
        tone: chosen("tone", CREATIVE_STYLES),
        styles: { create: styles },
      },
    });
    // Who confirmed the rights and when: the audit row carries the user and time.
    await audit(ctx.org.id, ctx.user.id, "model.uploaded_rights_confirmed", "ugc_model", model.id);
    return json({ id: model.id });
  } catch (e) {
    console.error("[own-models] create", e);
    await dropFiles(ctx.org.id, stored);
    return err("Couldn't save the model. Try again in a minute.", 502);
  }
}

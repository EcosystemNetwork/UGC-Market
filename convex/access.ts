import type { Auth } from "convex/server";
import { ConvexError } from "convex/values";

type Claims = { subject: string; orgId?: unknown; canEdit?: unknown; service?: unknown };

/** The signed-in user and their organization, from the token's claims; null when signed out. */
export async function member(ctx: { auth: Auth }) {
  const id = (await ctx.auth.getUserIdentity()) as Claims | null;
  if (!id || typeof id.orgId !== "string") return null;
  return { userId: id.subject, orgId: id.orgId, canEdit: id.canEdit === true };
}

/** Only the app's own server may write the live copies. Browser tokens never carry this claim. */
export async function requireService(ctx: { auth: Auth }) {
  const id = (await ctx.auth.getUserIdentity()) as Claims | null;
  if (id?.service !== true) throw new ConvexError("Not allowed");
}

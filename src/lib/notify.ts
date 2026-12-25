import "server-only";
import { after } from "next/server";
import { db } from "./db";
import { publishUnread } from "./live";

/**
 * Marketplace notifications. Each one is stored (creators see theirs on /creator) and emailed
 * after the response when RESEND_API_KEY is set. Without a key, emails are only logged in dev.
 * A failed email never fails the action that caused it.
 */

export type Note = { kind: string; subject: string; body: string; link?: string | null };

export function emailMode(): "resend" | "log" | "off" {
  if (process.env.RESEND_API_KEY) return "resend";
  return process.env.NODE_ENV === "production" ? "off" : "log";
}

const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

async function sendEmail(to: string, n: Note): Promise<void> {
  const text = `${n.body}${n.link ? `\n\nOpen: ${appUrl()}${n.link}` : ""}\n\n— UGC Market`;
  const mode = emailMode();
  if (mode === "off") throw new Error("No email provider configured");
  if (mode === "log") {
    if (process.env.NODE_ENV === "development") console.info(`[email] to=${to} subject=${JSON.stringify(n.subject)}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM || "UGC Market <notifications@ugcmarket.app>", to: [to], subject: n.subject, text }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

async function deliver(ids: string[]) {
  const rows = await db.notification.findMany({ where: { id: { in: ids }, emailedAt: null }, include: { user: { select: { email: true } } } });
  for (const r of rows) {
    try {
      await sendEmail(r.user.email, r);
      await db.notification.update({ where: { id: r.id }, data: { emailedAt: new Date() } });
    } catch (e) {
      await db.notification.update({ where: { id: r.id }, data: { emailError: (e as Error).message.slice(0, 300) } });
    }
  }
}

/** Store a notification for each user and email them after the response is sent. */
export async function notifyUsers(userIds: string[], n: Note) {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return;
  const ids: string[] = [];
  for (const userId of unique) {
    const row = await db.notification.create({ data: { userId, kind: n.kind, subject: n.subject.slice(0, 200), body: n.body.slice(0, 2000), link: n.link ?? null } });
    ids.push(row.id);
    publishUnread(userId);
  }
  try {
    after(() => deliver(ids));
  } catch {
    await deliver(ids); // outside a request (scripts): send inline
  }
}

/** Owners and admins of an organization: they hire and pay. */
export async function notifyOrg(organizationId: string, n: Note) {
  const members = await db.organizationMember.findMany({ where: { organizationId, permissions: { in: ["owner", "admin"] } }, select: { userId: true } });
  await notifyUsers(members.map((m) => m.userId), n);
}

export async function notifyCreator(creatorId: string | null, n: Note) {
  if (!creatorId) return;
  const p = await db.creatorProfile.findUnique({ where: { id: creatorId }, select: { userId: true } });
  if (p) await notifyUsers([p.userId], n);
}

/** Platform admins (User.role "admin"), who resolve disputes. */
export async function notifyAdmins(n: Note) {
  const admins = await db.user.findMany({ where: { role: "admin" }, select: { id: true } });
  await notifyUsers(admins.map((a) => a.id), n);
}

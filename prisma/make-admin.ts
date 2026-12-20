// Make an existing user a platform admin (can resolve marketplace disputes at /admin/disputes).
//   npx tsx prisma/make-admin.ts someone@example.com          grant
//   npx tsx prisma/make-admin.ts someone@example.com --revoke  back to their normal role
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const [email, flag] = process.argv.slice(2);
if (!email) {
  console.error("Usage: npx tsx prisma/make-admin.ts <email> [--revoke]");
  process.exit(1);
}
const user = await db.user.findUnique({ where: { email: email.toLowerCase() }, include: { creatorProfile: true } });
if (!user) {
  console.error(`No user with email ${email}`);
  process.exit(1);
}
const role = flag === "--revoke" ? (user.creatorProfile ? "creator" : "brand") : "admin";
await db.user.update({ where: { id: user.id }, data: { role } });
console.log(`${user.email} is now ${role}`);
await db.$disconnect();

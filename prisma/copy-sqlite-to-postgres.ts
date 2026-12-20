/**
 * One-time copy of the local SQLite data into an empty Postgres database.
 *
 * First set provider = "postgresql" in schema.prisma, point DATABASE_URL at Postgres, then:
 *   npx prisma generate && npx prisma db push
 *   npx tsx prisma/copy-sqlite-to-postgres.ts [--skip-test-accounts] [path/to/dev.db]
 *
 * SQLite is opened read-only. Everything is written in one transaction, so a failure leaves Postgres empty.
 * Row-level security is switched on for every table: Supabase otherwise exposes the public schema
 * through its Data API. The app connects as the table owner, so it isn't affected.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";

// Built into Node 22+, but not in the @types/node version used here.
const { DatabaseSync } = createRequire(path.resolve("package.json"))("node:sqlite") as {
  DatabaseSync: new (file: string, opts: { readOnly: boolean }) => { prepare(sql: string): { all(): unknown[] } };
};

const args = process.argv.slice(2);
const skipTest = args.includes("--skip-test-accounts");
const file = path.resolve(args.find((a) => !a.startsWith("--")) ?? "prisma/dev.db");
const TEST_EMAIL = [".test", "@example.com"];

const pg = new PrismaClient();
const lite = new DatabaseSync(file, { readOnly: true });
type Model = Prisma.DMMF.Model;
type Row = Record<string, unknown>;

/** Parents before children, so foreign keys always resolve. */
function ordered(models: readonly Model[]): Model[] {
  const done = new Set<string>();
  const out: Model[] = [];
  while (out.length < models.length) {
    const next = models.filter((m) => !done.has(m.name) && m.fields.every((f) => !f.relationFromFields?.length || f.type === m.name || done.has(f.type)));
    if (!next.length) throw new Error("Circular relations between models.");
    for (const m of next) {
      done.add(m.name);
      out.push(m);
    }
  }
  return out;
}

function convert(m: Model, row: Row): Row {
  const out: Row = {};
  for (const f of m.fields) {
    if (f.kind === "object") continue;
    const v = row[f.dbName ?? f.name];
    if (v === undefined) throw new Error(`${m.name}.${f.name} is missing from ${file}. Update it with the SQLite schema first.`);
    if (v === null) out[f.name] = f.type === "Json" ? Prisma.DbNull : null;
    else if (f.type === "Boolean") out[f.name] = Boolean(v);
    else if (f.type === "DateTime") out[f.name] = new Date(typeof v === "bigint" ? Number(v) : (v as number | string));
    else if (f.type === "Json") out[f.name] = JSON.parse(String(v)) ?? Prisma.JsonNull;
    else out[f.name] = v;
  }
  return out;
}

async function main() {
  const models = ordered(Prisma.dmmf.datamodel.models);
  const table = (m: Model) => m.dbName ?? m.name;
  const delegate = (c: Prisma.TransactionClient, m: Model) =>
    (c as unknown as Record<string, { count(): Promise<number>; createMany(a: { data: Row[] }): Promise<unknown> }>)[m.name[0].toLowerCase() + m.name.slice(1)];

  for (const m of models) {
    if (await delegate(pg, m).count()) throw new Error(`${m.name} already has rows in Postgres. This only copies into an empty database.`);
  }

  await pg.$transaction(
    async (tx) => {
      for (const m of models) {
        const rows = lite.prepare(`SELECT * FROM "${table(m)}"`).all() as Row[];
        for (let i = 0; i < rows.length; i += 200) await delegate(tx, m).createMany({ data: rows.slice(i, i + 200).map((r) => convert(m, r)) });
        const n = await delegate(tx, m).count();
        if (n !== rows.length) throw new Error(`${m.name}: copied ${n} of ${rows.length} rows.`);
        if (n) console.log(`${m.name}: ${n}`);
      }
      if (skipTest) {
        const isTest = { OR: TEST_EMAIL.map((e) => ({ email: { endsWith: e } })) };
        // Only organizations where every member is a test account; their campaigns go with them.
        const orgs = await tx.organization.deleteMany({ where: { members: { some: {}, every: { user: isTest } } } });
        const users = await tx.user.deleteMany({ where: isTest });
        console.log(`Left out ${users.count} test accounts and ${orgs.count} of their organizations.`);
      }
      for (const m of models) await tx.$executeRawUnsafe(`ALTER TABLE "${table(m)}" ENABLE ROW LEVEL SECURITY`);
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  console.log("Done. Row-level security is on for every table.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pg.$disconnect());

import { destroySession } from "@/lib/auth";

export async function POST() {
  await destroySession();
  // Relative on purpose: behind a proxy req.url is the server's bind address (0.0.0.0:8080), not the public one.
  return new Response(null, { status: 303, headers: { Location: "/" } });
}

import { redirect } from "next/navigation";
import { getCreatorCtx, getCtx } from "@/lib/auth";
import { AuthShell } from "@/components/marketing/AuthShell";
import { AuthForm } from "@/components/AuthForm";

export const metadata = { title: "Sign in" };

export default async function Page({ searchParams }: PageProps<"/signin">) {
  if (await getCtx()) redirect("/dashboard");
  if (await getCreatorCtx()) redirect("/creator");
  const creator = (await searchParams).as === "creator";
  return (
    <AuthShell title="Welcome back" subtitle={creator ? "Sign in to see your briefs and payouts." : "Sign in to your campaigns and creators."} creator={creator}>
      <AuthForm mode="signin" as={creator ? "creator" : undefined} />
    </AuthShell>
  );
}

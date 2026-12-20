import { redirect } from "next/navigation";
import { getCreatorCtx, getCtx } from "@/lib/auth";
import { AuthShell } from "@/components/marketing/AuthShell";
import { AuthForm } from "@/components/AuthForm";

export const metadata = { title: "Create your account" };

export default async function Page({ searchParams }: PageProps<"/signup">) {
  if (await getCtx()) redirect("/dashboard");
  if (await getCreatorCtx()) redirect("/creator");
  const creator = (await searchParams).as === "creator";
  return (
    <AuthShell
      title={creator ? "Join as a creator" : "Create your account"}
      subtitle={creator ? "Apply to paid briefs and get paid when brands approve your videos." : "Your first campaign is about ten minutes away. No card needed."}
      creator={creator}
    >
      <AuthForm mode="signup" as={creator ? "creator" : undefined} />
    </AuthShell>
  );
}

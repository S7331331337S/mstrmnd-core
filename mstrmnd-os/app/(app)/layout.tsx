import { redirect } from "next/navigation";
import { FlagValues } from "flags/react";
import { getSession } from "@/lib/auth";
import { redesignFlag } from "@/lib/flags";
import { AppShell } from "@/app/_components/os/shell";
import { ClassicAppLayout } from "@/app/_components/classic/app-layout";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  if (!session) redirect("/sign-in");

  const redesign = await redesignFlag();
  // Reviewers can flip between UIs everywhere except production.
  const canSwitchUi = process.env.VERCEL_ENV !== "production";

  return (
    <>
      <FlagValues values={{ "os-redesign": redesign }} />
      {redesign ? (
        <AppShell
          user={{ userId: session.userId, email: session.email, name: session.name }}
          canSwitchUi={canSwitchUi}
        >
          {children}
        </AppShell>
      ) : (
        <ClassicAppLayout session={session} showSwitch={canSwitchUi}>
          {children}
        </ClassicAppLayout>
      )}
    </>
  );
}

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { AppShell } from "@/app/_components/os/shell";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  if (!session) redirect("/sign-in");

  return (
    <AppShell user={{ userId: session.userId, email: session.email, name: session.name }}>
      {children}
    </AppShell>
  );
}

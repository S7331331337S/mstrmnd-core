import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { EarlyAccessForm } from "./early-access-form";

export const dynamic = "force-dynamic";

/**
 * Public early-access request page. Signed-in users go straight to the app;
 * everyone else leaves an email for the waitlist. Copy is provisional —
 * Steele to approve the wording before launch.
 */
export default async function EarlyAccessPage({
  searchParams,
}: PageProps<"/early-access">) {
  if (await getSession()) redirect("/");
  const { email } = await searchParams;
  const prefill = typeof email === "string" ? email : "";
  return <EarlyAccessForm initialEmail={prefill} />;
}

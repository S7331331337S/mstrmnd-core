import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { AuthForm } from "../auth-form";
import { ClassicAuthForm } from "@/app/_components/classic/auth-form";
import { redesignFlag } from "@/lib/flags";

export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: PageProps<"/sign-in">) {
  if (await getSession()) redirect("/");
  const { next } = await searchParams;
  const target = typeof next === "string" && next.startsWith("/") ? next : "/";
  const Form = (await redesignFlag()) ? AuthForm : ClassicAuthForm;
  return <Form mode="sign-in" next={target} />;
}

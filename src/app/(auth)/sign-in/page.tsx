import type { Metadata } from "next";
import { APP_NAME, proposed } from "@/lib/copy";
import { Centered } from "@/ui/Centered";
import { SignInForm } from "./SignInForm";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${proposed.signIn} · ${APP_NAME}` };
}

type Props = { searchParams: Promise<{ error?: string }> };

export default async function SignInPage({ searchParams }: Props) {
  await requestLocale();
  const { error } = await searchParams;
  return (
    <Centered title={proposed.signIn}>
      <SignInForm linkFailed={Boolean(error)} />
    </Centered>
  );
}

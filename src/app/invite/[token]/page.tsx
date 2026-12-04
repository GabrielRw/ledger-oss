import type { Metadata } from "next";
import { SignInForm } from "@/app/(auth)/sign-in/SignInForm";
import { getSession } from "@/lib/auth";
import { APP_NAME, proposed } from "@/lib/copy";
import { Centered } from "@/ui/Centered";
import { findInvite } from "@/team/invites";
import { AcceptForm } from "./AcceptForm";
import { requestLocale } from "@/lib/locale.server";

export const metadata: Metadata = { title: APP_NAME };

/**
 * An invite link (UF-32, UF-33): sign in with the invited address (a magic
 * link back to this page), then Continue to join. Works without a session.
 */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await requestLocale();
  const invite = await findInvite(token);
  if (!invite) return <Centered title={proposed.linkExpired}>{null}</Centered>;
  const session = await getSession();
  const signedInAsInvitee = session?.user.email.toLowerCase() === invite.email;
  return (
    <Centered title={invite.workspaceName}>
      {signedInAsInvitee ? <AcceptForm token={token} email={invite.email} /> : <SignInForm linkFailed={false} email={invite.email} callbackURL={`/invite/${token}`} />}
    </Centered>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { copy, proposed } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { centeredStyles as styles } from "@/ui/Centered";
import { Field, Input } from "@/ui/Field";

type State = { kind: "form"; error?: string; onPassword?: boolean; passkeyFailed?: boolean } | { kind: "sent"; email: string };

type Props = {
  linkFailed: boolean;
  /** An invite's address: filled in and fixed (UF-32). */
  email?: string;
  /** Where the link brings them back to (default Home). */
  callbackURL?: string;
};

export function SignInForm({ linkFailed, email: fixedEmail, callbackURL = "/" }: Props) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "form" });
  const [pending, setPending] = useState(false);
  const [showLinkFailed, setShowLinkFailed] = useState(linkFailed);
  // The passkey button works once the page is live; before that a click would do nothing.
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = form.get("email");
    const password = form.get("password");
    if (typeof email !== "string" || email.trim() === "") return;
    setPending(true);
    setShowLinkFailed(false);
    // A password signs in at once; without one (an invite, a first sign-in) a link is emailed.
    if (!fixedEmail && typeof password === "string" && password !== "") {
      const { error } = await authClient.signIn.email({ email: email.trim().toLowerCase(), password });
      if (error) {
        setPending(false);
        setState({ kind: "form", onPassword: true, error: error.status === 401 ? proposed.passwordRejected : `${copy.toasts.syncFailed}. ${copy.toasts.retry}` });
        return;
      }
      router.replace(callbackURL);
      router.refresh();
      return;
    }
    const { error } = await authClient.signIn.magicLink({
      email: email.trim().toLowerCase(),
      callbackURL,
      errorCallbackURL: callbackURL === "/" ? "/sign-in" : callbackURL,
    });
    setPending(false);
    if (error) {
      setState({ kind: "form", error: `${copy.toasts.syncFailed}. ${copy.toasts.retry}` });
      return;
    }
    setState({ kind: "sent", email: email.trim().toLowerCase() });
  }

  /** PLT-1: a passkey made in Settings → Security signs in without the email round trip. */
  async function withPasskey() {
    setPending(true);
    setShowLinkFailed(false);
    const { error } = await authClient.signIn.passkey();
    if (error) {
      setPending(false);
      setState({ kind: "form", passkeyFailed: true });
      return;
    }
    router.replace(callbackURL);
    router.refresh();
  }

  if (state.kind === "sent") {
    return (
      <div className={styles.sent} aria-live="polite">
        <p className="t-label">{proposed.linkSent}</p>
        <p className="t-meta">{state.email}</p>
      </div>
    );
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      {showLinkFailed ? (
        <p className={styles.error} role="alert">
          {proposed.linkExpired}.
        </p>
      ) : null}
      {state.passkeyFailed ? (
        <p className={styles.error} role="alert">
          {proposed.passkeyFailed}. {copy.toasts.retry}
        </p>
      ) : null}
      <Field label={proposed.email} htmlFor="email" error={state.onPassword ? undefined : state.error}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          autoFocus={!fixedEmail}
          required
          readOnly={Boolean(fixedEmail)}
          defaultValue={fixedEmail}
          invalid={Boolean(state.error && !state.onPassword)}
        />
      </Field>
      {fixedEmail ? null : (
        <Field label={proposed.password} htmlFor="password" error={state.onPassword ? state.error : undefined}>
          <Input id="password" name="password" type="password" autoComplete="current-password" invalid={Boolean(state.onPassword && state.error)} />
        </Field>
      )}
      <div className={styles.actions}>
        <Button onClick={() => void withPasskey()} disabled={pending || !live}>
          {proposed.passkey}
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {proposed.continue}
        </Button>
      </div>
    </form>
  );
}

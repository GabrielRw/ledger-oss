"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { copy, names, proposed } from "@/lib/copy";
import { Button, ButtonLink } from "@/ui/Button";
import { Field, Input } from "@/ui/Field";
import { Icon } from "@/ui/Icon";
import { Drawer, pageStyles as styles } from "@/ui/Page";
import { Toast } from "@/ui/Toast";
import { connectWithKey, type ConnectState, type ScopeLine } from "./actions";

type Provider = "stripe" | "revenuecat";

type Props = {
  closeHref: string;
  /** Which providers have an OAuth client set up (env); the others offer keys only. */
  oauth: Record<Provider, boolean>;
  initial?: Provider;
  /** A provider sign-in that came back without a connection (reason code from the callback). */
  failed?: string | null;
};

/**
 * UF-02 / UF-04: Connect Stripe or Connect RevenueCat through the provider's
 * consent screen; UF-03 / UF-05: or paste a read-only key, see the scopes
 * checked, Save.
 */
export function ConnectDrawer({ closeHref, oauth, initial = "stripe", failed = null }: Props) {
  const router = useRouter();
  const [provider, setProvider] = useState<Provider>(initial);
  const [state, action, pending] = useActionState<ConnectState, FormData>(connectWithKey, {});
  const [toasts, setToasts] = useState(0);

  useEffect(() => {
    if (state.saved) {
      setToasts((n) => n + 1);
      const id = state.connectionIds?.[0];
      const t = setTimeout(() => router.push(id ? `/settings/sources?connection=${id}` : "/settings/sources"), 600);
      return () => clearTimeout(t);
    }
  }, [state, router]);

  return (
    <Drawer title={copy.sources.connect} closeHref={closeHref}>
      <div className={styles.segmented} role="tablist" aria-label={copy.filters.source}>
        {(["stripe", "revenuecat"] as Provider[]).map((p) => (
          <Button key={p} variant={provider === p ? "primary" : "secondary"} role="tab" aria-selected={provider === p} onClick={() => setProvider(p)}>
            {p === "stripe" ? names.stripe : names.revenuecat}
          </Button>
        ))}
      </div>

      {oauth[provider] ? (
        <div className={styles.stack}>
          <div className={styles.actions}>
            <ButtonLink href={`/api/oauth/${provider}/start`} variant="primary" native>
              {provider === "stripe" ? copy.onboarding.connectStripe : copy.onboarding.connectRevenueCat}
            </ButtonLink>
          </div>
          {failed && failed !== "denied" && provider === initial ? (
            <p className={styles.error} role="alert">
              {`${copy.toasts.syncFailed}. ${copy.toasts.retry}`}
            </p>
          ) : null}
        </div>
      ) : null}

      <form action={action} className={styles.stack}>
        <input type="hidden" name="provider" value={provider} />
        <Field label={copy.sources.useAKey} htmlFor="key" error={errorText(state)}>
          <Input id="key" name="key" type="password" autoComplete="off" placeholder={provider === "stripe" ? "rk_live_…" : "sk_…"} required invalid={Boolean(state.error)} />
        </Field>
        {state.scopes ? <ScopeList scopes={state.scopes} /> : null}
        <div className={styles.actions}>
          <Button type="submit" variant={oauth[provider] ? "secondary" : "primary"} disabled={pending}>
            {copy.split.save}
          </Button>
        </div>
      </form>
      <Toast text={copy.toasts.connected} nonce={toasts} />
    </Drawer>
  );
}

function errorText(state: ConnectState): string | undefined {
  switch (state.error) {
    case "invalid_key":
    case "invalid":
      return proposed.keyRejected;
    case "missing_scopes":
      return undefined; // the list below says which
    case "unreachable":
      return `${copy.toasts.syncFailed}. ${copy.toasts.retry}`;
    case "forbidden":
      return proposed.keyRejected;
    default:
      return undefined;
  }
}

/** Scopes checked: one line per resource, ✓ or ✗. */
export function ScopeList({ scopes }: { scopes: ScopeLine[] }) {
  return (
    <ul className={styles.checks} aria-label={copy.sources.useAKey}>
      {scopes.map((s) => (
        <li key={s.resource} className={`${styles.check} ${s.ok ? styles.checkOk : styles.checkMissing}`}>
          <Icon name={s.ok ? "check" : "x"} size={14} />
          <span className="t-body">{s.resource}</span>
        </li>
      ))}
    </ul>
  );
}

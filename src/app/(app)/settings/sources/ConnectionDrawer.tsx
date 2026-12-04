"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import type { Project, Source, Workspace } from "@/db/schema";
import { copy, names, proposed } from "@/lib/copy";
import { EMPTY, formatDate, formatTime, type Locale } from "@/lib/format";
import type { ConnectionRow } from "@/lib/queries";
import { Badge } from "@/ui/Badge";
import { connectionBadge } from "@/ui/connections";
import { Button, ButtonLink } from "@/ui/Button";
import { CopyRow } from "@/ui/CopyButton";
import { Field, Input, Select } from "@/ui/Field";
import { DateInput } from "@/ui/DateInput";
import { Icon } from "@/ui/Icon";
import { parseIsoDay } from "@/lib/calendar";
import { Drawer, Lines, pageStyles as styles } from "@/ui/Page";
import { StepUp } from "@/ui/StepUp";
import { Toast } from "@/ui/Toast";
import { ScopeList } from "./ConnectDrawer";
import { disconnectConnection, mapSourceToProject, reconnect, saveAppleSmallBusiness, saveStripeWebhookSecret, type ConnectState } from "./actions";

type Props = {
  connection: ConnectionRow;
  workspace: Workspace;
  projects: Project[];
  closeHref: string;
  canEdit: boolean;
  /** Plain values the owner pastes into the provider; never the API key. */
  webhook: { url: string; header: string | null; hasSecret: boolean };
  /** The provider's OAuth is set up: Reconnect goes through its consent screen. */
  oauth: boolean;
  /** Back from a provider sign-in: say Connected. */
  justConnected: boolean;
  /** Back from the re-auth link: the Disconnect confirmation opens by itself. */
  confirmDisconnect: boolean;
  /** The owner has a passkey: the re-auth step can happen here. */
  passkey: boolean;
};

/** One connection: status, sources mapped to projects, webhook details, Reconnect, Disconnect. */
export function ConnectionDrawer({ connection: c, workspace, projects, closeHref, webhook, canEdit, oauth, justConnected, confirmDisconnect, passkey }: Props) {
  const locale = workspace.locale as Locale;
  const badge = connectionBadge(c.status);
  // Stopped on its own (consent gone, uninstalled in Stripe): Disconnect is how the owner says they meant it.
  const stopped = c.statusMessage !== null && (c.status === "expired" || c.status === "error");
  const [confirm, setConfirm] = useState(confirmDisconnect && canEdit && (c.live || stopped));
  const disconnectForm = useRef<HTMLFormElement>(null);
  const [reconnectOpen, setReconnectOpen] = useState(false);
  const [state, reconnectAction, pending] = useActionState<ConnectState, FormData>(reconnect, {});
  const [gone, disconnectAction, disconnecting] = useActionState<ConnectState, FormData>(disconnectConnection, {});
  const [toasts, setToasts] = useState(justConnected ? 1 : 0);
  const [goneToasts, setGoneToasts] = useState(0);
  useEffect(() => {
    if (state.saved) {
      setToasts((n) => n + 1);
      setReconnectOpen(false);
    }
  }, [state]);
  useEffect(() => {
    if (gone.saved) {
      setGoneToasts((n) => n + 1);
      setConfirm(false);
    }
  }, [gone]);

  const providerName = c.provider === "stripe" ? names.stripe : names.revenuecat;
  const lastSync = c.lastSyncedAt ? `${formatDate(c.lastSyncedAt, { locale, timeZone: workspace.timezone })} · ${formatTime(c.lastSyncedAt, { locale, timeZone: workspace.timezone })}` : EMPTY;
  const progress = c.lastRun?.status === "running" && c.lastRun.progress ? `${c.lastRun.progress.step} · ${c.lastRun.progress.done}` : null;
  const parents = c.sources.filter((s) => s.kind === "stripe_account" || s.kind === "rc_project");
  const children = c.sources.filter((s) => s.kind === "stripe_product" || s.kind === "rc_app");
  const disconnected = !c.live;

  return (
    <Drawer
      title={c.label}
      closeHref={closeHref}
      footer={
        !disconnected ? (
          <>
            <Button onClick={() => setReconnectOpen((o) => !o)}>{copy.sources.reconnect}</Button>
            <Button onClick={() => setConfirm(true)}>{copy.sources.disconnect}</Button>
          </>
        ) : (
          <>
            {stopped ? <Button onClick={() => setConfirm(true)}>{copy.sources.disconnect}</Button> : null}
            <Button variant="primary" onClick={() => setReconnectOpen((o) => !o)}>
              {copy.sources.reconnect}
            </Button>
          </>
        )
      }
    >
      <Lines
        items={[
          { key: copy.filters.source, value: providerName },
          {
            key: copy.micro.status,
            value: (
              <span className={styles.inline}>
                <Badge variant={badge.variant}>{badge.label}</Badge>
                {progress ? <span className={styles.caption}>{progress}</span> : null}
                {c.statusMessage && c.status !== "syncing" ? <span className={styles.caption}>{c.statusMessage}</span> : null}
              </span>
            ),
          },
          { key: copy.cards.updated("").trim(), value: lastSync },
        ]}
      />

      {reconnectOpen && oauth ? (
        <div className={styles.actions}>
          <ButtonLink href={`/api/oauth/${c.provider}/start?connection=${c.id}`} variant="primary" native>
            {c.provider === "stripe" ? copy.onboarding.connectStripe : copy.onboarding.connectRevenueCat}
          </ButtonLink>
        </div>
      ) : null}
      {reconnectOpen ? (
        <form action={reconnectAction} className={styles.stack}>
          <input type="hidden" name="connectionId" value={c.id} />
          <Field label={copy.sources.useAKey} htmlFor="reconnect-key" error={state.error ? proposed.keyRejected : undefined}>
            <Input id="reconnect-key" name="key" type="password" autoComplete="off" placeholder={c.provider === "stripe" ? "rk_live_…" : "sk_…"} required invalid={Boolean(state.error)} />
          </Field>
          {state.scopes ? <ScopeList scopes={state.scopes} /> : null}
          <div className={styles.actions}>
            <Button type="submit" variant={oauth ? "secondary" : "primary"} disabled={pending}>
              {copy.split.save}
            </Button>
          </div>
        </form>
      ) : null}

      <div className={styles.stack}>
        <h3 className="t-card-title">{copy.shell.projects}</h3>
        <ul className={styles.sourceList}>
          {[...parents, ...children].map((s) => (
            <SourceMapping key={s.id} source={s} nested={children.includes(s)} projects={projects} disabled={!canEdit} />
          ))}
        </ul>
      </div>

      {c.provider === "revenuecat" ? (
        // Apple's 15% rate: RevenueCat only applies it to sales it sends after it is set there.
        <form action={saveAppleSmallBusiness} className={styles.stack}>
          <input type="hidden" name="connectionId" value={c.id} />
          <Field label={copy.sources.appleSmallBusiness} htmlFor="apple-sbp">
            <DateInput id="apple-sbp" name="since" label={copy.sources.appleSmallBusiness} defaultValue={parseIsoDay(c.appleSmallBusinessSince)} locale={locale} disabled={!canEdit} />
          </Field>
          <div className={styles.actions}>
            <Button type="submit" disabled={!canEdit}>
              {copy.split.save}
            </Button>
          </div>
        </form>
      ) : null}

      <div className={styles.stack}>
        <CopyRow value={webhook.url} label="URL" />
        {c.provider === "revenuecat" && webhook.header ? <CopyRow value={webhook.header} label="Authorization" /> : null}
        {c.provider === "revenuecat" ? (
          <p className={styles.caption}>{c.webhookExternalId ? `${copy.sources.connected} · ${c.webhookExternalId}` : EMPTY}</p>
        ) : (
          <form action={saveStripeWebhookSecret} className={styles.inline}>
            <input type="hidden" name="connectionId" value={c.id} />
            <Input name="secret" type="password" autoComplete="off" placeholder={webhook.hasSecret ? "whsec_… ✓" : "whsec_…"} aria-label="whsec" />
            <Button type="submit">{copy.split.save}</Button>
          </form>
        )}
      </div>

      {confirm ? (
        <div className={styles.modalBackdrop} role="presentation" onClick={() => setConfirm(false)}>
          <div className={styles.modal} role="dialog" aria-label={copy.sources.disconnect} onClick={(e) => e.stopPropagation()}>
            <div className={styles.drawerHead}>
              <h2 className={styles.drawerTitle}>{copy.sources.disconnect}</h2>
              <button type="button" className={styles.drawerClose} aria-label={copy.a11y.close} onClick={() => setConfirm(false)}>
                <Icon name="x" size={14} />
              </button>
            </div>
            <p className="t-body">{c.label}</p>
            <form ref={disconnectForm} action={disconnectAction} className={styles.drawerFooter} hidden={Boolean(gone.linkSent)}>
              <input type="hidden" name="connectionId" value={c.id} />
              <Button type="submit" variant="primary" disabled={disconnecting}>
                {copy.sources.disconnect}
              </Button>
            </form>
            {gone.linkSent ? <StepUp passkey={passkey} onDone={() => disconnectForm.current?.requestSubmit()} /> : null}
          </div>
        </div>
      ) : null}
      <Toast text={copy.toasts.connected} nonce={toasts} />
      <Toast text={c.provider === "stripe" ? copy.toasts.stripeDisconnected : copy.toasts.revenueCatDisconnected} nonce={goneToasts} />
    </Drawer>
  );
}

/** One source → Project select; saving on change maps it and re-maps its entries. */
function SourceMapping({ source, nested, projects, disabled }: { source: Source; nested: boolean; projects: Project[]; disabled: boolean }) {
  const [saving, startSaving] = useTransition();
  // Controlled and saved from onChange, not a form action: React resets a form
  // after its action, which put the select back on its page-load value.
  const [projectId, setProjectId] = useState(source.projectId ?? "");
  return (
    <li className={styles.sourceItem}>
      <span className={`${styles.sourceName} ${nested ? styles.sourceNested : ""}`} title={source.externalId}>
        {source.name}
      </span>
      <Select
        value={projectId}
        aria-label={`${copy.filters.project} · ${source.name}`}
        disabled={disabled || saving}
        onChange={(e) => {
          const next = e.currentTarget.value;
          setProjectId(next);
          const form = new FormData();
          form.set("sourceId", source.id);
          form.set("projectId", next);
          startSaving(() => mapSourceToProject(form));
        }}
      >
        <option value="">{EMPTY}</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Select>
    </li>
  );
}

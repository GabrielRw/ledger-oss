import type { Metadata } from "next";
import { webhookUrlFor } from "@/integrations/revenuecat/sync";
import { APP_NAME, copy, names } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { env } from "@/lib/env";
import { EMPTY, formatDate, formatTime, type Locale } from "@/lib/format";
import { listConnections, listProjects, webhookHeader } from "@/lib/queries";
import { hasPasskey } from "@/lib/reauth";
import { Badge } from "@/ui/Badge";
import { ButtonLink } from "@/ui/Button";
import { PageHeader, pageStyles as styles, Table } from "@/ui/Page";
import { grantProjects } from "@/integrations/oauth/connect";
import { getGrant } from "@/integrations/oauth/grants";
import { oauthConfigured } from "@/integrations/oauth/providers";
import { ConnectDrawer } from "./ConnectDrawer";
import { PickDrawer } from "./PickDrawer";
import { connectionBadge } from "@/ui/connections";
import { ConnectionDrawer } from "./ConnectionDrawer";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.settings.sources} · ${APP_NAME}` };
}

type Search = { connect?: string; connection?: string; connected?: string; error?: string; pick?: string; disconnect?: string };

/** Settings → Sources: connections, their state, Use a key, Reconnect, Disconnect. */
export default async function SourcesSettingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { workspace, session } = await requireCurrent();
  const sp = await searchParams;
  const locale = workspace.locale as Locale;
  const [connections, projects] = await Promise.all([listConnections(workspace.id), listProjects(workspace.id)]);
  const open = sp.connection ? connections.find((c) => c.id === sp.connection) : undefined;
  // UF-04: a RevenueCat consent waiting for its projects to be picked.
  const grant = sp.pick && workspace.role === "owner" ? await getGrant(sp.pick, workspace.id) : null;
  const picking = grant?.provider === "revenuecat" ? { grantId: grant.id, projects: (await grantProjects(grant)).map((p) => ({ id: p.id, name: p.name })) } : null;

  const rows = connections.map((c) => {
    const badge = connectionBadge(c.status);
    const progress = c.lastRun?.status === "running" && c.lastRun.progress ? `${c.lastRun.progress.step} · ${c.lastRun.progress.done}` : null;
    return {
      key: c.id,
      href: `/settings/sources?connection=${c.id}`,
      cells: [
        <span key="n" className={styles.inline}>
          <span className="t-body" style={{ fontWeight: 600, color: "var(--text-title)" }}>
            {c.label}
          </span>
          <span className={styles.caption}>{c.provider === "stripe" ? names.stripe : names.revenuecat}</span>
        </span>,
        <span key="s" className={styles.inline}>
          <Badge variant={badge.variant}>{badge.label}</Badge>
          {progress ? <span className={styles.caption}>{progress}</span> : null}
        </span>,
        c.lastSyncedAt ? `${formatDate(c.lastSyncedAt, { locale, timeZone: workspace.timezone })} · ${formatTime(c.lastSyncedAt, { locale, timeZone: workspace.timezone })}` : EMPTY,
      ],
    };
  });

  return (
    <>
      <PageHeader
        title={copy.settings.sources}
        actions={
          workspace.role === "owner" ? (
            <ButtonLink href="/settings/sources?connect=1" variant="primary">
              {copy.sources.connect}
            </ButtonLink>
          ) : undefined
        }
      />
      <Table
        columns={[
          { key: "source", label: copy.revenue.source },
          { key: "status", label: copy.revenue.status },
          { key: "date", label: copy.revenue.date },
        ]}
        rows={rows}
        selectable={false}
      />
      {sp.connect ? (
        <ConnectDrawer
          closeHref="/settings/sources"
          oauth={{ stripe: oauthConfigured("stripe"), revenuecat: oauthConfigured("revenuecat") }}
          initial={sp.connect === "revenuecat" ? "revenuecat" : "stripe"}
          failed={sp.error ?? null}
        />
      ) : null}
      {picking ? <PickDrawer grantId={picking.grantId} projects={picking.projects} closeHref="/settings/sources" /> : null}
      {open ? (
        <ConnectionDrawer
          connection={open}
          workspace={workspace}
          projects={projects}
          closeHref="/settings/sources"
          canEdit={workspace.role === "owner"}
          oauth={oauthConfigured(open.provider)}
          justConnected={sp.connected === "1"}
          confirmDisconnect={sp.disconnect === "1"}
          passkey={workspace.role === "owner" ? await hasPasskey(session.user.id) : false}
          webhook={{
            url: open.provider === "stripe" ? `${env.publicWebhookUrl}/api/webhooks/stripe` : webhookUrlFor(open.id),
            header: open.provider === "revenuecat" ? await webhookHeader(open.id, workspace.id) : null,
            hasSecret: open.hasWebhookSecret,
          }}
        />
      ) : null}
    </>
  );
}

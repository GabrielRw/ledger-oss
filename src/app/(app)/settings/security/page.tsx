import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { db, schema } from "@/db";
import { APP_NAME, copy, proposed } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { EMPTY, formatDate, formatTime, type Locale } from "@/lib/format";
import { isFresh } from "@/lib/reauth";
import { PageHeader, Table } from "@/ui/Page";
import local from "../Settings.module.css";
import { PasskeyAdd, PasskeyDelete } from "./Passkeys";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.settings.security} · ${APP_NAME}` };
}

/**
 * Settings → Security: your passkeys (PLT-1), then the audit log (SPEC.md →
 * Security: rule changes, closes, reopens, payouts, connections), newest first.
 */
export default async function SecuritySettingsPage() {
  const { workspace, session } = await requireCurrent();
  const locale = workspace.locale as Locale;
  const when = (d: Date) => `${formatDate(d, { locale, timeZone: workspace.timezone })} · ${formatTime(d, { locale, timeZone: workspace.timezone })}`;
  const [passkeys, rows] = await Promise.all([
    db
      .select({ id: schema.passkey.id, name: schema.passkey.name, createdAt: schema.passkey.createdAt })
      .from(schema.passkey)
      .where(eq(schema.passkey.userId, session.user.id))
      .orderBy(desc(schema.passkey.createdAt)),
    workspace.role === "owner"
      ? db
          .select({ log: schema.auditLog, actor: schema.user.email })
          .from(schema.auditLog)
          .leftJoin(schema.user, eq(schema.auditLog.actorUserId, schema.user.id))
          .where(eq(schema.auditLog.workspaceId, workspace.id))
          .orderBy(desc(schema.auditLog.at))
          .limit(200)
      : Promise.resolve([]),
  ]);
  return (
    <>
      <PageHeader title={copy.settings.security} actions={<PasskeyAdd fresh={isFresh(session)} email={session.user.email} />} />
      <section className={local.wideColumn} aria-label={proposed.passkey}>
        <Table
          selectable={false}
          columns={[
            { key: "name", label: proposed.passkey.toUpperCase() },
            { key: "date", label: copy.revenue.date },
            { key: "action", label: "" },
          ]}
          rows={passkeys.map((p) => ({
            key: p.id,
            cells: [p.name ?? EMPTY, p.createdAt ? when(p.createdAt) : EMPTY, <PasskeyDelete key="d" id={p.id} name={p.name ?? proposed.passkey} />],
          }))}
        />
      </section>
      <section className={local.section}>
        <Table
          selectable={false}
          columns={[
            { key: "description", label: copy.revenue.description },
            { key: "source", label: copy.filters.source },
            { key: "date", label: copy.revenue.date },
          ]}
          rows={rows.map(({ log, actor }) => ({
            key: log.id,
            cells: [
              <span key="a" className="t-body">
                {log.action} · {log.target}
              </span>,
              actor ?? "",
              when(log.at),
            ],
          }))}
        />
      </section>
    </>
  );
}

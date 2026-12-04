import type { Metadata } from "next";
import { APP_NAME, copy, proposed } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { hasPasskey } from "@/lib/reauth";
import { teamOf } from "@/team/invites";
import { Badge } from "@/ui/Badge";
import { ButtonLink } from "@/ui/Button";
import { PageHeader, pageStyles as styles, Table } from "@/ui/Page";
import { AccessForm } from "../partners/AccessForm";
import local from "../Settings.module.css";
import { DeleteWorkspace } from "./DeleteWorkspace";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.settings.data} · ${APP_NAME}` };
}

/**
 * Settings → Data: the accountant's access (UF-32, read-only with exports);
 * Export everything as JSON and Delete workspace (PLT-5, UF-38).
 */
export default async function DataSettingsPage({ searchParams }: { searchParams: Promise<{ delete?: string }> }) {
  const { workspace, session } = await requireCurrent();
  const sp = await searchParams;
  const [team, passkey] = await Promise.all([teamOf(workspace.id), hasPasskey(session.user.id)]);
  const accountants = team.members.filter((m) => m.role === "accountant");
  const pending = team.pending.filter((i) => i.role === "accountant");

  return (
    <>
      <PageHeader title={copy.settings.data} />
      <section className={local.wideColumn} aria-label={proposed.accountant}>
        <Table
          selectable={false}
          columns={[
            { key: "email", label: proposed.accountant.toUpperCase() },
            { key: "status", label: copy.revenue.status },
            { key: "action", label: "" },
          ]}
          rows={[
            ...accountants.map((a) => ({
              key: a.userId,
              cells: [
                a.email,
                <Badge key="s" variant="success">
                  {copy.sources.connected}
                </Badge>,
                <AccessForm key="f" role="accountant" email={a.email} memberId={a.userId} invited={false} label={`${proposed.accountant} · ${a.email}`} />,
              ],
            })),
            ...pending.map((i) => ({
              key: i.id,
              cells: [
                i.email,
                <Badge key="s" variant="neutral">
                  {proposed.invited}
                </Badge>,
                <span key="f" className="empty" />,
              ],
            })),
          ]}
        />
        <div className={styles.stack}>
          <AccessForm role="accountant" email={null} memberId={null} invited={false} label={proposed.accountant} />
        </div>
      </section>
      {workspace.role === "owner" ? (
        <section className={local.section} aria-label={copy.settings.deleteWorkspace}>
          <div className={styles.actions}>
            <ButtonLink href="/api/workspace/export" native>
              {copy.reports.export}
            </ButtonLink>
            <DeleteWorkspace name={workspace.name} passkey={passkey} confirm={sp.delete === "1"} />
          </div>
        </section>
      ) : null}
    </>
  );
}

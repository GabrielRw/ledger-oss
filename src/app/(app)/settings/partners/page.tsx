import type { Metadata } from "next";
import { APP_NAME, copy, proposed } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { EMPTY } from "@/lib/format";
import { listPartners } from "@/partners/store";
import { teamOf } from "@/team/invites";
import { Badge } from "@/ui/Badge";
import { ButtonLink } from "@/ui/Button";
import { PageHeader, Table } from "@/ui/Page";
import { PartnerDrawer } from "./PartnerDrawer";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.settings.partners} · ${APP_NAME}` };
}

/** Settings → Partners: everyone who can share a project's profit or pay an expense for it. */
export default async function PartnersSettingsPage({ searchParams }: { searchParams: Promise<{ partner?: string }> }) {
  const { workspace } = await requireCurrent();
  const { partner } = await searchParams;
  const owner = workspace.role === "owner";
  const [partners, team] = await Promise.all([listPartners(workspace.id), teamOf(workspace.id)]);
  const open = partners.find((p) => p.id === partner);
  // UF-32: who can sign in, and who has an invite waiting.
  const accessOf = (id: string) => ({
    memberId: team.members.find((m) => m.partnerId === id && m.role === "cofounder")?.userId ?? null,
    invited: team.pending.some((i) => i.partnerId === id),
  });

  return (
    <>
      <PageHeader
        title={copy.settings.partners}
        actions={
          owner ? (
            <ButtonLink href="/settings/partners?partner=new" variant="primary" icon="plus">
              {copy.split.addPartner}
            </ButtonLink>
          ) : null
        }
      />
      <Table
        selectable={false}
        columns={[
          { key: "partner", label: copy.split.partner },
          { key: "email", label: proposed.email },
          { key: "status", label: copy.revenue.status },
        ]}
        rows={partners.map((p) => {
          const a = accessOf(p.id);
          return {
            key: p.id,
            href: owner ? `/settings/partners?partner=${p.id}` : undefined,
            cells: [
              p.name,
              p.email ?? <span className="empty">{EMPTY}</span>,
              a.memberId ? (
                <Badge key="s" variant="success">
                  {copy.sources.connected}
                </Badge>
              ) : a.invited ? (
                <Badge key="s" variant="neutral">
                  {proposed.invited}
                </Badge>
              ) : (
                <span key="s" className="empty">
                  {EMPTY}
                </span>
              ),
            ],
          };
        })}
      />
      {owner && (partner === "new" || open) ? (
        <PartnerDrawer partner={open ? { id: open.id, name: open.name, email: open.email, taxRate: open.taxRate } : null} access={open ? accessOf(open.id) : null} closeHref="/settings/partners" />
      ) : null}
    </>
  );
}

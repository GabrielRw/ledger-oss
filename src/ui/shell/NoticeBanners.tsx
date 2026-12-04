import type { Workspace } from "@/db/schema";
import { copy } from "@/lib/copy";
import type { Locale } from "@/lib/format";
import { brokenConnections, lastMonthOf, syncNotice } from "@/notify/notices";
import { monthStatuses } from "@/split/close";
import { monthShort } from "@/statements/month";
import { Banner } from "@/ui/Banner";

/**
 * UF-37 in the app, for the owner: a connection that stopped (Reconnect or
 * Retry from its drawer), and last month once the hourly check found it
 * ready to close. Both stay until fixed. What's owed is Home's Owed rail.
 */
export async function NoticeBanners({ workspace }: { workspace: Workspace }) {
  const last = lastMonthOf(workspace);
  const flagged = workspace.alertsSent.includes(`close:${last}`);
  const [broken, statuses] = await Promise.all([brokenConnections(workspace.id), flagged ? monthStatuses(workspace) : null]);
  const toClose = flagged && statuses?.get(last)?.status !== "closed";
  return (
    <>
      {broken.map((c) => {
        const { text, action } = syncNotice(c);
        return <Banner key={c.id} role="note" tone="danger" text={text} href={`/settings/sources?connection=${c.id}`} action={action} />;
      })}
      {toClose ? (
        <Banner role="note" tone="neutral" text={`${monthShort(last, workspace.locale as Locale)} · ${copy.reports.open}`} href={`/reports?month=${last}`} action={copy.reports.close} />
      ) : null}
    </>
  );
}

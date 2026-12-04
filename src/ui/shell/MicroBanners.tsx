import type { Workspace } from "@/db/schema";
import { copy } from "@/lib/copy";
import type { Locale } from "@/lib/format";
import { thresholdCaption, thresholdTitle } from "@/micro/alerts";
import { currentMicroStatus } from "@/micro/status";
import { Banner } from "@/ui/Banner";

/** Micro mode notices on every screen: a threshold at 80% or 100% (UF-42), this year's rates to confirm (UF-44). */
export async function MicroBanners({ workspace, owner }: { workspace: Workspace; owner: boolean }) {
  const current = await currentMicroStatus(workspace);
  if (!current) return null;
  const { status } = current;
  const locale = workspace.locale as Locale;
  return (
    <>
      {status.thresholds
        .filter((t) => t.level !== "ok")
        .map((t) => (
          <Banner
            key={t.kind}
            tone={t.level === "alert" ? "danger" : "warning"}
            text={`${thresholdTitle(t.kind)} · ${thresholdCaption(t, workspace.baseCurrency, locale)}`}
            href="/"
            action={copy.home.view}
          />
        ))}
      {!status.ratesConfirmed && owner ? (
        <Banner tone="neutral" text={`${copy.micro.rates} ${status.year}`} href="/settings/workspace#rates" action={copy.micro.confirm} />
      ) : null}
    </>
  );
}

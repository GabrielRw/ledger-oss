import type { Metadata } from "next";
import { day, dayIn, isoDay, noonUtc, parseIsoDay, ymd, type Day } from "@/lib/calendar";
import { APP_NAME, copy } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { EMPTY, formatDate, type Locale } from "@/lib/format";
import { workspaceLocks } from "@/lib/basis-switch";
import { CURRENCY_CHOICES, SUPPORTED_TIMEZONES } from "@/lib/workspace";
import { isThreshold, rateLabel } from "@/micro/labels";
import { MICRO_DEFAULTS, type RateRow } from "@/micro/rates";
import { isMicro, loadMicro } from "@/micro/store";
import { PageHeader } from "@/ui/Page";
import { WorkspaceForm } from "@/ui/WorkspaceForm";
import styles from "../Settings.module.css";
import { updateWorkspace } from "./actions";
import { MicroForm } from "./MicroForm";
import { RatesForm, type RateLine } from "./RatesForm";
import { requestLocale } from "@/lib/locale.server";
import { LanguageForm } from "./LanguageForm";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.settings.workspace} · ${APP_NAME}` };
}

/** The row in force today for each default kind and scope, with its valid-from day. */
function inForce(rows: readonly RateRow[], today: string): Map<string, RateRow> {
  const out = new Map<string, RateRow>();
  for (const r of rows) {
    if (r.validFrom > today) continue;
    const k = `${r.kind}:${r.scope}`;
    const best = out.get(k);
    if (!best || r.validFrom > best.validFrom) out.set(k, r);
  }
  return out;
}

/** Settings → Workspace (PLT-6): name, currency, timezone, basis; micro-entreprise Status and Rates (UF-39, UF-44). */
export default async function WorkspaceSettingsPage() {
  const { workspace } = await requireCurrent();
  const owner = workspace.role === "owner";
  const locale = workspace.locale as Locale;
  const today = dayIn(new Date(), workspace.timezone);
  const [micro, locks] = await Promise.all([isMicro(workspace) ? loadMicro(workspace) : null, workspaceLocks(workspace.id)]);

  let lines: RateLine[] = [];
  if (micro) {
    const current = inForce(micro.rows, isoDay(today));
    lines = MICRO_DEFAULTS.rows.map((d) => {
      const key = `${d.kind}:${d.scope}`;
      const row = current.get(key);
      const from = row ? parseIsoDay(row.validFrom) : null;
      return {
        key,
        label: rateLabel(d.kind, d.scope),
        value: row?.value ?? "",
        unit: isThreshold(d.kind) ? "€" : "%",
        validFrom: from === null ? EMPTY : formatDate(noonUtc(from as Day), { locale, timeZone: "UTC" }),
      };
    });
  }

  return (
    <>
      <PageHeader title={copy.settings.workspace} />
      <div className={styles.formColumn}>
        <WorkspaceForm
          action={updateWorkspace}
          currencies={CURRENCY_CHOICES}
          timezones={SUPPORTED_TIMEZONES}
          initial={{ name: workspace.name, currency: workspace.baseCurrency, timezone: workspace.timezone }}
          locked={owner ? locks : { currency: true, timezone: true }}
          submitLabel={copy.split.save}
        />
      </div>
      {owner ? (
        <div className={styles.formColumn}>
          <LanguageForm initial={locale} />
        </div>
      ) : null}
      {owner ? (
        <div className={styles.formColumn}>
          <MicroForm
            initial={{
              on: micro !== null,
              activity: workspace.activity,
              declareEvery: workspace.declareEvery,
              versementLiberatoire: workspace.versementLiberatoire,
              acreUntil: workspace.acreUntil,
              storeAmount: workspace.storeAmount,
              basis: workspace.revenueBasis,
            }}
            euro={workspace.baseCurrency === "EUR"}
            locale={locale}
          />
        </div>
      ) : null}
      {owner && micro ? (
        <div className={styles.wideColumn}>
          <RatesForm lines={lines} defaultFrom={day(ymd(today).y, 1, 1)} due={workspace.ratesConfirmedYear !== ymd(today).y} locale={locale} />
        </div>
      ) : null}
    </>
  );
}

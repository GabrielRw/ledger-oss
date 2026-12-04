"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import {
  BASE_VARIABLES,
  compareMonths,
  compile,
  FormulaError,
  MICRO_VARIABLES,
  PRESETS,
  RuleError,
  runMonths,
  type CarriedState,
  type MonthFigures,
  type MonthKey,
  type MonthResult,
  type PercentBasis,
  type ProjectSettings,
  type RuleSpec,
  type RuleVersion,
} from "@/engine";
import { copy, lazy, proposed } from "@/lib/copy";
import { EMPTY, formatMoney, type Locale } from "@/lib/format";
import { monthShort } from "@/statements/month";
import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { Field, Input, Select } from "@/ui/Field";
import { Drawer, pageStyles as styles, Table } from "@/ui/Page";
import { Segmented } from "@/ui/Segmented";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { saveRuleAction, type RuleState } from "../actions";
import local from "./Project.module.css";

type WindowMonth = { month: MonthKey; figures: MonthFigures; closed: boolean };

type Props = {
  projectId: string;
  partner: { id: string; name: string; position: number };
  settings: ProjectSettings;
  /** The last twelve months through this one, oldest first, and the state before them. */
  window: WindowMonth[];
  initial: CarriedState;
  versions: RuleVersion[];
  current: { rule: RuleSpec; effectiveFrom: MonthKey } | null;
  /** Months a new version may start in: open ones. */
  months: MonthKey[];
  thisMonth: MonthKey;
  locale: Locale;
  currency: string;
  closeHref: string;
};

const BASES: { value: PercentBasis; label: string }[] = lazy(() => ([
  { value: "profit", label: copy.home.profit },
  { value: "net", label: copy.home.netVolume },
  { value: "gross", label: copy.home.grossVolume },
]));

function errorText(code: string): string {
  if (code === "unknown_name") return proposed.formulaErrors.unknownName;
  if (code === "unknown_function") return proposed.formulaErrors.unknownFunction;
  if (code === "division_by_zero") return proposed.formulaErrors.divisionByZero;
  if (code === "negative_result") return proposed.formulaErrors.belowZero;
  return proposed.formulaErrors.invalid;
}

/** The draft rule as the engine reads it, or the error that stops it. */
function draftSpec(type: "percent" | "formula", basis: PercentBasis, percent: string, formula: string, micro: boolean): { spec: RuleSpec | null; error: FormulaError | null; percentInvalid: boolean } {
  if (type === "percent") {
    const pct = percent.trim().replace(",", ".");
    const ok = /^\d{1,3}(\.\d{1,2})?$/.test(pct) && Number(pct) <= 100;
    return { spec: ok ? { type: "percent", basis, percent: pct } : null, error: null, percentInvalid: pct !== "" && !ok };
  }
  if (formula.trim() === "") return { spec: null, error: null, percentInvalid: false };
  try {
    compile(formula, micro);
    return { spec: { type: "formula", formula: formula.trim() }, error: null, percentInvalid: false };
  } catch (e) {
    if (e instanceof FormulaError) return { spec: null, error: e, percentInvalid: false };
    throw e;
  }
}

/** UF-13 to UF-15: Percent or Formula, live preview for this month, a 12-month Test, Effective from, Save. */
export function RuleDrawer({ projectId, partner, settings, window, initial, versions, current, months, thisMonth, locale, currency, closeHref }: Props) {
  const router = useRouter();
  const [state, action, saving] = useActionState<RuleState, FormData>(saveRuleAction, {});
  const [type, setType] = useState<"percent" | "formula">(current?.rule.type ?? "percent");
  const [basis, setBasis] = useState<PercentBasis>(current?.rule.type === "percent" ? current.rule.basis : "profit");
  const [percent, setPercent] = useState(current?.rule.type === "percent" ? current.rule.percent : "");
  const [formula, setFormula] = useState(current?.rule.type === "formula" ? current.rule.formula : current ? "" : "");
  const [effectiveFrom, setEffectiveFrom] = useState<MonthKey>(months.includes(thisMonth) ? thisMonth : (months[0] ?? thisMonth));
  const [testing, setTesting] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const money = (x: bigint) => formatMoney(x, currency, locale);

  useEffect(() => {
    if (state.saved) {
      showToast(copy.toasts.saved);
      router.push(closeHref, { scroll: false });
    }
  }, [state, router, closeHref]);

  const draft = useMemo(() => draftSpec(type, basis, percent, formula, settings.micro), [type, basis, percent, formula, settings.micro]);

  // Runs the window with the draft in force from `from`: the other partners keep their versions.
  function simulate(from: MonthKey): { results: MonthResult[] | null; error: RuleError | null } {
    if (!draft.spec) return { results: null, error: null };
    const kept = versions.filter((v) => !(v.partnerId === partner.id && compareMonths(v.effectiveFrom, from) >= 0));
    const all: RuleVersion[] = [...kept, { id: "draft", partnerId: partner.id, position: partner.position, effectiveFrom: from, rule: draft.spec }];
    try {
      return { results: runMonths(settings, all, window, initial), error: null };
    } catch (e) {
      if (e instanceof RuleError) return { results: null, error: e };
      throw e;
    }
  }

  const live = useMemo(() => simulate(effectiveFrom), [draft, effectiveFrom]); // eslint-disable-line react-hooks/exhaustive-deps
  const test = useMemo(() => (testing ? simulate(window[0]?.month ?? thisMonth) : null), [testing, draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const nowResult = live.results?.[live.results.length - 1] ?? null;
  const mine = (r: MonthResult | null | undefined) => r?.partners.find((p) => p.partnerId === partner.id)?.total ?? 0n;
  const formulaError = draft.error ?? live.error?.cause ?? null;
  const serverFormula = state.formulaError ?? null;

  function insert(word: string) {
    const el = area.current;
    const at = el?.selectionStart ?? formula.length;
    const end = el?.selectionEnd ?? at;
    const before = formula.slice(0, at);
    const pad = before !== "" && !/\s$/.test(before) ? " " : "";
    const next = `${before}${pad}${word}${formula.slice(end)}`;
    setFormula(next);
    setType("formula");
    requestAnimationFrame(() => {
      el?.focus();
      const pos = before.length + pad.length + word.length;
      el?.setSelectionRange(pos, pos);
    });
  }

  const variables = settings.micro ? [...BASE_VARIABLES, ...MICRO_VARIABLES] : [...BASE_VARIABLES];

  return (
    <Drawer
      title={partner.name}
      closeHref={closeHref}
      footer={
        <>
          <Button onClick={() => setTesting(true)} disabled={!draft.spec}>
            {copy.split.test}
          </Button>
          <Button type="submit" form="rule-form" variant="primary" disabled={saving || !draft.spec}>
            {copy.split.save}
          </Button>
        </>
      }
    >
      <form id="rule-form" className={styles.stack} onSubmit={submitWith(action)} noValidate>
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="partnerId" value={partner.id} />
        <Segmented
          name="type"
          label={copy.lexicon.rule}
          value={type}
          onChange={(v) => setType(v)}
          options={[
            { value: "percent", label: copy.split.percent },
            { value: "formula", label: copy.split.formula },
          ]}
        />

        {type === "percent" ? (
          <div className={local.pair}>
            <Field label={copy.split.basis} htmlFor="rule-basis">
              <Select id="rule-basis" name="basis" value={basis} onChange={(e) => setBasis(e.currentTarget.value as PercentBasis)}>
                {BASES.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={copy.split.percent} htmlFor="rule-percent">
              <div className={local.percent}>
                <Input
                  id="rule-percent"
                  name="percent"
                  inputMode="decimal"
                  autoComplete="off"
                  value={percent}
                  onChange={(e) => setPercent(e.currentTarget.value)}
                  invalid={draft.percentInvalid || state.error === "percent"}
                  aria-invalid={draft.percentInvalid || state.error === "percent" || undefined}
                />
                <span className="t-body" aria-hidden="true">
                  %
                </span>
              </div>
            </Field>
          </div>
        ) : (
          <div className={styles.stack}>
            <Field label={copy.split.formula} htmlFor="rule-formula" error={formulaError || serverFormula ? errorText(formulaError?.code ?? serverFormula?.code ?? "") : undefined}>
              <textarea
                id="rule-formula"
                ref={area}
                name="formula"
                rows={2}
                maxLength={500}
                spellCheck={false}
                autoComplete="off"
                className={`${local.formula} ${formulaError ? local.formulaInvalid : ""}`}
                value={formula}
                onChange={(e) => setFormula(e.currentTarget.value)}
                aria-invalid={Boolean(formulaError) || undefined}
              />
            </Field>
            <div className={local.chips} role="group" aria-label={copy.split.formula}>
              {variables.map((v) => (
                <button key={v} type="button" className={local.chip} onClick={() => insert(v)}>
                  {v}
                </button>
              ))}
            </div>
            <Select aria-label={copy.lexicon.rule} value="" onChange={(e) => e.currentTarget.value && setFormula(e.currentTarget.value)}>
              <option value="">{EMPTY}</option>
              {PRESETS.map((p) => (
                <option key={p.key} value={p.formula}>
                  {copy.presets[p.key]}
                </option>
              ))}
            </Select>
          </div>
        )}

        <Field label={copy.split.effectiveFrom} htmlFor="rule-from">
          <Select id="rule-from" name="effectiveFrom" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.currentTarget.value)} invalid={state.error === "closed" || state.error === "month"}>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthShort(m, locale)}
              </option>
            ))}
          </Select>
        </Field>

        <div className={local.preview} aria-live="polite">
          <span className={local.previewLabel}>{copy.split.thisMonth}</span>
          <span className={local.previewValue}>{draft.spec && nowResult ? money(mine(nowResult)) : EMPTY}</span>
          {nowResult?.over ? <Badge variant="danger">{copy.split.over}</Badge> : null}
        </div>
      </form>

      {test ? (
        <Table
          selectable={false}
          columns={[
            { key: "period", label: copy.payouts.period },
            { key: "profit", label: copy.projects.profit },
            { key: "partner", label: partner.name },
            { key: "over", label: "" },
          ]}
          rows={(test.results ?? []).map((r) => ({
            key: r.month,
            cells: [monthShort(r.month, locale), money(r.profit), money(mine(r)), r.over ? <Badge key="o" variant="danger">{copy.split.over}</Badge> : ""],
          }))}
        />
      ) : null}
    </Drawer>
  );
}

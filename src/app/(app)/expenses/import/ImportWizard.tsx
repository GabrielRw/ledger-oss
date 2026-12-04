"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { guessColumns, hasHeader, detectDateOrder, detectDecimalMark, matchRule, readRows, ruleMatchFor, type BankRow, type ColumnMap, type DateOrder, type DecimalMark, type VendorRule } from "@/lib/bank";
import { noonUtc, type Day } from "@/lib/calendar";
import { copy, lazy, proposed } from "@/lib/copy";
import { parseCsv } from "@/lib/csv";
import { EMPTY, formatDate, formatMoney, type Locale } from "@/lib/format";
import { MAX_IMPORT_ROWS, toWire, type ImportRow } from "@/lib/import-rows";
import { Button } from "@/ui/Button";
import { Field, Input, Select, sentence } from "@/ui/Field";
import { Amount, checkboxClass, PageHeader, Table, type Column } from "@/ui/Page";
import { checkImport, importAction, type ImportState } from "../actions";
import local from "../Expenses.module.css";

type Props = {
  workspace: { baseCurrency: string; locale: Locale };
  projects: { id: string; name: string }[];
  rules: VendorRule[];
  currencies: readonly string[];
};

type Parsed = { name: string; labels: string[]; body: string[][]; guess: ColumnMap; order: DateOrder; mark: DecimalMark };

/** A row's choices in the preview. */
type Choice = { include: boolean; target: string; category: string; always: boolean };

const ORDERS: { value: DateOrder; label: string }[] = lazy(() => {
  const { d, m, y } = copy.dateParts;
  return [
    { value: "YMD", label: `${y} / ${m} / ${d}` },
    { value: "DMY", label: `${d} / ${m} / ${y}` },
    { value: "MDY", label: `${m} / ${d} / ${y}` },
  ];
});
const MARKS: { value: DecimalMark; label: string }[] = [
  { value: ".", label: "1,234.56" },
  { value: ",", label: "1 234,56" },
];

/** UTF-8 first; French bank exports are often Windows-1252. */
async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function parseFile(name: string, text: string, locale: Locale): Parsed | null {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  if (rows.length === 0) return null;
  const header = hasHeader(rows, locale);
  const body = (header ? rows.slice(1) : rows).slice(0, MAX_IMPORT_ROWS);
  const width = Math.max(...rows.map((r) => r.length));
  const first = rows[0] ?? [];
  const labels = Array.from({ length: width }, (_, i) => {
    const text = (header ? first[i] : body[0]?.[i])?.trim() ?? "";
    return text === "" ? `#${i + 1}` : text.slice(0, 32);
  });
  const guess = guessColumns(header ? first : labels, body, locale);
  const dates = guess.date === null ? [] : body.slice(0, 50).map((r) => r[guess.date as number] ?? "");
  const amountCols = [guess.amount, guess.debit, guess.credit].filter((c): c is number => c !== null);
  const amounts = body.slice(0, 50).flatMap((r) => amountCols.map((c) => r[c] ?? ""));
  const mark = detectDecimalMark(amounts);
  return {
    name,
    labels,
    body,
    guess,
    order: detectDateOrder(dates, locale, mark) ?? (mark === "," || locale === "fr-FR" ? "DMY" : "MDY"),
    mark,
  };
}

/** The Amount select: one signed column, the same read the other way round, or a debit − credit pair. */
function amountChoices(p: Parsed): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  if (p.guess.debit !== null && p.guess.credit !== null) out.push({ value: `pair:${p.guess.debit}:${p.guess.credit}`, label: `${p.labels[p.guess.debit]} − ${p.labels[p.guess.credit]}` });
  p.labels.forEach((l, i) => out.push({ value: `col:${i}`, label: l }));
  p.labels.forEach((l, i) => out.push({ value: `neg:${i}`, label: `−${l}` }));
  return out;
}

function initialAmount(p: Parsed): string {
  if (p.guess.debit !== null && p.guess.credit !== null) return `pair:${p.guess.debit}:${p.guess.credit}`;
  if (p.guess.amount !== null) return `col:${p.guess.amount}`;
  if (p.guess.debit !== null) return `neg:${p.guess.debit}`;
  return "col:0";
}

const col = (v: string) => (v === "" ? null : Number(v));

/** UF-24: upload a bank CSV → map columns → preview with rules → Import. Parsing runs here; the server checks again. */
export function ImportWizard({ workspace, projects, rules, currencies }: Props) {
  const router = useRouter();
  const locale = workspace.locale;
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [invalidFile, setInvalidFile] = useState(false);
  const [currency, setCurrency] = useState(workspace.baseCurrency);
  const [dateCol, setDateCol] = useState("");
  const [order, setOrder] = useState<DateOrder>("YMD");
  const [amount, setAmount] = useState("col:0");
  const [mark, setMark] = useState<DecimalMark>(".");
  const [vendorCol, setVendorCol] = useState("");
  const [descriptionCol, setDescriptionCol] = useState("");
  const [choices, setChoices] = useState<Map<number, Choice>>(new Map());
  const [imported, setImported] = useState<Set<number>>(new Set());
  const [locked, setLocked] = useState<Set<number>>(new Set());
  const [checking, startChecking] = useTransition();
  const [state, action, importing] = useActionState<ImportState, FormData>(importAction, {});

  async function onFile(file: File | undefined) {
    setParsed(null);
    setInvalidFile(false);
    if (!file) return;
    const p = parseFile(file.name, await readText(file), locale);
    if (!p) {
      setInvalidFile(true);
      return;
    }
    setParsed(p);
    setDateCol(p.guess.date === null ? "" : String(p.guess.date));
    setOrder(p.order);
    setAmount(initialAmount(p));
    setMark(p.mark);
    setVendorCol(p.guess.vendor === null ? "" : String(p.guess.vendor));
    setDescriptionCol(p.guess.description === null ? "" : String(p.guess.description));
    setChoices(new Map());
  }

  const rows: BankRow[] = useMemo(() => {
    if (!parsed) return [];
    const [kind, a, b] = amount.split(":");
    const map: ColumnMap = {
      date: col(dateCol),
      amount: kind === "pair" ? null : Number(a),
      debit: kind === "pair" ? Number(a) : null,
      credit: kind === "pair" ? Number(b) : null,
      vendor: col(vendorCol),
      description: col(descriptionCol),
    };
    return readRows(parsed.body, { map, dateOrder: order, mark, currency, flip: kind === "neg" });
  }, [parsed, dateCol, order, amount, mark, vendorCol, descriptionCol, currency]);

  // A row can come in once it has a date, an amount and a vendor, and its month isn't closed.
  const readable = (r: BankRow) => r.date !== null && r.amount !== null && r.amount !== 0n && r.vendor !== "";
  const valid = (r: BankRow) => readable(r) && !locked.has(r.index);

  // What an earlier import already added: unchecked and dimmed.
  useEffect(() => {
    const candidates = rows.filter(readable);
    if (candidates.length === 0) {
      setImported(new Set());
      setLocked(new Set());
      return;
    }
    const wire = candidates.map((r) => toWire({ date: r.date as Day, amount: r.amount as bigint, vendor: r.vendor, description: r.description, occurrence: r.occurrence, target: "", category: null, always: false }));
    const t = setTimeout(() => {
      startChecking(async () => {
        const statuses = await checkImport(currency, JSON.stringify(wire));
        setImported(new Set(statuses ? candidates.filter((_, i) => statuses[i] === "imported").map((r) => r.index) : []));
        setLocked(new Set(statuses ? candidates.filter((_, i) => statuses[i] === "closed").map((r) => r.index) : []));
      });
    }, 250);
    return () => clearTimeout(t);
  }, [rows, currency]);

  function choiceIn(map: ReadonlyMap<number, Choice>, r: BankRow): Choice {
    const set = map.get(r.index);
    if (set) return set;
    const rule = matchRule(r.vendor, rules);
    return {
      include: valid(r) && r.outflow && !imported.has(r.index),
      target: rule ? (rule.projectId ?? (rule.shared ? "shared" : "")) : "",
      category: rule?.category ?? "",
      always: false,
    };
  }
  const choiceOf = (r: BankRow) => choiceIn(choices, r);

  function update(r: BankRow, change: Partial<Choice>) {
    setChoices((prev) => {
      const next = new Map(prev);
      const merged = { ...choiceIn(prev, r), ...change };
      next.set(r.index, merged);
      // Always: the same vendor's other rows follow this one.
      if (merged.always) {
        const key = ruleMatchFor(r.vendor);
        for (const other of rows) {
          if (other.index !== r.index && ruleMatchFor(other.vendor) === key) next.set(other.index, { ...choiceIn(prev, other), target: merged.target, category: merged.category });
        }
      }
      return next;
    });
  }

  function includeAll(on: boolean) {
    setChoices((prev) => {
      const next = new Map(prev);
      for (const r of rows) if (valid(r)) next.set(r.index, { ...choiceIn(prev, r), include: on });
      return next;
    });
  }

  useEffect(() => {
    if (state.added !== undefined) router.push("/expenses");
  }, [state, router]);

  const included = rows.filter((r) => valid(r) && choiceOf(r).include);
  const payload: ImportRow[] = included.map((r) => {
    const c = choiceOf(r);
    return { date: r.date as Day, amount: r.amount as bigint, vendor: r.vendor, description: r.description, occurrence: r.occurrence, target: c.target, category: c.category.trim() || null, always: c.always };
  });
  const allOn = rows.length > 0 && rows.filter(valid).every((r) => choiceOf(r).include);

  const columns: Column[] = [
    { key: "amount", label: copy.revenue.amount },
    { key: "vendor", label: copy.expenses.vendor },
    { key: "date", label: copy.revenue.date },
    { key: "project", label: copy.revenue.project },
    { key: "category", label: copy.expenses.category },
    { key: "always", label: copy.revenue.always },
  ];

  const options = parsed?.labels.map((l, i) => (
    <option key={i} value={String(i)}>
      {l}
    </option>
  ));

  return (
    <>
      <PageHeader
        title={copy.expenses.import}
        actions={
          <form action={action}>
            <input type="hidden" name="currency" value={currency} />
            <input type="hidden" name="rows" value={JSON.stringify(payload.map(toWire))} />
            <Button type="submit" variant="primary" disabled={payload.length === 0 || importing || checking}>
              {copy.expenses.import}
            </Button>
          </form>
        }
      />

      <div className={local.mapping}>
        <Field label={proposed.csv} htmlFor="import-file">
          <input
            id="import-file"
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            className={`t-body ${local.file} ${invalidFile || state.error === "invalid" ? local.fileInvalid : ""}`}
            aria-invalid={invalidFile || undefined}
            onChange={(e) => void onFile(e.currentTarget.files?.[0])}
          />
        </Field>
        <Field label={proposed.currency} htmlFor="import-currency">
          <Select id="import-currency" value={currency} onChange={(e) => setCurrency(e.currentTarget.value)} invalid={state.error === "currency"}>
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {parsed ? (
        <>
          <div className={local.mapping}>
            <Field label={sentence(copy.revenue.date)} htmlFor="map-date">
              <div className={local.controls}>
                <Select id="map-date" value={dateCol} onChange={(e) => setDateCol(e.currentTarget.value)}>
                  <option value="">{EMPTY}</option>
                  {options}
                </Select>
                <Select aria-label={`${sentence(copy.revenue.date)} ${ORDERS.find((o) => o.value === order)?.label ?? ""}`} value={order} onChange={(e) => setOrder(e.currentTarget.value as DateOrder)}>
                  {ORDERS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </div>
            </Field>
            <Field label={sentence(copy.revenue.amount)} htmlFor="map-amount">
              <div className={local.controls}>
                <Select id="map-amount" value={amount} onChange={(e) => setAmount(e.currentTarget.value)}>
                  {amountChoices(parsed).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
                <Select aria-label={`${sentence(copy.revenue.amount)} ${mark === "." ? MARKS[0]?.label : MARKS[1]?.label}`} value={mark} onChange={(e) => setMark(e.currentTarget.value as DecimalMark)}>
                  {MARKS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </div>
            </Field>
            <Field label={sentence(copy.expenses.vendor)} htmlFor="map-vendor">
              <Select id="map-vendor" value={vendorCol} onChange={(e) => setVendorCol(e.currentTarget.value)}>
                <option value="">{EMPTY}</option>
                {options}
              </Select>
            </Field>
            <Field label={sentence(copy.revenue.description)} htmlFor="map-description">
              <Select id="map-description" value={descriptionCol} onChange={(e) => setDescriptionCol(e.currentTarget.value)}>
                <option value="">{EMPTY}</option>
                {options}
              </Select>
            </Field>
          </div>

          <Table
            columns={columns}
            headLead={
              <input
                type="checkbox"
                className={checkboxClass}
                aria-label={copy.a11y.selectAll}
                checked={allOn}
                onChange={() => includeAll(!allOn)}
              />
            }
            rows={rows.map((r) => {
              const c = choiceOf(r);
              const ok = valid(r);
              return {
                key: String(r.index),
                lead: <input type="checkbox" className={checkboxClass} aria-label={copy.a11y.selectRow} checked={ok && c.include} disabled={!ok} onChange={() => update(r, { include: !c.include })} />,
                cells: [
                  r.amount !== null ? <Amount key="a" value={formatMoney(r.amount, currency, locale)} code={currency !== workspace.baseCurrency ? currency : null} /> : <span className="empty">{EMPTY}</span>,
                  <span key="v" title={r.description || undefined} className={imported.has(r.index) || locked.has(r.index) ? "empty" : undefined}>
                    {r.vendor || EMPTY}
                  </span>,
                  r.date !== null ? formatDate(noonUtc(r.date), { locale, timeZone: "UTC" }) : <span className="empty">{EMPTY}</span>,
                  <Select key="p" className={local.cellSelect} aria-label={`${copy.filters.project} · ${r.vendor}`} value={c.target} disabled={!ok} onChange={(e) => update(r, { target: e.currentTarget.value })}>
                    <option value="">{copy.expenses.unassigned}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    <option value="shared">{copy.expenses.shared}</option>
                  </Select>,
                  <Input key="c" className={local.cellInput} aria-label={`${sentence(copy.expenses.category)} · ${r.vendor}`} value={c.category} disabled={!ok} onChange={(e) => update(r, { category: e.currentTarget.value })} />,
                  <input key="al" type="checkbox" className={checkboxClass} aria-label={`${copy.revenue.always} · ${r.vendor}`} checked={c.always} disabled={!ok} onChange={() => update(r, { always: !c.always })} />,
                ],
              };
            })}
          />
        </>
      ) : null}
    </>
  );
}

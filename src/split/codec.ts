import type { CarriedState, MonthFigures, MonthResult, PartnerAllocation } from "@/engine";

/**
 * Month figures, engine results and carried state as JSON (jsonb): every
 * bigint as a decimal string, so a closed month reads back to the cent.
 */

type Json = Record<string, unknown>;

const s = (x: bigint) => x.toString();
const b = (x: unknown): bigint => (typeof x === "string" || typeof x === "number" || typeof x === "bigint" ? BigInt(x) : 0n);

function record(o: Readonly<Record<string, bigint>> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, s(v)]));
}
function unrecord(o: unknown): Record<string, bigint> {
  if (typeof o !== "object" || o === null) return {};
  return Object.fromEntries(Object.entries(o as Record<string, unknown>).map(([k, v]) => [k, b(v)]));
}

export function encodeFigures(f: MonthFigures): Json {
  return {
    gross: s(f.gross),
    refunds: s(f.refunds),
    fees: s(f.fees),
    taxes: s(f.taxes),
    expenses: s(f.expenses),
    shared: s(f.shared),
    mrr: s(f.mrr),
    ...(f.received !== undefined ? { received: s(f.received) } : {}),
    ...(f.contributions !== undefined ? { contributions: s(f.contributions) } : {}),
    paidByPartner: record(f.paidByPartner),
  };
}

export function decodeFigures(o: unknown): MonthFigures {
  const j = (o ?? {}) as Json;
  return {
    gross: b(j.gross),
    refunds: b(j.refunds),
    fees: b(j.fees),
    taxes: b(j.taxes),
    expenses: b(j.expenses),
    shared: b(j.shared),
    mrr: b(j.mrr),
    ...(j.received !== undefined ? { received: b(j.received) } : {}),
    ...(j.contributions !== undefined ? { contributions: b(j.contributions) } : {}),
    paidByPartner: unrecord(j.paidByPartner),
  };
}

export function encodeState(st: CarriedState): Json {
  return { carriedLoss: s(st.carriedLoss), carriedShortfall: s(st.carriedShortfall), owedReimbursements: record(st.owedReimbursements), lifetimeProfit: s(st.lifetimeProfit), ytdProfit: s(st.ytdProfit), ytdYear: st.ytdYear };
}

export function decodeState(o: unknown): CarriedState {
  const j = (o ?? {}) as Json;
  return {
    carriedLoss: b(j.carriedLoss),
    carriedShortfall: b(j.carriedShortfall),
    owedReimbursements: unrecord(j.owedReimbursements),
    lifetimeProfit: b(j.lifetimeProfit),
    ytdProfit: b(j.ytdProfit),
    ytdYear: typeof j.ytdYear === "number" ? j.ytdYear : null,
  };
}

function encodePartner(p: PartnerAllocation): Json {
  return { partnerId: p.partnerId, ruleVersionId: p.ruleVersionId, formula: p.formula, share: s(p.share), reimbursement: s(p.reimbursement), total: s(p.total) };
}

function decodePartner(o: unknown): PartnerAllocation {
  const j = (o ?? {}) as Json;
  return { partnerId: String(j.partnerId), ruleVersionId: String(j.ruleVersionId ?? ""), formula: String(j.formula ?? ""), share: b(j.share), reimbursement: b(j.reimbursement), total: b(j.total) };
}

/** The result without its state (stored on its own). */
export function encodeResult(r: MonthResult): Json {
  return {
    month: r.month,
    monthNumber: r.monthNumber,
    net: s(r.net),
    profit: s(r.profit),
    partnerPaid: s(r.partnerPaid),
    reimbursed: s(r.reimbursed),
    lossOffset: s(r.lossOffset),
    distributable: s(r.distributable),
    available: s(r.available),
    owner: s(r.owner),
    over: r.over,
    partners: r.partners.map(encodePartner),
  };
}

export function decodeResult(o: unknown, state: CarriedState): MonthResult {
  const j = (o ?? {}) as Json;
  return {
    month: String(j.month),
    monthNumber: typeof j.monthNumber === "number" ? j.monthNumber : 0,
    net: b(j.net),
    profit: b(j.profit),
    partnerPaid: b(j.partnerPaid),
    reimbursed: b(j.reimbursed),
    lossOffset: b(j.lossOffset),
    distributable: b(j.distributable),
    available: b(j.available),
    owner: b(j.owner),
    over: j.over === true,
    partners: Array.isArray(j.partners) ? j.partners.map(decodePartner) : [],
    state,
  };
}

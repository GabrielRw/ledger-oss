import { copy, lazy } from "@/lib/copy";
import type { Column } from "./Page";

/** Table columns from SPEC.md → Screens, labelled with the Copy deck's headers. */

export const TRANSACTION_COLUMNS: Column[] = lazy(() => ([
  { key: "amount", label: copy.revenue.amount },
  { key: "status", label: copy.revenue.status },
  { key: "project", label: copy.revenue.project },
  { key: "source", label: copy.revenue.source },
  { key: "description", label: copy.revenue.description },
  { key: "date", label: copy.revenue.date },
]));

export const EXPENSE_COLUMNS: Column[] = lazy(() => ([
  { key: "amount", label: copy.revenue.amount },
  { key: "category", label: copy.expenses.category },
  { key: "project", label: copy.revenue.project },
  { key: "paidBy", label: copy.expenses.paidBy },
  { key: "vendor", label: copy.expenses.vendor },
  { key: "date", label: copy.revenue.date },
]));

export const PROJECT_COLUMNS: Column[] = lazy(() => ([
  { key: "name", label: copy.projects.name },
  { key: "mrr", label: copy.cards.mrr },
  { key: "net", label: copy.projects.net },
  { key: "profit", label: copy.projects.profit },
  { key: "split", label: copy.projects.split },
]));

export const PAYOUT_COLUMNS: Column[] = lazy(() => ([
  { key: "partner", label: copy.split.partner },
  { key: "amount", label: copy.revenue.amount },
  { key: "period", label: copy.payouts.period },
  { key: "project", label: copy.revenue.project },
  { key: "status", label: copy.revenue.status },
  { key: "date", label: copy.revenue.date },
]));

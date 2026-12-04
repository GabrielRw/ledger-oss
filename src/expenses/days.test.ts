import { describe, expect, it } from "vitest";
import { day } from "@/lib/calendar";
import { zero } from "@/lib/metrics";
import { allocationsFor, totalsByDay, withExpenseDays, withExpenseMinutes, type ExpenseFact, type MonthContext } from "./days";

const HABIT = "00000000-0000-4000-8000-000000000001";
const FOCUS = "00000000-0000-4000-8000-000000000002";
const SAM = "00000000-0000-4000-8000-0000000000aa";

const fact = (over: Partial<ExpenseFact>): ExpenseFact => ({
  id: "e1",
  projectId: null,
  shared: false,
  allocation: null,
  allocationCustom: null,
  amountBase: 10_000n,
  date: "2025-10-06",
  paidByPartnerId: null,
  ...over,
});

// October: Habit earned $300, Focus $100. September: Focus wasn't started.
const contexts: MonthContext = new Map([
  ["2025-10", [{ id: HABIT, active: true, net: 30_000n }, { id: FOCUS, active: true, net: 10_000n }]],
  ["2025-09", [{ id: HABIT, active: true, net: 5_000n }, { id: FOCUS, active: false, net: 0n }]],
]);

describe("shared expenses by project (UF-25)", () => {
  it("allocate each mode for the expense's own month", () => {
    const rows = [
      fact({ id: "even", shared: true, allocation: "even" }),
      fact({ id: "rev", shared: true, allocation: "by_revenue" }),
      fact({ id: "custom", shared: true, allocation: "custom", allocationCustom: { [HABIT]: "70", [FOCUS]: "30" } }),
      fact({ id: "owner", shared: true, allocation: "owner_pays" }),
      fact({ id: "sept", shared: true, allocation: "even", date: "2025-09-15" }),
      fact({ id: "default", shared: true, allocation: null }),
    ];
    const parts = allocationsFor(rows, contexts, "by_revenue");
    expect(Object.fromEntries(parts.get("even") ?? [])).toEqual({ [HABIT]: 5_000n, [FOCUS]: 5_000n });
    expect(Object.fromEntries(parts.get("rev") ?? [])).toEqual({ [HABIT]: 7_500n, [FOCUS]: 2_500n });
    expect(Object.fromEntries(parts.get("custom") ?? [])).toEqual({ [HABIT]: 7_000n, [FOCUS]: 3_000n });
    expect(parts.get("owner")?.size).toBe(0);
    expect(Object.fromEntries(parts.get("sept") ?? [])).toEqual({ [HABIT]: 10_000n }); // only Habit was active
    expect(Object.fromEntries(parts.get("default") ?? [])).toEqual({ [HABIT]: 7_500n, [FOCUS]: 2_500n }); // workspace default
  });

  it("give one project its own expenses and its slice of shared ones, partner-paid parts included", () => {
    const rows = [
      fact({ id: "own", projectId: HABIT, amountBase: 4_900n, paidByPartnerId: SAM }),
      fact({ id: "other", projectId: FOCUS, amountBase: 1_000n }),
      fact({ id: "shared", shared: true, allocation: "even", amountBase: 10_001n, paidByPartnerId: SAM }),
      fact({ id: "unassigned", amountBase: 700n }),
    ];
    const habit = totalsByDay(rows, contexts, "even", HABIT).get(day(2025, 10, 6));
    expect(habit?.expenses).toBe(4_900n);
    expect(habit?.shared).toBe(5_001n); // the odd cent goes to the first project
    expect(habit?.paidByPartner.get(SAM)).toBe(9_901n);
    const focus = totalsByDay(rows, contexts, "even", FOCUS).get(day(2025, 10, 6));
    expect([focus?.expenses, focus?.shared]).toEqual([1_000n, 5_000n]);
  });

  it("count everything once across all projects: project costs, then shared and unassigned", () => {
    const rows = [fact({ projectId: HABIT, amountBase: 4_900n }), fact({ id: "s", shared: true, allocation: "owner_pays" }), fact({ id: "u", amountBase: 700n })];
    const all = totalsByDay(rows, contexts, "even", null).get(day(2025, 10, 6));
    expect([all?.expenses, all?.shared]).toEqual([4_900n, 10_700n]);
  });
});

describe("expenses on Home", () => {
  it("add into the day's totals and into minute series at midnight", () => {
    const d = day(2025, 10, 6);
    const days = new Map([[d, { expenses: 4_900n, shared: 100n, paidByPartner: new Map() }]]);
    const daily = withExpenseDays(new Map([[d, { ...zero(), net: 10_000n }]]), days);
    expect(daily.get(d)).toMatchObject({ net: 10_000n, expenses: 4_900n, shared: 100n });
    const minutes = withExpenseMinutes(new Map([[600, { ...zero(), net: 10_000n }]]), days.get(d));
    expect(minutes?.get(0)).toMatchObject({ expenses: 4_900n, shared: 100n });
    expect(minutes?.get(600)?.net).toBe(10_000n);
    expect(withExpenseMinutes(null, days.get(d))).toBeNull();
  });
});

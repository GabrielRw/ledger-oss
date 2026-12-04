import { fr, frNames, frProposed } from "./copy.fr";
import type { Locale } from "./format";

/**
 * Every string the UI may show, copied from DESIGN.md §8 "Copy deck".
 * Components import from here, never from literals, so a word that isn't in
 * the deck can't reach the screen. `copy.test.ts` checks each string against
 * DESIGN.md. Words the deck doesn't have yet live in `proposed` below.
 *
 * Two languages: `en` here, `fr` in copy.fr.ts, key for key. `copy`,
 * `proposed` and `names` read the language of whoever the app is rendering
 * for (localeOf below); a client component reads them from useCopy()
 * (src/ui/CopyProvider.tsx) so concurrent renders can't mix languages.
 */

export type { Locale };
export const LOCALES: readonly Locale[] = ["en-US", "fr-FR"];

/** The language words are drawn in, as each layer of the app knows it (see setLocaleResolver). */
let resolveLocale: () => Locale = () => "en-US";

/** The server sets this once per request (src/lib/current.ts); the browser to the provider's locale. */
export function setLocaleResolver(fn: () => Locale): void {
  resolveLocale = fn;
}

export function currentLocale(): Locale {
  return resolveLocale();
}

/** Strings become `string`, functions keep their parameters: the shape a translation must have. */
type Widen<T> = T extends string ? string : T extends (...args: infer A) => string ? (...args: A) => string : { [K in keyof T]: Widen<T[K]> };

export const en = {
  shell: {
    home: "Home",
    revenue: "Revenue",
    expenses: "Expenses",
    projects: "Projects",
    payouts: "Payouts",
    reports: "Reports",
    search: "Search",
    settings: "Settings",
    signOut: "Sign out",
  },
  home: {
    today: "Today",
    grossVolume: "Gross volume",
    netVolume: "Net volume",
    profit: "Profit",
    yesterday: "Yesterday",
    sameDayLastWeek: "Same day last week",
    owed: "Owed",
    partners: (n: number) => `${n} partners`,
    payouts: "Payouts",
    view: "View",
    syncing: "Syncing",
    yourOverview: "Your overview",
  },
  filters: {
    dateRange: "Date range",
    daily: "Daily",
    weekly: "Weekly",
    monthly: "Monthly",
    compare: "Compare",
    previousPeriod: "Previous period",
    previousYear: "Previous year",
    project: "Project",
    source: "Source",
    all: "All",
  },
  cards: {
    expenses: "Expenses",
    add: "Add",
    edit: "Edit",
    done: "Done",
    explore: "Explore",
    viewMore: "View more",
    updated: (time: string) => `Updated ${time}`,
    previousPeriod: (value: string) => `${value} previous period`,
    yourTake: "Your take",
    mrr: "MRR",
    newCustomers: "New customers",
    refunds: "Refunds",
    fees: "Fees",
    partnerShare: "Partner share",
    toPay: (partner: string) => `To pay ${partner}`,
    keeps: (partner: string) => `${partner} keeps`,
  },
  datePicker: {
    today: "Today",
    last7Days: "Last 7 days",
    last4Weeks: "Last 4 weeks",
    last6Months: "Last 6 months",
    last12Months: "Last 12 months",
    monthToDate: "Month to date",
    quarterToDate: "Quarter to date",
    yearToDate: "Year to date",
    allTime: "All time",
    start: "Start",
    end: "End",
    clear: "Clear",
    apply: "Apply",
  },
  revenue: {
    transactions: "Transactions",
    subscriptions: "Subscriptions",
    unmapped: "Unmapped",
    succeeded: "Succeeded",
    refunded: "Refunded",
    disputed: "Disputed",
    failed: "Failed", // §6 Status badge
    all: "All",
    amount: "AMOUNT",
    status: "STATUS",
    project: "PROJECT",
    source: "SOURCE",
    description: "DESCRIPTION",
    date: "DATE",
    assign: "Assign",
    always: "Always",
  },
  expenses: {
    recurring: "Recurring",
    rules: "Rules",
    import: "Import",
    shared: "Shared",
    unassigned: "Unassigned",
    category: "CATEGORY",
    paidBy: "PAID BY",
    vendor: "VENDOR",
    repeat: "Repeat",
    amortize: "Amortize",
    receipt: "Receipt",
    even: "Even",
    byRevenue: "By revenue",
    custom: "Custom",
    ownerPays: "Owner pays",
  },
  projects: {
    new: "New",
    name: "NAME",
    net: "NET",
    profit: "PROFIT",
    split: "SPLIT",
    overview: "Overview",
    splitTab: "Split",
    settings: "Settings",
    archive: "Archive",
  },
  split: {
    partner: "PARTNER",
    rule: "RULE",
    thisMonthHeader: "THIS MONTH",
    owed: "OWED",
    period: "PERIOD",
    gross: "GROSS",
    net: "NET",
    profit: "PROFIT",
    urssafYou: "URSSAF (YOU)",
    youKeep: "YOU KEEP",
    made: (project: string) => `What ${project} made`,
    whereProfitGoes: "Where the profit goes",
    customersPaid: "Customers paid",
    youReceive: "You receive (net)",
    paidByPartners: "Expenses paid by partners",
    shareOf: (partner: string, rule: string) => `${partner}, ${rule}`,
    percentOf: (percent: string, basis: string) => `${percent}% of ${basis}`,
    yourUrssaf: (rate: string, amount: string) => `Your URSSAF, ${rate} of ${amount}`,
    keep: "You keep",
    rate: "Rate",
    addPartner: "Add partner",
    percent: "Percent",
    formula: "Formula",
    basis: "Basis",
    effectiveFrom: "Effective from",
    thisMonth: "This month",
    test: "Test",
    save: "Save",
    over: "Over",
  },
  losses: {
    carryForward: "Carry forward",
    shareLosses: "Share losses",
    ownerAbsorbs: "Owner absorbs",
    reimburseFirst: "Reimburse first",
  },
  payouts: {
    due: "Due",
    paid: "Paid",
    partial: "Partial",
    record: "Record",
    period: "PERIOD",
    method: "Method",
    proof: "Proof",
    noPayouts: "No payouts",
  },
  reports: {
    open: "Open",
    closed: "Closed",
    close: "Close",
    reopen: "Reopen",
    statements: "Statements",
    export: "Export",
    adjustment: "Adjustment",
  },
  settings: {
    sources: "Sources",
    workspace: "Workspace",
    partners: "Partners",
    rules: "Rules",
    security: "Security",
    data: "Data",
    deleteWorkspace: "Delete workspace",
  },
  sources: {
    appleSmallBusiness: "Apple Small Business Program since",
    connect: "Connect",
    reconnect: "Reconnect",
    disconnect: "Disconnect",
    connected: "Connected",
    syncing: "Syncing",
    expired: "Expired",
    error: "Error",
    useAKey: "Use a key",
    copy: "Copy",
  },
  micro: {
    microEntreprise: "Micro-entreprise",
    company: "Company",
    status: "Status",
    activity: "Activity",
    servicesBnc: "Services BNC",
    servicesBic: "Services BIC",
    salesBic: "Sales BIC",
    monthly: "Monthly",
    quarterly: "Quarterly",
    versementLiberatoire: "Versement libératoire",
    acre: "ACRE",
    rates: "Rates",
    rate: "RATE",
    validFrom: "VALID FROM",
    confirm: "Confirm",
    received: "Received",
    expected: "Expected",
    markReceived: "Mark received",
    contributions: "Contributions",
    afterUrssaf: "After URSSAF",
    toDeclare: "To declare",
    due: (date: string) => `Due ${date}`,
    declarations: "Declarations",
    markDeclared: "Mark declared",
    declared: "Declared",
    revenueCap: "Revenue cap",
    vatThreshold: "VAT threshold",
    revenueLog: "Revenue log",
    invoice: "Invoice",
  },
  onboarding: {
    connectStripe: "Connect Stripe",
    connectRevenueCat: "Connect RevenueCat",
    projects: "Projects",
    splits: "Splits",
    skip: "Skip",
    done: "Done",
  },
  toasts: {
    saved: "Saved",
    recorded: "Recorded",
    closed: "Closed",
    reopened: "Reopened",
    connected: "Connected",
    stripeDisconnected: "Stripe disconnected",
    revenueCatDisconnected: "RevenueCat disconnected",
    reconnect: "Reconnect",
    rulesExceedProfit: "Rules exceed profit",
    syncFailed: "Sync failed",
    retry: "Retry",
  },
  /** DESIGN.md §8 Lexicon: one word per idea. */
  lexicon: {
    statement: "Statement",
    payout: "Payout",
    partner: "Partner",
    project: "Project",
    rule: "Rule",
    declaration: "Declaration",
  },
  tooltips: {
    grossVolume: "Sales before refunds, fees and taxes.",
    netVolume: "Gross volume minus refunds, fees and taxes.",
    profit: "Net volume minus expenses and shared costs.",
    yourTake: "What's left for you after partner splits.",
    owed: "Partner shares not paid out yet.",
    mrr: "Monthly recurring revenue from active subscriptions.",
    received: "Money that reached your accounts this period.",
    contributions: "Estimated URSSAF contributions on these sales, at your rates.",
    afterUrssaf: "Net volume minus estimated contributions.",
    toPay: "Their share for this period, to invoice you.",
    keeps: "Their share after their own rate.",
    toDeclare: "Estimated contributions for the open declaration period.",
    revenueCap: "Yearly micro-entreprise ceiling, on received revenue.",
    vatThreshold: "Above it, you must charge VAT.",
  },
  /** SPEC.md → Split engine → Presets, by key (src/engine/presets.ts). */
  presets: {
    half: "50/50 of profit",
    net30: "30% of net revenue",
    recoup: "Owner recoups first 500",
    tiered: "Tiered",
    retainer: "Retainer + bonus",
    capped: "Capped",
    yearOne: "Drops after year one",
  },
  /** A date field's parts, as typed: day, month, year. */
  dateParts: {
    d: "DD",
    m: "MM",
    y: "YYYY",
  },
  /** Labels a screen reader says for controls with no visible words. */
  a11y: {
    close: "Close",
    selectAll: "Select all",
    selectRow: "Select row",
    primary: "Primary",
  },
  language: {
    label: "Language",
    "en-US": "English",
    "fr-FR": "Français",
  },
} as const;

export type Copy = Widen<typeof en>;

/**
 * Not in DESIGN.md yet. Sign-in and the workspace step of UF-01 have no
 * strings in the Copy deck, so these are proposed for the owner to accept,
 * rename or strike. Keep this list short; every entry is a question.
 */
export const enProposed = {
  signIn: "Sign in",
  email: "Email",
  continue: "Continue",
  linkSent: "Link sent",
  linkExpired: "Link expired",
  password: "Password",
  passwordRejected: "Wrong email or password",
  name: "Name",
  currency: "Currency",
  timezone: "Timezone",
  key: "Key",
  keyRejected: "Key rejected",
  tax: "Tax",
  note: "Note",
  copied: "Copied",
  selected: (n: number) => `${n} selected`,
  yearly: "Yearly",
  delete: "Delete",
  csv: "CSV",
  pdf: "PDF",
  icon: "Icon",
  losses: "Losses",
  /** The owner in a split, as DESIGN.md §8 Formats writes it: "You 50 · Sam 50". */
  you: "You",
  /** DESIGN.md §8 Formats: "3 unmapped". */
  unmapped: (n: number) => `${n} unmapped`,
  /** DESIGN.md §6 Threshold meter caption: "49% of €83,600 cap". */
  capOf: (percent: string, limit: string) => `${percent} of ${limit} cap`,
  /** Rate rows: CFP is URSSAF's name for the training contribution; caps apply to services or sales. */
  cfp: "CFP",
  /** UF-32: give a partner or an accountant access; its toast, and the role's name. */
  invite: "Invite",
  invited: "Invited",
  accountant: "Accountant",
  /** PLT-1: sign in with one, add one in Settings → Security, or use one for the re-auth step; and its error, before Retry. */
  passkey: "Passkey",
  passkeyFailed: "Passkey failed",
  /** PLT-6 Basis: a sale counts on its date (Earned) or when the money arrives (copy.micro.received). */
  earned: "Earned",
  services: "Services",
  sales: "Sales",
  formulaErrors: {
    unknownName: "Unknown name",
    unknownFunction: "Unknown function",
    divisionByZero: "Divide by zero",
    belowZero: "Below zero",
    invalid: "Check formula",
  },
} as const;

export type Proposed = Widen<typeof enProposed>;

/**
 * Proper names, not UI words: providers and stores as they call themselves.
 * Shown as data in the Source column and the Sources settings.
 */
export const enNames = {
  stripe: "Stripe",
  revenuecat: "RevenueCat",
  urssaf: "urssaf.fr",
  stores: {
    STRIPE: "Stripe",
    APP_STORE: "App Store",
    MAC_APP_STORE: "Mac App Store",
    PLAY_STORE: "Play Store",
    AMAZON: "Amazon",
    RC_BILLING: "Web Billing",
    PADDLE: "Paddle",
    ROKU: "Roku",
    PROMOTIONAL: "Promotional",
    TEST_STORE: "Test store",
  } as Record<string, string>,
} as const;

export type Names = Widen<typeof enNames>;

export type Dictionary = { copy: Copy; proposed: Proposed; names: Names };

export const dictionaries: Record<Locale, Dictionary> = {
  "en-US": { copy: en, proposed: enProposed, names: enNames },
  "fr-FR": { copy: fr, proposed: frProposed, names: frNames },
};

export function dictionaryFor(locale: string | null | undefined): Dictionary {
  return dictionaries[(LOCALES as readonly string[]).includes(locale ?? "") ? (locale as Locale) : "en-US"];
}

/** An object whose top-level groups are read from the current language at the moment they're read. */
function localized<K extends keyof Dictionary>(part: K): Dictionary[K] {
  return new Proxy({} as Dictionary[K], {
    get: (_, key) => (dictionaryFor(resolveLocale())[part] as Record<PropertyKey, unknown>)[key],
    has: (_, key) => key in dictionaryFor(resolveLocale())[part],
    ownKeys: () => Reflect.ownKeys(dictionaryFor(resolveLocale())[part]),
    getOwnPropertyDescriptor: (_, key) => ({ ...Reflect.getOwnPropertyDescriptor(dictionaryFor(resolveLocale())[part], key), configurable: true }),
  });
}

export const copy: Copy = localized("copy");
export const proposed: Proposed = localized("proposed");
export const names: Names = localized("names");

/** Product name: a wordmark, not a UI word. */
export const APP_NAME = "Ledger";

/**
 * A table of words (labels, columns, tabs) defined once at module level but
 * built from the current language each time it is read. Words read into a
 * plain module constant would freeze in the language of the first import.
 */
export function lazy<T extends object>(make: () => T): T {
  return new Proxy({} as T, {
    get: (_, key) => {
      const value = make() as Record<PropertyKey, unknown>;
      const v = value[key];
      return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(value) : v;
    },
    has: (_, key) => key in make(),
    ownKeys: () => Reflect.ownKeys(make()),
    getOwnPropertyDescriptor: (_, key) => {
      const d = Reflect.getOwnPropertyDescriptor(make(), key);
      return d ? { ...d, configurable: true } : undefined;
    },
  });
}


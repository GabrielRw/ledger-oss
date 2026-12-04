import { AsyncLocalStorage } from "node:async_hooks";
import { headers } from "next/headers";
import { cache } from "react";
import { getSession } from "./auth";
import { dictionaryFor, LOCALES, setLocaleResolver, type Locale } from "./copy";
import { getCurrentWorkspace } from "./workspace";

/**
 * The language of the request being rendered on the server. React's cache
 * gives each request its own store, so two requests in different languages
 * never mix. requireCurrent() fills it from the workspace; a page without a
 * workspace (a shared statement) fills it from what it shows. Read through
 * `copy`, `proposed` and `names` (copy.ts).
 */
const store = cache((): { locale: Locale | null } => ({ locale: null }));

function normalize(locale: string | null | undefined): Locale {
  return (LOCALES as readonly string[]).includes(locale ?? "") ? (locale as Locale) : "en-US";
}

export function setRequestLocale(locale: string | null | undefined): void {
  store().locale = normalize(locale);
}

/**
 * Outside a render (route handlers, jobs, emails), React's per-request cache
 * isn't there: run the work in a language explicitly, and every word read
 * inside it, across awaits, is in that language.
 */
const scoped = new AsyncLocalStorage<Locale>();

export function inLocale<T>(locale: string | null | undefined, fn: () => T): T {
  return scoped.run(normalize(locale), fn);
}

/**
 * The request's language, for pages that may have no workspace (sign-in,
 * onboarding, a shared statement) and for the root layout: the signed-in
 * user's workspace, else the browser's preference. Sets it for the request.
 */
export const requestLocale = cache(async (): Promise<Locale> => {
  const session = await getSession().catch(() => null);
  const workspace = session ? await getCurrentWorkspace(session.user.id).catch(() => null) : null;
  const accept = (await headers()).get("accept-language") ?? "";
  const locale: Locale = workspace ? ((LOCALES as readonly string[]).includes(workspace.locale) ? (workspace.locale as Locale) : "en-US") : /^fr\b/i.test(accept.trim()) ? "fr-FR" : "en-US";
  setRequestLocale(locale);
  return locale;
});

/** For code that runs outside a render (route handlers, jobs): the words of a given language, explicitly. */
export const wordsFor = dictionaryFor;

setLocaleResolver(() => {
  const explicit = scoped.getStore();
  if (explicit) return explicit;
  try {
    return store().locale ?? "en-US";
  } catch {
    return "en-US";
  }
});

"use client";

import { createContext, use, useContext, type ReactNode } from "react";
import { dictionaryFor, setLocaleResolver, type Dictionary, type Locale } from "@/lib/copy";

/**
 * The language for client components and the shared UI they render. On the
 * server, `copy` reads it from this context while a component renders, so two
 * requests rendered at once each get their own (reading a context is allowed
 * anywhere in render; outside one it throws and English is the fallback, which
 * is why words are never read into module-level constants). In the browser
 * there is one reader: the provider's locale, events and effects included.
 */
const LocaleContext = createContext<Locale>("en-US");

let browserLocale: Locale = "en-US";
setLocaleResolver(
  typeof window !== "undefined"
    ? () => browserLocale
    : () => {
        try {
          return use(LocaleContext);
        } catch {
          return "en-US";
        }
      },
);

export function CopyProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  if (typeof window !== "undefined") browserLocale = locale;
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

/** The words of the language being rendered: `const { copy, proposed, names, locale } = useCopy();` */
export function useCopy(): Dictionary & { locale: Locale } {
  const locale = useContext(LocaleContext);
  return { ...dictionaryFor(locale), locale };
}

import { eq } from "drizzle-orm";
import nodemailer from "nodemailer";
import { db, schema } from "@/db";
import { env } from "./env";
import type { Locale } from "./format";

/**
 * Plain SMTP. Locally this is Mailpit (docker compose), which accepts any
 * message without authentication and shows it at http://localhost:8025.
 * Deployed: any provider's SMTP (Resend, Postmark, …) with SMTP_USER and
 * SMTP_PASSWORD (see docs/DEPLOY.md).
 */
const transport = nodemailer.createTransport({
  host: env.smtp.host,
  port: env.smtp.port,
  // Port 465 is TLS from the first byte; 587 and Mailpit's 1025 upgrade (or not) with STARTTLS.
  secure: env.smtp.port === 465,
  ...(process.env.SMTP_USER
    ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD ?? "" } }
    : {}),
});

export type Mail = { to: string; subject: string; text: string };

export async function sendMail(mail: Mail): Promise<void> {
  await transport.sendMail({ from: env.smtp.from, ...mail });
}

/** Email sentences, by language: whole sentences, not UI words, so they live here rather than in the Copy deck. */
const WORDS: Record<Locale, { signIn: string; signInText: (url: string) => string; invite: (workspace: string, app: string, url: string) => string }> = {
  "en-US": {
    signIn: "Sign in to Ledger",
    signInText: (url) => `Sign in to Ledger:\n\n${url}\n\nThe link works once and expires in 15 minutes.`,
    invite: (workspace, app, url) => `${workspace} on ${app}:\n\n${url}\n\nThe link works for 7 days.`,
  },
  "fr-FR": {
    signIn: "Connexion à Ledger",
    signInText: (url) => `Connectez-vous à Ledger :\n\n${url}\n\nLe lien ne fonctionne qu'une fois et expire dans 15 minutes.`,
    invite: (workspace, app, url) => `${workspace} sur ${app} :\n\n${url}\n\nLe lien est valable 7 jours.`,
  },
};

const words = (locale: string | null | undefined) => WORDS[locale === "fr-FR" ? "fr-FR" : "en-US"];

export function magicLinkMail(to: string, url: string, locale: string | null = null): Mail {
  return { to, subject: words(locale).signIn, text: words(locale).signInText(url) };
}

export function inviteText(workspace: string, app: string, url: string, locale: string | null): string {
  return words(locale).invite(workspace, app, url);
}

/** The language of the workspace someone with this email owns or belongs to (their first), else `fallback`. */
export async function localeForEmail(email: string, fallback: Locale = "en-US"): Promise<Locale> {
  const [row] = await db
    .select({ locale: schema.workspace.locale })
    .from(schema.user)
    .innerJoin(schema.membership, eq(schema.membership.userId, schema.user.id))
    .innerJoin(schema.workspace, eq(schema.workspace.id, schema.membership.workspaceId))
    .where(eq(schema.user.email, email.toLowerCase()))
    .limit(1);
  return row?.locale === "fr-FR" ? "fr-FR" : row ? "en-US" : fallback;
}

import { getAuthenticatorName, passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins";
import { headers } from "next/headers";
import { db, schema } from "@/db";
import { APP_NAME } from "./copy";
import { env } from "./env";
import { localeForEmail, magicLinkMail, sendMail } from "./mail";
import { deviceName } from "./passkeys";
import { elevateSession, FRESH_SECONDS } from "./reauth";

const appOrigin = new URL(env.appUrl);

/**
 * Better Auth (SPEC.md → Auth): a password the owner sets with
 * `npm run set-password`, magic links for invites, and passkeys once signed in
 * (PLT-1). No sign-up, no social sign-in.
 */
export const auth = betterAuth({
  appName: "Ledger",
  baseURL: env.appUrl,
  secret: env.authSecret,
  trustedOrigins: [env.appUrl],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      passkey: schema.passkey,
    },
  }),
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24, // refresh once a day
    cookieCache: { enabled: true, maxAge: 60 * 5 },
    freshAge: FRESH_SECONDS, // adding a passkey needs a sign-in from the last day
  },
  advanced: {
    useSecureCookies: env.isProduction,
  },
  hooks: {
    // A passkey sign-in is the step-up too: that session may reopen, disconnect or delete for ten minutes.
    after: createAuthMiddleware(async (ctx) => {
      const created = ctx.context.newSession;
      if (ctx.path === "/passkey/verify-authentication" && created) await elevateSession(created.user.id, created.session.id);
    }),
  },
  plugins: [
    magicLink({
      expiresIn: 60 * 15,
      storeToken: "hashed",
      sendMagicLink: async ({ email, url }, ctx) => {
        // Their workspace's language; someone new gets their browser's.
        const accept = ctx?.request?.headers.get("accept-language") ?? ctx?.headers?.get("accept-language") ?? "";
        const locale = await localeForEmail(email, /^fr\b/i.test(accept.trim()) ? "fr-FR" : "en-US");
        await sendMail(magicLinkMail(email, url, locale));
      },
    }),
    passkey({
      rpID: appOrigin.hostname,
      rpName: APP_NAME,
      origin: appOrigin.origin,
      registration: {
        afterVerification: ({ ctx, verification }) => {
          const name = getAuthenticatorName(verification.registrationInfo?.aaguid) ?? deviceName(ctx.request?.headers.get("user-agent") ?? ctx.headers?.get("user-agent"));
          return name ? { name } : undefined;
        },
      },
    }),
    nextCookies(), // keep last: lets server actions set the session cookie
  ],
});

export type Session = typeof auth.$Infer.Session;

/** Session for the current request, or null. Server components and actions only. */
export async function getSession(): Promise<Session | null> {
  return auth.api.getSession({ headers: await headers() });
}

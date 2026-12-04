"use client";

import { passkeyClient } from "@better-auth/passkey/client";
import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** Browser-side client. Same origin as the app, so no baseURL is needed. */
export const authClient = createAuthClient({
  plugins: [magicLinkClient(), passkeyClient()],
});

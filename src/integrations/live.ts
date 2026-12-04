import { isNotNull, ne, or } from "drizzle-orm";
import { schema } from "@/db";
import type { Connection } from "@/db/schema";

/** A connection that can still reach its provider: a key, or an OAuth grant. Disconnected ones keep only their history. */
export function isLive(c: Pick<Connection, "tokenEnc" | "grantId">): boolean {
  return c.tokenEnc !== "" || c.grantId !== null;
}

export function liveConnection() {
  return or(ne(schema.connection.tokenEnc, ""), isNotNull(schema.connection.grantId));
}

/**
 * Labels for passkeys in Settings → Security (PLT-1). Better Auth names the
 * provider from the authenticator's AAGUID when it knows it; Apple and most
 * browsers send an all-zero one, so the device from the user agent stands in.
 * These are proper names, shown as data, like the store names.
 */

const DEVICES: readonly (readonly [RegExp, string])[] = [
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bAndroid\b/, "Android"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bMacintosh\b|\bMac OS X\b/, "Mac"],
  [/\bWindows\b/, "Windows"],
  [/\bLinux\b/, "Linux"],
];

/** The device a passkey was made on, from its user agent; undefined when it can't tell. */
export function deviceName(userAgent: string | null | undefined): string | undefined {
  if (!userAgent) return undefined;
  for (const [pattern, name] of DEVICES) if (pattern.test(userAgent)) return name;
  return undefined;
}

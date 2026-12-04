import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { APP_NAME } from "@/lib/copy";
import { requestLocale } from "@/lib/locale.server";
import { CopyProvider } from "@/ui/CopyProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: APP_NAME,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await requestLocale();
  return (
    <html lang={locale.slice(0, 2)}>
      <body>
        <CopyProvider locale={locale}>{children}</CopyProvider>
      </body>
    </html>
  );
}

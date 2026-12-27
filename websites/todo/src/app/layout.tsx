import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/rethink-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Todo",
  description: "Todo lists that remember everything that happened to them.",
  /* The iPhone's home screen; Android reads the manifest. */
  appleWebApp: { capable: true, title: "Todo" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#101216" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 px-4 pt-4">
          {children}
        </div>
      </body>
    </html>
  );
}

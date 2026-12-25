import type { Metadata } from "next";
import Link from "next/link";
import { ThemeProvider } from "next-themes";
import { Button } from "@discontent/component-library/components/ui/button";
import "./globals.css";

export const metadata: Metadata = {
  title: "Slow Miles",
  description: "A sample blog built on Discontent's packages.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-background font-body text-foreground">
        <ThemeProvider attribute="class" defaultTheme="system">
          <header className="border-b border-border">
            <div className="mx-auto flex max-w-2xl items-center justify-between px-6 py-4">
              <Link href="/" className="font-display text-2xl font-semibold">
                Slow Miles
              </Link>
              <Button asChild>
                <Link href="/write">Write a post</Link>
              </Button>
            </div>
          </header>
          <main className="mx-auto max-w-2xl px-6 py-8">{children}</main>
        </ThemeProvider>
      </body>
    </html>
  );
}

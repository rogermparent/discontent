import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Resume Builder",
  description: "A resume builder powered by LMDB and the filesystem.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    /* Dark throughout, so the shared kit's fields, buttons and dialogs are too. */
    <html lang="en" className="dark">
      <body
        className={`font-sans bg-slate-950 min-h-screen flex flex-col print:inline`}
      >
        {children}
      </body>
    </html>
  );
}

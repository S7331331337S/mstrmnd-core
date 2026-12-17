import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: "MSTRMND design lab",
  description: "Liquid-chrome palette, mercury shader, and UI SDK primitives.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} dark`} data-theme="dark">
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <WorkspaceShell>{children}</WorkspaceShell>
      </body>
    </html>
  );
}

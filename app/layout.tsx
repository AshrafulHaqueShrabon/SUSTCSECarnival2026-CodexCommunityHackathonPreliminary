import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "QueueStorm Investigator API",
  description:
    "AI/API SupportOps copilot for digital finance — POST /analyze-ticket",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

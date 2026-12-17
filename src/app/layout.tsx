import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SlotPilot — Multi-Timezone Scheduling & Availability Debugger",
  description:
    "Natural-language team scheduling, O(n log n) conflict tracing, 5-minute slot holds, and MCP tool execution on Cal.com API v2.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen font-[family-name:var(--font-sans)] antialiased">
        {children}
      </body>
    </html>
  );
}

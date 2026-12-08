import type { Metadata } from 'next';
import 'leaflet/dist/leaflet.css';
import { AriaFormSync } from '@/components/AriaFormSync';
import './globals.css';

export const metadata: Metadata = {
  title: 'TripSplit — Collaborative Multi-Stop Trip Planner & Smart Settlement',
  description:
    'Plan multi-stop routes with travel modes, collaborate live with mid-trip joiners & early leavers, track shared expenses with exact paise/cent rounding, and settle with minimal payments.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-dvh bg-[var(--bg)] text-[var(--fg)] antialiased selection:bg-teal-600/20">
        <AriaFormSync />
        {children}
      </body>
    </html>
  );
}

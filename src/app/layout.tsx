import type React from "react";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { ClientProviders } from "@/components/client-providers";
import { AnalyticsProvider } from "@/components/analytics-provider";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Teller",
  description:
    "Sua solução Open Finance para gerenciar todas as suas contas bancárias",
  applicationName: "Teller",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Teller",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [{ url: "/icons/favicon.ico" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#FFFFFF",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        {/* Apple PWA Meta Tags */}
        <link
          rel="apple-touch-icon"
          sizes="180x180"
          href="/icons/apple-touch-icon.png"
        />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Teller" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"
        />
      </head>
      <body className={plusJakartaSans.className}>
        {process.env.NODE_ENV === "development" ? (
          <script
            src="https://mcp.figma.com/mcp/html-to-design/capture.js"
            async
          />
        ) : null}
        <ClientProviders>
          <AnalyticsProvider />
          {children}
        </ClientProviders>
      </body>
    </html>
  );
}

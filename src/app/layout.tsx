import type React from "react";
import { Inter } from "next/font/google";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { ClientProviders } from "@/components/client-providers";

const inter = Inter({ subsets: ["latin"] });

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
  themeColor: "#0070af",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head></head>
      <body className={inter.className}>
        <ClientProviders>{children}</ClientProviders>
      </body>
    </html>
  );
}

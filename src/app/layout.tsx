import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "@/components/ui/toaster";
import { FirebaseClientProvider } from "@/firebase/client-provider";
import { CookieConsentBanner } from "@/components/marketing/cookie-consent-banner";
import { MarketingConsentController } from "@/components/marketing/marketing-consent-controller";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "TabStartup",
  description: "Build and fund your startup with TabStartup.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`font-sans antialiased ${inter.variable}`}>
        <FirebaseClientProvider>
          {children}
          <Toaster />
          <MarketingConsentController />
        <CookieConsentBanner />
        </FirebaseClientProvider>
      </body>
    </html>
  );
}

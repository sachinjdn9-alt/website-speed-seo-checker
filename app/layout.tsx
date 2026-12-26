import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://speed.shiviteq.co.in";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Free Website Speed & SEO Checker | Shiviteq",
  description:
    "Check any website speed and SEO score for free. Free account for detailed SEO, Pro ₹99/month for unlimited checks, advanced SEO and PDF reports.",
  keywords: [
    "website speed checker",
    "SEO checker",
    "page speed test",
    "site audit",
    "Core Web Vitals",
    "Shopify speed",
  ],
  openGraph: {
    title: "Free Website Speed & SEO Checker | Shiviteq",
    description:
      "Free speed + SEO scores measured live from your real page. Pro report: exact impact and step-by-step fixes.",
    url: siteUrl,
    siteName: "Shiviteq",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Free Website Speed & SEO Checker | Shiviteq",
    description:
      "Free speed + SEO scores measured live from your real page. Pro report: exact impact and step-by-step fixes.",
  },
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
};

// Google Analytics 4, only when a real measurement ID is configured.
// Set NEXT_PUBLIC_GA_ID=G-XXXXXXXXXX in Vercel env vars. No ID is
// hardcoded here, and nothing loads when the variable is unset/invalid.
const gaId = process.env.NEXT_PUBLIC_GA_ID?.trim();
const validGaId = gaId && /^G-[A-Z0-9]{4,20}$/i.test(gaId) ? gaId : null;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {validGaId && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${validGaId}`}
              strategy="afterInteractive"
            />
            <Script id="google-analytics" strategy="afterInteractive">
              {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${validGaId}', { anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false });`}
            </Script>
          </>
        )}
      </body>
    </html>
  );
}

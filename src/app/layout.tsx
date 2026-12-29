import type { Metadata } from "next";
import { Lora, Plus_Jakarta_Sans } from "next/font/google";
import { clinicConfig } from "@/config/clinic";
import { GlobalLoadingFeedback } from "@/components/ui/GlobalLoadingFeedback";
import "./globals.css";

const lora = Lora({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-display",
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
  display: "swap",
});

function resolveMetadataBase(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(clinicConfig.seo.siteUrl),
  title: {
    default: clinicConfig.seo.title,
    template: clinicConfig.seo.titleTemplate,
  },
  description: clinicConfig.seo.description,
  icons: {
    icon: clinicConfig.logoPath,
  },
  openGraph: {
    type: "website",
    locale: clinicConfig.seo.locale,
    siteName: clinicConfig.name,
    title: clinicConfig.seo.title,
    description: clinicConfig.seo.description,
    images: [
      {
        url: clinicConfig.seo.ogImage,
        alt: clinicConfig.name,
      },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      data-theme={clinicConfig.theme}
      className={`${lora.variable} ${plusJakartaSans.variable}`}
    >
      <body className="min-h-screen antialiased">
        <GlobalLoadingFeedback />
        {children}
      </body>
    </html>
  );
}

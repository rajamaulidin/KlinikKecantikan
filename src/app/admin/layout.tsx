import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "Admin Klinik",
    template: "%s | Admin Klinik",
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminRootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="min-h-screen bg-[var(--surface)] text-[var(--ink)] print:min-h-0 print:bg-white">
      {children}
    </div>
  );
}

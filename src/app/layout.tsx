// src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import "./fonts.css";
import "./globals.css";
import ToastProvider from "@/components/common/ToastProvider";
import ZoomLockGuard from "@/components/common/ZoomLockGuard";
import ChristmasSnowfall from "@/components/common/ChristmasSnowfall";
import AppThemeProvider from "@/components/providers/AppThemeProvider";
import { ConfirmDialogProvider } from "@/components/providers/ConfirmDialogProvider";
import { themeInitScript } from "@/lib/themeInitScript";

export const metadata: Metadata = {
  title: "SCC Event — ลงทะเบียนกิจกรรม ชุมนุมคอมพิวเตอร์ ม.อ.",
  description: "ระบบลงทะเบียนกิจกรรมออนไลน์ของชุมนุมคอมพิวเตอร์ คณะวิทยาศาสตร์ มหาวิทยาลัยสงขลานครินทร์ (PSU SCC)",
  applicationName: "SCC Event",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.png", sizes: "any" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-icon-180.png", sizes: "180x180", type: "image/png" }],
  },
  openGraph: { siteName: "SCC Event", images: ["/logo.png"] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f7fc" },
    { media: "(prefers-color-scheme: dark)", color: "#060b16" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th" className="h-full w-full" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <link rel="preload" href="/fonts/ibm-plex-sans-thai-thai-400.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/anuphan-thai-100-700.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/fonts/plus-jakarta-sans-latin-200-800.woff2" as="font" type="font/woff2" crossOrigin="" />
        {/* เชื่อมต่อล่วงหน้ากับโฮสต์รูปแบนเนอร์/รูปโปรไฟล์ */}
        <link rel="preconnect" href="https://firebasestorage.googleapis.com" crossOrigin="" />
      </head>
      <body
        className="antialiased h-full w-full overflow-x-hidden bg-background text-foreground"
        suppressHydrationWarning
      >
        <ZoomLockGuard />
        <AppThemeProvider>
          <ChristmasSnowfall />
          <ConfirmDialogProvider>
            <ToastProvider>
              <div className="min-h-[100svh] w-full">
                {children}
              </div>
            </ToastProvider>
          </ConfirmDialogProvider>
        </AppThemeProvider>
      </body>
    </html>
  );
}

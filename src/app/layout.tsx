// src/app/layout.tsx
import type { Metadata, Viewport } from "next";
import { Anuphan, Geist_Mono, IBM_Plex_Sans_Thai, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import ToastProvider from "@/components/common/ToastProvider";
import ZoomLockGuard from "@/components/common/ZoomLockGuard";
import ChristmasSnowfall from "@/components/common/ChristmasSnowfall";
import AppThemeProvider from "@/components/providers/AppThemeProvider";
import { ConfirmDialogProvider } from "@/components/providers/ConfirmDialogProvider";
import { themeInitScript } from "@/lib/themeInitScript";

/** ฟอนต์ละตินและตัวเลขแบบเรขาคณิตคมชัด — จับคู่กับ Anuphan และ IBM Plex Sans Thai */
const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-latin",
  subsets: ["latin"],
  display: "swap",
});

/** ฟอนต์หัวข้อภาษาไทยร่วมสมัย (Variable font) — บุคลิกทันสมัย อ่านคมชัดบนปกและการ์ด */
const anuphan = Anuphan({
  variable: "--font-display-thai",
  subsets: ["thai", "latin"],
  display: "swap",
});

/** ฟอนต์เนื้อหาและ UI ภาษาไทยสไตล์เทคโนโลยี — อ่านสบายตาแม้ขนาดเล็ก */
const ibmPlexThai = IBM_Plex_Sans_Thai({
  variable: "--font-body-thai",
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
  preload: false,
});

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
        {/* เชื่อมต่อล่วงหน้ากับโฮสต์รูปแบนเนอร์/รูปโปรไฟล์ */}
        <link rel="preconnect" href="https://firebasestorage.googleapis.com" crossOrigin="" />
      </head>
      <body
        className={`${plusJakarta.variable} ${anuphan.variable} ${ibmPlexThai.variable} ${geistMono.variable} antialiased h-full w-full overflow-x-hidden bg-background text-foreground`}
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

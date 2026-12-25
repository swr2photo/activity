import type { NextConfig } from "next";

/**
 * Security headers ทุกหน้า
 * - กันหน้าเว็บถูกฝังใน iframe ของเว็บอื่น (clickjacking — หลอกให้กดลงทะเบียน/อนุมัติ)
 * - กันเบราว์เซอร์เดาชนิดไฟล์เอง (MIME sniffing)
 * - บังคับ HTTPS, ไม่ส่ง URL เต็ม (ที่อาจมี token) ไปเว็บอื่นผ่าน Referer
 * - เปิดกล้อง/ตำแหน่งได้เฉพาะโดเมนนี้ (สแกน QR / เช็กอิน GPS)
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        source: "/fonts/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ];
  },
  images: {
    // AVIF/WebP เล็กกว่า JPEG/PNG 30–50% สำหรับแบนเนอร์กิจกรรม
    formats: ["image/avif", "image/webp"],
    // แบนเนอร์เปลี่ยน URL เมื่ออัปโหลดใหม่ จึง cache ผลลัพธ์ที่ optimize แล้วได้นาน
    minimumCacheTTL: 60 * 60 * 24,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "firebasestorage.googleapis.com",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
  compiler: {
    // ตัด console.log/debug ออกจาก bundle production (คง error/warn ไว้ดีบักได้)
    removeConsole:
      process.env.NODE_ENV === "production" ? { exclude: ["error", "warn"] } : false,
  },
  experimental: {
    // tree-shake import จาก barrel ของไลบรารี UI ให้เหลือเฉพาะที่ใช้จริง
    optimizePackageImports: ["lucide-react", "dayjs"],
  },
  // รวมไฟล์ข้อมูลโรงเรียนไทยใน standalone/serverless bundle แน่นอน
  outputFileTracingIncludes: {
    "/api/institutions/search": ["./src/data/thaiSchools.json"],
  },
};

export default nextConfig;

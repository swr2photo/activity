import Image from 'next/image';
import { cn } from '@/lib/utils';

/**
 * โลโก้ชุมนุมคอมพิวเตอร์ (PSU SCC) — ไฟล์เดียวกับ SCC Shop
 * ไฟล์เป็นสีขาว: tone="auto" = ดำในโหมดสว่าง / ขาวในโหมดมืด, tone="light" = ขาวเสมอ (บนพื้นเข้ม)
 */
export function BrandLogo({
  size = 40,
  tone = 'auto',
  className,
  priority = false,
}: {
  size?: number;
  tone?: 'auto' | 'light';
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src="/logo.png"
      alt="ชุมนุมคอมพิวเตอร์ ม.อ. (PSU SCC)"
      width={size}
      height={size}
      priority={priority}
      className={cn('shrink-0 object-contain transition-[filter] duration-300', tone === 'auto' && 'brightness-0 dark:brightness-100', className)}
    />
  );
}

/** ชื่อแบรนด์: “SCC” ตัวหนา + ป้าย “EVENT” (แบบเดียวกับ SCC + SHOP ของร้านค้า) */
export function BrandWordmark({ className, textClassName, tag = 'Event' }: { className?: string; textClassName?: string; tag?: string }) {
  return (
    <span className={cn('flex min-w-0 flex-col leading-none', className)}>
      <span className={cn('text-[1rem] font-black uppercase tracking-[0.08em]', textClassName)}>SCC</span>
      <span className="mt-1 self-start rounded-[4px] bg-primary px-1.5 py-[2px] text-[0.6rem] font-extrabold uppercase tracking-[0.14em] text-primary-foreground">
        {tag}
      </span>
    </span>
  );
}

export const SITE_NAME = 'SCC Event';
export const SITE_FULL_NAME = 'ระบบลงทะเบียนกิจกรรม ชุมนุมคอมพิวเตอร์ คณะวิทยาศาสตร์ ม.อ.';

import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/**
 * โครงหน้าระหว่างโหลด (ใช้แทนวงหมุน) — ผู้ใช้เห็นรูปร่างของเนื้อหาที่กำลังจะขึ้น
 * ภาพจึงไม่กระโดดเมื่อข้อมูลมาถึง
 */

/** รายการแถว (ตาราง/ลิสต์) */
export function ListSkeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-2.5', className)} aria-busy="true" aria-label="กำลังโหลด">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5">
          <Skeleton className="h-12 w-12 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
          <Skeleton className="hidden h-8 w-20 rounded-lg sm:block" />
        </div>
      ))}
    </div>
  );
}

/** การ์ดเรียงเป็นตาราง (กิจกรรม/ลิงก์) */
export function CardGridSkeleton({ count = 3, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('grid gap-4 sm:grid-cols-2 xl:grid-cols-3', className)} aria-busy="true" aria-label="กำลังโหลด">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="overflow-hidden rounded-2xl border border-border bg-card">
          <Skeleton className="aspect-[16/9] w-full rounded-none" />
          <div className="space-y-2.5 p-4">
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-3.5 w-1/2" />
            <Skeleton className="h-9 w-full rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** หน้าทั้งหน้า: หัวเรื่อง + แถบตัวเลข + เนื้อหา */
export function PageSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn('mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6', className)} aria-busy="true" aria-label="กำลังโหลด">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <ListSkeleton rows={3} />
    </div>
  );
}

/** กล่องเดียว (แผนที่ / รูป / QR) */
export function BlockSkeleton({ className, label = 'กำลังโหลด' }: { className?: string; label?: string }) {
  return <Skeleton className={cn('rounded-2xl', className)} aria-busy="true" aria-label={label} />;
}

'use client';

import { cn } from "@/lib/utils";
import SccMascot from "@/components/graphics/SccMascot";

type EmptyIllustrationProps = {
  className?: string;
  /** search = แว่นขยาย, calendar = ปฏิทิน, inbox = กล่องว่าง */
  kind?: "search" | "calendar" | "inbox";
};

/** ภาพประกอบสถานะว่าง — การ์ตูนมาสคอต น้อง SCC Bot ตามบริบท */
export default function EmptyIllustration({ className, kind = "search" }: EmptyIllustrationProps) {
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none flex items-center justify-center", className)}
    >
      <SccMascot mood={kind} className="h-full max-h-40 w-auto max-w-full" />
    </div>
  );
}

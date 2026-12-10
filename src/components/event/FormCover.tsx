'use client';

import React, { useState } from 'react';
import { cn } from '@/lib/utils';
import { accentVars } from '@/lib/signupTheme';
import CardPattern, { patternFor } from '@/components/graphics/CardPattern';

/**
 * รูปหัวฟอร์ม — ถ้าแอดมินอัปโหลดรูปไว้ใช้รูปนั้น (ค่อย ๆ จางเข้าเมื่อโหลดเสร็จ บนพื้นสีของฟอร์ม)
 * ไม่งั้นวาดกราฟิกตามโทนสีของฟอร์ม + ลวดลายที่เลือกจาก seed (เช่น slug) ให้แต่ละงานต่างกัน
 */
export default function FormCover({
  coverUrl,
  accent,
  alt,
  className,
  priority = false,
  seed,
  children,
}: {
  coverUrl: string | null | undefined;
  accent: string | null | undefined;
  alt: string;
  className?: string;
  priority?: boolean;
  /** ใช้เลือกลวดลายเมื่อไม่มีรูป (ค่าเดิม = ใช้ชื่อเรื่อง) */
  seed?: string;
  children?: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const showImage = Boolean(coverUrl) && !failed;

  return (
    <div className={cn('relative overflow-hidden bg-muted', className)} style={accentVars(accent)}>
      {/* พื้นสีของฟอร์มอยู่ใต้รูปเสมอ → ระหว่างโหลดไม่เห็นกล่องเทาว่าง */}
      <div aria-hidden className="absolute inset-0 signup-accent-bg" />
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- รูปจาก API ของเราเอง (cache ยาว) ไม่ต้องผ่าน optimizer
        <img
          src={coverUrl!}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          ref={(el) => {
            // รูปที่อยู่ใน cache อาจโหลดเสร็จก่อน React ผูก onLoad
            if (el?.complete && el.naturalWidth > 0 && !ready) setReady(true);
          }}
          onLoad={() => setReady(true)}
          onError={() => setFailed(true)}
          className={cn(
            'absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ease-out',
            ready ? 'opacity-100' : 'opacity-0'
          )}
        />
      ) : (
        <CardPattern kind={patternFor(seed ?? alt)} />
      )}
      {children}
    </div>
  );
}

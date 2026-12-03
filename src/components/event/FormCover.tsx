'use client';

import React, { useState } from 'react';
import { cn } from '@/lib/utils';
import { accentVars } from '@/lib/signupTheme';

/**
 * รูปหัวฟอร์ม — ถ้าแอดมินอัปโหลดรูปไว้ใช้รูปนั้น ไม่งั้นวาดกราฟิกตามโทนสีของฟอร์ม
 * (กราฟิกเป็น SVG เบา ๆ: วงโคจร + โมเลกุล ไม่มีจุด/กริดรก)
 */
export default function FormCover({
  coverUrl,
  accent,
  alt,
  className,
  priority = false,
}: {
  coverUrl: string | null | undefined;
  accent: string | null | undefined;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(coverUrl) && !failed;

  return (
    <div className={cn('relative overflow-hidden bg-muted', className)} style={accentVars(accent)}>
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- รูปจาก API ของเราเอง (cache ยาว) ไม่ต้องผ่าน optimizer
        <img
          src={coverUrl!}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <GeneratedCover />
      )}
    </div>
  );
}

function GeneratedCover() {
  return (
    <div aria-hidden className="absolute inset-0 signup-accent-bg">
      <svg viewBox="0 0 800 300" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <defs>
          <radialGradient id="fc-glow" cx="78%" cy="30%" r="60%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="800" height="300" fill="url(#fc-glow)" />
        <g fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="1.5">
          <ellipse cx="640" cy="120" rx="190" ry="62" transform="rotate(-18 640 120)" />
          <ellipse cx="640" cy="120" rx="190" ry="62" transform="rotate(42 640 120)" />
          <ellipse cx="640" cy="120" rx="190" ry="62" transform="rotate(102 640 120)" />
          <circle cx="110" cy="250" r="120" strokeOpacity="0.14" />
        </g>
        <g fill="#fff">
          <circle cx="640" cy="120" r="16" fillOpacity="0.85" />
          <circle cx="808" cy="66" r="6" fillOpacity="0.7" />
          <circle cx="520" cy="196" r="5" fillOpacity="0.6" />
          <circle cx="690" cy="236" r="4" fillOpacity="0.55" />
        </g>
        {/* โมเลกุลเล็ก ๆ มุมซ้าย */}
        <g stroke="#fff" strokeOpacity="0.35" strokeWidth="2" fill="#fff" fillOpacity="0.35">
          <line x1="70" y1="70" x2="120" y2="96" />
          <line x1="120" y1="96" x2="168" y2="70" />
          <line x1="120" y1="96" x2="120" y2="146" />
          <circle cx="70" cy="70" r="9" />
          <circle cx="168" cy="70" r="9" />
          <circle cx="120" cy="96" r="12" fillOpacity="0.5" />
          <circle cx="120" cy="146" r="9" />
        </g>
      </svg>
    </div>
  );
}

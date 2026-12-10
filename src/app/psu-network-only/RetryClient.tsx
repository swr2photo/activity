'use client';

import React, { useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function CopyIpButton({ ip }: { ip: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ip);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--page-border)] bg-background px-2 py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
      title="คัดลอกหมายเลข IP ของคุณ"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'คัดลอกแล้ว' : 'คัดลอก IP'}
    </button>
  );
}

export function ReloadPageButton() {
  return (
    <Button onClick={() => window.location.reload()} className="gap-2">
      <RefreshCw className="h-4 w-4" />
      ลองเข้าใหม่อีกครั้ง
    </Button>
  );
}

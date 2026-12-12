import type { Metadata } from 'next';
import { Suspense } from 'react';
import PrintCardsClient from './PrintCardsClient';

export const metadata: Metadata = {
  title: 'พิมพ์บัตร | SCC Event Admin',
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">กำลังโหลด…</div>}>
      <PrintCardsClient />
    </Suspense>
  );
}

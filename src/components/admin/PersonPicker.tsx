'use client';

/**
 * เลือกบุคคลจากรายชื่อนักศึกษาในระบบ (ค้นด้วยรหัสหรือชื่อ) แล้วเพิ่มเข้ารายชื่ออนุญาต
 * ใช้ร่วมกันในตั้งค่าสิทธิ์ของกิจกรรมและฟอร์มสมัคร
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { adminFetchJson } from '@/lib/adminApiClient';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type Person = { studentId: string; name: string; cohort: number | null };

export function PersonPicker({
  selected,
  onAdd,
  placeholder = 'ค้นหารหัสนักศึกษาหรือชื่อ เพื่อเลือกเข้ารายชื่อ',
}: {
  /** รายการที่เลือกไว้แล้ว (รหัส/อีเมล ตัวพิมพ์เล็ก) */
  selected: readonly string[];
  onAdd: (studentIds: string[]) => void;
  placeholder?: string;
}) {
  const [q, setQ] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const id = ++seq.current;
    const t = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await adminFetchJson<{ people: Person[] }>(`/api/admin/people?q=${encodeURIComponent(term)}`);
        if (id === seq.current) setPeople(res.people ?? []);
      } catch {
        if (id === seq.current) setPeople([]);
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const chosen = new Set(selected.map((s) => s.toLowerCase()));
  const shown = q.trim().length >= 2 ? people : [];
  const notChosen = shown.filter((p) => !chosen.has(p.studentId));

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="h-10 rounded-xl pl-9 text-sm" />
      </div>
      {q.trim().length >= 2 && (
        <div className="overflow-hidden rounded-xl border border-border">
          {loading && shown.length === 0 ? (
            <div className="space-y-1.5 p-2">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-4/5" />
            </div>
          ) : shown.length === 0 ? (
            <p className="px-3 py-3 text-center text-xs text-muted-foreground">ไม่พบในรายชื่อนักศึกษา — พิมพ์รหัส/อีเมลแล้วเพิ่มเองได้ในช่องด้านล่าง</p>
          ) : (
            <>
              {notChosen.length > 1 && (
                <button
                  type="button"
                  onClick={() => onAdd(notChosen.map((p) => p.studentId))}
                  className="flex w-full items-center gap-1.5 border-b border-border bg-muted/40 px-3 py-2 text-left text-xs font-bold text-primary hover:bg-muted"
                >
                  <Plus className="h-3.5 w-3.5" />
                  เพิ่มทั้งหมดที่พบ ({notChosen.length} คน)
                </button>
              )}
              <ul className="max-h-60 divide-y divide-border overflow-y-auto">
                {shown.map((p) => {
                  const added = chosen.has(p.studentId);
                  return (
                    <li key={p.studentId}>
                      <button
                        type="button"
                        disabled={added}
                        onClick={() => onAdd([p.studentId])}
                        className={cn('flex w-full items-center gap-3 px-3 py-2 text-left text-sm', added ? 'cursor-default opacity-60' : 'hover:bg-muted/60')}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{p.name || '(ไม่มีชื่อ)'}</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {p.studentId}
                            {p.cohort ? ` · รหัส ${p.cohort}` : ''}
                          </span>
                        </span>
                        {added ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                            <Check className="h-3.5 w-3.5" /> เลือกแล้ว
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-primary">
                            <Plus className="h-3.5 w-3.5" /> เพิ่ม
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default PersonPicker;

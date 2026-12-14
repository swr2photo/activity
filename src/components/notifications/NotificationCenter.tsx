"use client";

import { useMemo, useState } from "react";
import { Bell, CheckCheck, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { clearHistory, markAllRead, useNotifications, type NoticeVariant } from "@/lib/notify";
import SccMascot from "@/components/graphics/SccMascot";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type FeedItem = {
  id: string;
  title: string;
  message?: string;
  at: number;
  unread?: boolean;
  /** กดแล้วไปหน้าที่เกี่ยวข้อง (เช่น บัตรเข้างาน / แบบประเมิน) */
  href?: string | null;
};

const rtf = new Intl.RelativeTimeFormat("th", { numeric: "auto" });
const ago = (t: number) => {
  const s = Math.round((t - Date.now()) / 1000);
  if (Math.abs(s) < 45) return "เมื่อสักครู่";
  const m = Math.round(s / 60);
  if (Math.abs(m) < 60) return rtf.format(m, "minute");
  const h = Math.round(m / 60);
  if (Math.abs(h) < 24) return rtf.format(h, "hour");
  return rtf.format(Math.round(h / 24), "day");
};

const ITEM_BADGE: Record<NoticeVariant, string> = {
  success: "bg-emerald-500/12 ring-emerald-400/25",
  error: "bg-rose-500/12 ring-rose-400/25",
  warning: "bg-amber-500/14 ring-amber-400/30",
  info: "bg-sky-500/12 ring-sky-400/25",
  loading: "bg-primary/12 ring-primary/25",
  default: "bg-primary/12 ring-primary/25",
};

type Props = {
  /** compact = ปุ่มเล็กในแถบสถานะ, icon = ปุ่มกระดิ่งใน header/navbar */
  variant?: "icon" | "compact";
  /** รายการจากระบบ (เช่น adminNotifications ใน Firestore) */
  feed?: FeedItem[];
  feedUnread?: number;
  onOpen?: () => void;
  /** เรียกตอนปิดเมนู (เช่น บันทึกว่าอ่านแล้ว) */
  onClose?: () => void;
  className?: string;
  align?: "start" | "end" | "center";
  side?: "top" | "bottom";
  /** เปิด/ปิดจากภายนอก (เช่น เมนู "ฉัน" บนมือถือ) */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** ซ่อนปุ่มกระดิ่ง (ใช้เป็นจุดยึดตำแหน่งหน้าต่างอย่างเดียว) */
  triggerHidden?: boolean;
};

/** ศูนย์แจ้งเตือน — ดูย้อนหลังทุกข้อความที่เคยแสดงในแถบสถานะ (+ รายการจากระบบ) */
export default function NotificationCenter({
  variant = "icon",
  feed,
  feedUnread = 0,
  onOpen,
  onClose,
  className,
  align = "end",
  side,
  open,
  onOpenChange,
  triggerHidden = false,
}: Props) {
  const { history } = useNotifications();
  const [tab, setTab] = useState<"session" | "feed">(feed ? "feed" : "session");
  const unread = useMemo(() => history.filter((n) => !n.read).length, [history]);
  const total = unread + feedUnread;

  return (
    <DropdownMenu
      {...(open !== undefined ? { open } : {})}
      onOpenChange={(open) => {
        onOpenChange?.(open);
        if (open) {
          // มีแจ้งเตือนใหม่จากระบบ (หรือยังไม่มีประวัติในหน้านี้) → เปิดแท็บ "จากระบบ" ให้เลย
          if (feed && (feedUnread > 0 || history.length === 0)) setTab("feed");
          onOpen?.();
        } else {
          markAllRead();
          onClose?.();
        }
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={total > 0 ? `การแจ้งเตือน ${total} รายการใหม่` : "การแจ้งเตือน"}
          {...(triggerHidden ? { tabIndex: -1, "aria-hidden": true } : {})}
          className={cn(
            "motion-trigger relative flex shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
            variant === "compact" ? "h-7 gap-1.5 px-2 text-xs font-semibold" : "h-10 w-10",
            className,
            // ปุ่มซ่อน (ยึดตำแหน่งหน้าต่างแจ้งเตือน) ต้องลอยทับช่อง ไม่กินพื้นที่ — ใส่ท้ายสุดให้ชนะ relative / h-10 w-10
            triggerHidden && "pointer-events-none absolute inset-0 h-full w-full opacity-0"
          )}
        >
          <Bell className={cn("mi mi-ring", variant === "compact" ? "h-3.5 w-3.5" : "h-5 w-5", total > 0 && "mi-loop text-primary")} />
          {variant === "compact" && <span className="hidden sm:inline">ประวัติ</span>}
          {total > 0 && (
            <span
              key={total}
              className={cn(
                "flex animate-pop-in items-center justify-center rounded-full bg-rose-500 font-bold tabular-nums text-white",
                variant === "compact"
                  ? "h-4 min-w-4 px-1 text-[10px]"
                  : "absolute -right-0.5 -top-0.5 h-[18px] min-w-[18px] border-2 border-[var(--page-card-solid)] px-1 text-[10px]"
              )}
            >
              {total > 99 ? "99+" : total}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align={align}
        side={side}
        sideOffset={8}
        className="w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl p-0"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <p className="font-display text-sm font-bold">การแจ้งเตือน</p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={markAllRead}
              className="motion-trigger flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <CheckCheck className="mi mi-pop h-3.5 w-3.5" />
              อ่านแล้ว
            </button>
            {tab === "session" && history.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                aria-label="ล้างประวัติ"
                className="motion-trigger flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-rose-500/10 hover:text-rose-500"
              >
                <Trash2 className="mi mi-wiggle h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {feed && (
          <div className="flex gap-1 border-b border-border p-1.5">
            {(
              [
                { key: "feed", label: "จากระบบ", count: feedUnread },
                { key: "session", label: "ล่าสุดในเครื่องนี้", count: unread },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors",
                  tab === t.key ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted"
                )}
              >
                {t.label}
                {t.count > 0 && (
                  <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">{t.count}</span>
                )}
              </button>
            ))}
          </div>
        )}

        <div className="max-h-[min(60vh,380px)] overflow-y-auto overscroll-contain">
          {tab === "feed" && feed ? (
            feed.length === 0 ? (
              <Empty />
            ) : (
              <ul className="stagger divide-y divide-border">
                {feed.map((n, i) => (
                  <li key={n.id} style={{ "--i": i } as React.CSSProperties} className="flex items-start gap-3 px-4 py-3">
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1", n.unread ? ITEM_BADGE.info : "bg-muted/70 ring-border")}>
                      <SccMascot mood="info" variant="bust" animate={false} className="h-8 w-8" />
                    </span>
                    <div className="min-w-0 flex-1">
                      {n.href ? (
                        <a href={n.href} className="text-sm font-semibold leading-snug hover:text-primary hover:underline">
                          {n.title}
                        </a>
                      ) : (
                        <p className="text-sm font-semibold leading-snug">{n.title}</p>
                      )}
                      {n.message && <p className="mt-0.5 text-xs text-muted-foreground">{n.message}</p>}
                      <p className="mt-1 text-[11px] text-muted-foreground/80">{ago(n.at)}</p>
                    </div>
                    {n.unread && <span aria-label="ยังไม่อ่าน" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />}
                  </li>
                ))}
              </ul>
            )
          ) : history.length === 0 ? (
            <Empty />
          ) : (
            <ul className="stagger divide-y divide-border">
              {history.map((n, i) => (
                <li
                  key={n.id}
                  style={{ "--i": i } as React.CSSProperties}
                  className={cn("flex items-start gap-3 px-4 py-3", !n.read && "bg-primary/[0.04]")}
                >
                  <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1", ITEM_BADGE[n.variant])}>
                    <SccMascot mood={n.variant} variant="bust" animate={false} className="h-8 w-8" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold leading-snug">{n.title}</p>
                    {n.description && <p className="mt-0.5 text-xs text-muted-foreground">{n.description}</p>}
                    <p className="mt-1 text-[11px] text-muted-foreground/80">{ago(n.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Empty() {
  return (
    <div className="flex flex-col items-center gap-1.5 px-5 py-8 text-center">
      <SccMascot mood="sleep" className="h-24 w-24" />
      <p className="font-display text-sm font-bold text-foreground">ยังไม่มีการแจ้งเตือน</p>
      <p className="max-w-[220px] text-xs leading-relaxed text-muted-foreground">
        พักผ่อนสบาย ๆ ได้เลย หากมีข่าวสารหรืออัปเดตใหม่ น้อง SCC จะรีบมาบอกทันที
      </p>
    </div>
  );
}

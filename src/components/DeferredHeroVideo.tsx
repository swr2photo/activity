"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { heroObjectPositionClass, type HeroCoverPosition } from "@/lib/heroCover";

type DeferredHeroVideoProps = {
  src: string;
  poster: string;
  position?: HeroCoverPosition;
  /** โหลดทันทีโดยไม่รอ idle (ใช้สำหรับตัวอย่างในหน้า Admin) */
  immediate?: boolean;
  /** ผู้ใช้กดหยุดชั่วคราวเอง */
  paused?: boolean;
  onReady?: () => void;
  onError?: () => void;
  className?: string;
};

type NavigatorWithConnection = Navigator & {
  connection?: { saveData?: boolean; effectiveType?: string };
};

/**
 * วิดีโอพื้นหลัง hero
 * - โหลดหลังหน้าแรกพร้อม และข้ามบน Save-Data / 2G / reduced-motion (ยกเว้น immediate preview)
 * - หยุดเล่นเมื่อเลื่อนพ้นจอ สลับแท็บ หรือผู้ใช้กดหยุดเอง (ประหยัด CPU/GPU)
 * - ค่อย ๆ fade-in เมื่อเฟรมแรกพร้อม ไม่กระพริบทับภาพปก
 */
export default function DeferredHeroVideo({
  src,
  poster,
  position = "center",
  immediate = false,
  paused = false,
  onReady,
  onError,
  className,
}: DeferredHeroVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [idleReady, setIdleReady] = useState(false);
  const [playingSrc, setPlayingSrc] = useState<string | null>(null);

  const shouldLoad = immediate || idleReady;
  const playing = playingSrc === src;

  useEffect(() => {
    if (immediate) return;

    const nav = navigator as NavigatorWithConnection;
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const slowNetwork = /(^|-)2g$/.test(nav.connection?.effectiveType ?? "");

    if (nav.connection?.saveData || prefersReducedMotion || slowNetwork) {
      return;
    }

    const start = () => setIdleReady(true);
    const w = window as typeof window & {
      requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    if (w.requestIdleCallback) {
      const idleId = w.requestIdleCallback(start, { timeout: 900 });
      return () => w.cancelIdleCallback?.(idleId);
    }

    const timeoutId = window.setTimeout(start, 350);
    return () => window.clearTimeout(timeoutId);
  }, [immediate]);

  // เล่นเฉพาะตอนมองเห็น แท็บ active และไม่ได้ถูกผู้ใช้กดหยุด
  useEffect(() => {
    const video = videoRef.current;
    if (!shouldLoad || !video) return;

    let visible = true;
    const sync = () => {
      if (!paused && visible && document.visibilityState === "visible") {
        void video.play().catch(() => {});
      } else {
        video.pause();
      }
    };

    sync();

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        sync();
      },
      { threshold: 0.05 }
    );
    io.observe(video);
    document.addEventListener("visibilitychange", sync);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [shouldLoad, paused, src]);

  return (
    <video
      key={src}
      ref={videoRef}
      loop
      muted
      playsInline
      autoPlay={immediate && !paused}
      preload={shouldLoad ? "metadata" : "none"}
      poster={poster}
      aria-hidden="true"
      tabIndex={-1}
      onPlaying={() => {
        setPlayingSrc(src);
        onReady?.();
      }}
      onError={() => onError?.()}
      className={cn(
        "absolute inset-0 h-full w-full object-cover transition-opacity duration-700",
        heroObjectPositionClass(position),
        playing ? "opacity-100" : "opacity-0",
        className
      )}
    >
      {shouldLoad ? <source src={src} /> : null}
    </video>
  );
}

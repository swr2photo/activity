"use client";

import React, { useState } from "react";
import Image from "next/image";
import { Pause, Play } from "lucide-react";
import DeferredHeroVideo from "@/components/DeferredHeroVideo";
import {
  DEFAULT_HERO_IMAGE,
  heroObjectPositionClass,
  isOptimizableNextImage,
  type HeroCoverOverlay,
  type ResolvedHeroCover,
} from "@/lib/heroCover";
import { cn } from "@/lib/utils";

type HeroCoverProps = {
  cover: ResolvedHeroCover;
  /** โหมด preview ขนาดเล็กในหน้าตั้งค่าแอดมิน */
  preview?: boolean;
  /** แสดงปุ่มหยุด/เล่นวิดีโอพื้นหลัง (มุมขวาล่าง) */
  showVideoControls?: boolean;
  className?: string;
};

const OVERLAY_CLASSES: Record<
  HeroCoverOverlay,
  { wash: string; radial: string; top: string }
> = {
  light: {
    wash: "bg-gradient-to-b from-slate-950/62 via-slate-950/46 to-slate-950/68",
    radial: "bg-[radial-gradient(ellipse_78%_72%_at_50%_52%,rgba(7,15,32,0.42)_0%,rgba(7,15,32,0.12)_100%)]",
    top: "bg-gradient-to-b from-slate-950/55 via-slate-950/15 to-transparent",
  },
  medium: {
    wash: "bg-gradient-to-b from-slate-950/72 via-slate-950/58 to-slate-950/78",
    radial: "bg-[radial-gradient(ellipse_78%_72%_at_50%_52%,rgba(7,15,32,0.52)_0%,rgba(7,15,32,0.18)_100%)]",
    top: "bg-gradient-to-b from-slate-950/64 via-slate-950/20 to-transparent",
  },
  strong: {
    wash: "bg-gradient-to-b from-slate-950/84 via-slate-950/72 to-slate-950/88",
    radial: "bg-[radial-gradient(ellipse_78%_72%_at_50%_52%,rgba(7,15,32,0.62)_0%,rgba(7,15,32,0.28)_100%)]",
    top: "bg-gradient-to-b from-slate-950/76 via-slate-950/30 to-transparent",
  },
};

/**
 * เลเยอร์ภาพ/วิดีโอปกเต็มกรอบแบบ Cinematic พร้อมไล่เฉดอ่านข้อความชัดในทุกภาพและทุกธีม
 */
export default function HeroCover({
  cover,
  preview = false,
  showVideoControls = !preview,
  className,
}: HeroCoverProps) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const [failedVideoUrl, setFailedVideoUrl] = useState<string | null>(null);
  const [readyVideoUrl, setReadyVideoUrl] = useState<string | null>(null);
  const [pausedVideoUrl, setPausedVideoUrl] = useState<string | null>(null);

  const rawImage = cover.mode === "video" ? cover.posterUrl : cover.imageUrl;
  const activeImage =
    !rawImage || failedImageUrl === rawImage ? DEFAULT_HERO_IMAGE : rawImage;
  const posClass = heroObjectPositionClass(cover.position);
  const overlay = OVERLAY_CLASSES[cover.overlay] ?? OVERLAY_CLASSES.medium;
  const useNextImage = isOptimizableNextImage(activeImage);

  const videoUrl = cover.mode === "video" ? cover.videoUrl : undefined;
  const isVideoActive = Boolean(videoUrl) && failedVideoUrl !== videoUrl;
  const videoReady = Boolean(videoUrl) && readyVideoUrl === videoUrl;
  const userPaused = Boolean(videoUrl) && pausedVideoUrl === videoUrl;

  return (
    <>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 -z-[1] overflow-hidden bg-[#050914]",
          className
        )}
      >
        {/* เลเยอร์ 1: ภาพปกหลัก (หรือภาพโปสเตอร์ระหว่างรอวิดีโอโหลด) */}
        {useNextImage ? (
          <Image
            src={activeImage}
            alt=""
            fill
            priority={!preview}
            fetchPriority={preview ? "auto" : "high"}
            sizes={preview ? "(max-width: 768px) 100vw, 760px" : "100vw"}
            onError={() => {
              if (rawImage && activeImage !== DEFAULT_HERO_IMAGE) {
                setFailedImageUrl(rawImage);
              }
            }}
            className={cn(
              "object-cover transition-transform duration-1000",
              posClass,
              !preview && "scale-[1.01]"
            )}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={activeImage}
            alt=""
            fetchPriority={preview ? "auto" : "high"}
            decoding="async"
            onError={() => {
              if (rawImage && activeImage !== DEFAULT_HERO_IMAGE) {
                setFailedImageUrl(rawImage);
              }
            }}
            className={cn(
              "absolute inset-0 h-full w-full object-cover",
              posClass,
              !preview && "scale-[1.01]"
            )}
          />
        )}

        {/* เลเยอร์ 2: วิดีโอพื้นหลัง (เมื่อตั้งค่าเป็นโหมดวิดีโอ) */}
        {isVideoActive && videoUrl ? (
          <DeferredHeroVideo
            src={videoUrl}
            poster={activeImage}
            position={cover.position}
            immediate={preview}
            paused={userPaused}
            onReady={() => setReadyVideoUrl(videoUrl)}
            onError={() => setFailedVideoUrl(videoUrl)}
          />
        ) : null}

        {/* เลเยอร์ 3: ไล่เฉดสมดุลทั้งกรอบ — ให้หัวข้อกลางภาพและช่องค้นหาอ่านชัดทุกพื้นหลัง */}
        <div className={cn("absolute inset-0", overlay.wash)} />
        <div className={cn("absolute inset-0", overlay.radial)} />
        <div className={cn("absolute inset-x-0 top-0 h-[36%]", overlay.top)} />

        {/* แสงโทนแบรนด์อ่อน ๆ เชื่อมบรรยากาศ PSU SCC */}
        <div
          className="absolute inset-0 opacity-75"
          style={{
            background:
              "radial-gradient(50% 65% at 50% 100%, rgba(11, 99, 206, 0.22) 0%, transparent 72%), radial-gradient(40% 50% at 82% 15%, rgba(14, 165, 233, 0.14) 0%, transparent 70%)",
          }}
        />
      </div>

      {/* ปุ่มหยุด/เล่นวิดีโอพื้นหลัง — ซ่อนอัตโนมัติในโหมดภาพหรือ preview */}
      {isVideoActive && videoUrl && videoReady && showVideoControls ? (
        <button
          type="button"
          onClick={() => setPausedVideoUrl((prev) => (prev === videoUrl ? null : videoUrl))}
          aria-label={userPaused ? "เล่นวิดีโอพื้นหลัง" : "หยุดวิดีโอพื้นหลัง"}
          title={userPaused ? "เล่นวิดีโอพื้นหลัง" : "หยุดวิดีโอพื้นหลัง"}
          className="absolute bottom-4 right-4 z-10 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-slate-950/45 text-white/90 shadow-lg backdrop-blur-md transition-all hover:scale-105 hover:border-white/45 hover:bg-slate-950/65 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:bottom-5 md:right-6"
        >
          {userPaused ? (
            <Play className="h-4 w-4 translate-x-[1px] fill-current" />
          ) : (
            <Pause className="h-4 w-4 fill-current" />
          )}
        </button>
      ) : null}
    </>
  );
}

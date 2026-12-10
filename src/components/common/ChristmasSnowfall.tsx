'use client';

import React, { useEffect, useRef } from 'react';

type Flake = {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  alpha: number;
  crystal: boolean;
  angle: number;
  spin: number;
  hueTint: number;
};

type Glint = {
  side: 'left' | 'right';
  t: number; // 0..1 ตำแหน่งตามแนวสันกองหิมะ
  phase: number;
  speed: number;
  size: number;
};

function createFlake(w: number, h: number, randomY: boolean): Flake {
  const layer = Math.random();
  if (layer < 0.48) {
    return {
      x: Math.random() * w,
      y: randomY ? Math.random() * h : -10,
      r: 1.3 + Math.random() * 1.4,
      vy: 16 + Math.random() * 18,
      vx: -4 + Math.random() * 8,
      swayAmp: 8 + Math.random() * 12,
      swayFreq: 0.4 + Math.random() * 0.5,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.35 + Math.random() * 0.3,
      crystal: false,
      angle: 0,
      spin: 0,
      hueTint: Math.random() < 0.5 ? 0 : 1,
    };
  }
  if (layer < 0.84) {
    return {
      x: Math.random() * w,
      y: randomY ? Math.random() * h : -14,
      r: 2.4 + Math.random() * 1.8,
      vy: 28 + Math.random() * 24,
      vx: -6 + Math.random() * 12,
      swayAmp: 14 + Math.random() * 18,
      swayFreq: 0.5 + Math.random() * 0.6,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.5 + Math.random() * 0.32,
      crystal: false,
      angle: 0,
      spin: 0,
      hueTint: Math.random() < 0.4 ? 0 : 1,
    };
  }
  return {
    x: Math.random() * w,
    y: randomY ? Math.random() * h : -20,
    r: 5.5 + Math.random() * 4.2,
    vy: 24 + Math.random() * 22,
    vx: -5 + Math.random() * 10,
    swayAmp: 18 + Math.random() * 22,
    swayFreq: 0.35 + Math.random() * 0.45,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.52 + Math.random() * 0.34,
    crystal: true,
    angle: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.7,
    hueTint: Math.random() < 0.35 ? 0 : 1,
  };
}

/** วาดเกล็ดหิมะ 6 แฉกแบบละเอียด */
function drawCrystal(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    ctx.moveTo(0, 0);
    ctx.lineTo(cos * r, sin * r);

    const bx = cos * r * 0.62;
    const by = sin * r * 0.62;
    const br = r * 0.32;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a + 0.58) * br, by + Math.sin(a + 0.58) * br);
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a - 0.58) * br, by + Math.sin(a - 0.58) * br);
  }
  ctx.stroke();
}

/** คำนวณความสูงของกองหิมะด้านข้าง ณ ตำแหน่ง x (ลาดลงสู่ศูนย์ตรงกลางเพื่อไม่บังเนื้อหา) */
function sideDriftHeightAt(x: number, w: number, baseH: number, span: number): number {
  if (x < span) {
    const u = 1 - x / span; // 1 ที่ขอบซ้าย → 0 ที่ระยะ span
    return baseH * (u * u * (3 - 2 * u)) * (0.85 + 0.15 * Math.sin(u * Math.PI * 1.4));
  }
  const distRight = w - x;
  if (distRight < span) {
    const u = 1 - distRight / span;
    return baseH * (u * u * (3 - 2 * u)) * (0.85 + 0.15 * Math.cos(u * Math.PI * 1.25));
  }
  return 0;
}

/** วาดกองหิมะนุ่ม ๆ สะสมตามมุมล่างซ้าย–ขวา และขอบข้าง (ไม่บังส่วนกลางและแถบเมนู) */
function drawSideSnowdrifts(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isDark: boolean,
  leftGain: number,
  rightGain: number,
  glints: readonly Glint[],
  tSec: number
) {
  const isMobile = w < 640;
  const span = Math.min(isMobile ? w * 0.36 : w * 0.28, isMobile ? 165 : 340);
  const baseLeftH = (isMobile ? 22 : 34) + leftGain;
  const baseRightH = (isMobile ? 24 : 38) + rightGain;

  const drawBank = (side: 'left' | 'right', peakH: number, bankSpan: number, layer: 'back' | 'front') => {
    const isLeft = side === 'left';
    const scaleH = layer === 'back' ? 1.18 : 1;
    const scaleW = layer === 'back' ? 1.12 : 1;
    const bh = peakH * scaleH;
    const bw = bankSpan * scaleW;
    // ขอบหิมะไต่ขึ้นข้างจอเล็กน้อยให้ดูเหมือนกองหิมะริมขอบ
    const edgeClimb = layer === 'back' ? bh * 0.45 : bh * 0.25;

    ctx.beginPath();
    if (isLeft) {
      ctx.moveTo(0, h);
      ctx.lineTo(0, h - bh - edgeClimb);
      ctx.bezierCurveTo(
        bw * 0.18,
        h - bh * 1.05,
        bw * 0.42,
        h - bh * 0.62,
        bw * 0.68,
        h - bh * 0.26
      );
      ctx.bezierCurveTo(bw * 0.84, h - bh * 0.08, bw * 0.94, h - 1, bw, h);
    } else {
      ctx.moveTo(w, h);
      ctx.lineTo(w, h - bh - edgeClimb);
      ctx.bezierCurveTo(
        w - bw * 0.18,
        h - bh * 1.04,
        w - bw * 0.42,
        h - bh * 0.6,
        w - bw * 0.68,
        h - bh * 0.24
      );
      ctx.bezierCurveTo(w - bw * 0.84, h - bh * 0.08, w - bw * 0.94, h - 1, w - bw, h);
    }
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, h - bh - edgeClimb, 0, h);
    if (isDark) {
      if (layer === 'back') {
        grad.addColorStop(0, 'rgba(186, 224, 255, 0.22)');
        grad.addColorStop(1, 'rgba(148, 197, 255, 0.10)');
      } else {
        grad.addColorStop(0, 'rgba(240, 249, 255, 0.72)');
        grad.addColorStop(0.55, 'rgba(219, 238, 255, 0.52)');
        grad.addColorStop(1, 'rgba(186, 224, 255, 0.34)');
      }
    } else {
      if (layer === 'back') {
        grad.addColorStop(0, 'rgba(186, 226, 255, 0.48)');
        grad.addColorStop(1, 'rgba(219, 239, 255, 0.24)');
      } else {
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
        grad.addColorStop(0.65, 'rgba(236, 246, 255, 0.88)');
        grad.addColorStop(1, 'rgba(209, 233, 255, 0.78)');
      }
    }
    ctx.fillStyle = grad;
    ctx.fill();

    // เส้นขอบสันหิมะด้านบนบาง ๆ ให้ดูมีมิติแม้บนพื้นสีขาว
    if (layer === 'front') {
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.45)' : 'rgba(125, 196, 255, 0.55)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
  };

  // ชั้นหลัง (เงาสีฟ้าหิมะจาง ๆ) + ชั้นหน้า (กองหิมะขาวนุ่ม)
  drawBank('left', baseLeftH, span, 'back');
  drawBank('right', baseRightH, span, 'back');
  drawBank('left', baseLeftH, span, 'front');
  drawBank('right', baseRightH, span, 'front');

  // ประกายเกล็ดหิมะระยิบระยับเล็ก ๆ บนสันกองหิมะซ้าย–ขวา
  for (const g of glints) {
    const twinkle = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(tSec * g.speed + g.phase), 2);
    const isLeft = g.side === 'left';
    const x = isLeft ? g.t * span * 0.8 : w - g.t * span * 0.8;
    const peak = isLeft ? baseLeftH : baseRightH;
    const y = h - sideDriftHeightAt(x, w, peak, span) + 3;
    if (y >= h - 2) continue;

    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = isDark
      ? `rgba(255, 255, 255, ${(0.75 * twinkle).toFixed(3)})`
      : `rgba(96, 175, 245, ${(0.7 * twinkle).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-g.size, 0);
    ctx.lineTo(g.size, 0);
    ctx.moveTo(0, -g.size);
    ctx.lineTo(0, g.size);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * เอฟเฟกต์หิมะตกธีมคริสต์มาสทั่วทั้งเว็บไซต์ + กองหิมะสะสมตามขอบด้านข้างซ้าย–ขวา
 * - ไม่มีปุ่มลอยเปิด–ปิดเกะกะหน้าจอ
 * - ทำงานบน Canvas เดียว (`pointer-events-none`) ไม่บังการกดปุ่มใด ๆ และหยุดอัตโนมัติเมื่อสลับแท็บ
 */
export default function ChristmasSnowfall() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let isDark = document.documentElement.classList.contains('dark');
    let flakes: Flake[] = [];
    let leftGain = 0;
    let rightGain = 0;
    let rafId = 0;
    let lastTs = performance.now();

    const glints: Glint[] = Array.from({ length: 10 }, (_, idx) => ({
      side: idx % 2 === 0 ? 'left' : 'right',
      t: 0.08 + ((idx * 17) % 72) / 100,
      phase: idx * 1.3,
      speed: 1.2 + (idx % 4) * 0.45,
      size: 2.2 + (idx % 3) * 0.9,
    }));

    const targetCount = (w: number) => (w < 640 ? 38 : w < 1024 ? 54 : 74);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (reducedMotion) {
        ctx.clearRect(0, 0, width, height);
        drawSideSnowdrifts(ctx, width, height, isDark, 6, 6, glints, 0);
        return;
      }

      const want = targetCount(width);
      if (flakes.length === 0) {
        flakes = Array.from({ length: want }, () => createFlake(width, height, true));
      } else if (flakes.length < want) {
        while (flakes.length < want) flakes.push(createFlake(width, height, true));
      } else if (flakes.length > want) {
        flakes.length = want;
      }
    };

    resize();
    window.addEventListener('resize', resize, { passive: true });

    const themeObs = new MutationObserver(() => {
      isDark = document.documentElement.classList.contains('dark');
      if (reducedMotion) {
        ctx.clearRect(0, 0, width, height);
        drawSideSnowdrifts(ctx, width, height, isDark, 6, 6, glints, 0);
      }
    });
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    if (reducedMotion) {
      return () => {
        window.removeEventListener('resize', resize);
        themeObs.disconnect();
      };
    }

    const onVisibility = () => {
      if (!document.hidden) lastTs = performance.now();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const maxGain = 14;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden) return;

      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const tSec = now / 1000;

      ctx.clearRect(0, 0, width, height);

      const isMobile = width < 640;
      const span = Math.min(isMobile ? width * 0.36 : width * 0.28, isMobile ? 165 : 340);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.vy * dt;
        f.x += (f.vx + Math.sin(tSec * f.swayFreq + f.phase) * f.swayAmp) * dt;
        if (f.crystal) f.angle += f.spin * dt;

        // ตรวจว่าตกแตะกองหิมะด้านข้างซ้าย–ขวาแล้วหรือยัง → ค่อย ๆ สะสมสูงขึ้นเล็กน้อยแบบสมจริง
        const floorDrift = sideDriftHeightAt(
          f.x,
          width,
          f.x < width / 2 ? (isMobile ? 22 : 34) + leftGain : (isMobile ? 24 : 38) + rightGain,
          span
        );
        if (f.y > height - floorDrift + 4) {
          if (f.x < span && leftGain < maxGain) leftGain = Math.min(maxGain, leftGain + 0.14);
          else if (f.x > width - span && rightGain < maxGain) rightGain = Math.min(maxGain, rightGain + 0.14);
          flakes[i] = createFlake(width, height, false);
          continue;
        }
        if (f.x < -24) f.x = width + 20;
        else if (f.x > width + 24) f.x = -20;

        const rgb = isDark
          ? f.hueTint === 0
            ? '255, 255, 255'
            : '196, 236, 255'
          : f.hueTint === 0
            ? '96, 175, 245'
            : '56, 152, 236';

        if (f.crystal) {
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.angle);
          ctx.strokeStyle = `rgba(${rgb}, ${(isDark ? f.alpha : f.alpha * 0.72).toFixed(3)})`;
          ctx.lineWidth = 1.15;
          ctx.lineCap = 'round';
          drawCrystal(ctx, f.r);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${rgb}, ${(isDark ? f.alpha : f.alpha * 0.62).toFixed(3)})`;
          ctx.fill();
          if (!isDark && f.r >= 2.4) {
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r * 0.48, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 255, 255, ${(f.alpha * 0.85).toFixed(3)})`;
            ctx.fill();
          }
        }
      }

      // วาดกองหิมะด้านข้างทับด้านล่างให้ดูนุ่มเนียนเป็นชั้น
      drawSideSnowdrifts(ctx, width, height, isDark, leftGain, rightGain, glints, tSec);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      themeObs.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[45] print:hidden"
    />
  );
}

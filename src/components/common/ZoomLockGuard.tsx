'use client';

import { useEffect } from 'react';

const ALLOW_ZOOM_SELECTOR = '[data-allow-zoom], .reactEasyCrop_Container';

function isAllowedZoomTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(ALLOW_ZOOM_SELECTOR));
}

/**
 * ป้องกันการซูมหน้าจอทั้งบนมือถือ (pinch-zoom / Safari gesture)
 * และบนคอมพิวเตอร์ (Ctrl/Cmd + Scroll, Trackpad pinch, Ctrl/Cmd + +/-/0)
 * โดยยังคงเลื่อนขึ้น–ลง ซ้าย–ขวา และครอปรูปในหน้าแอดมินได้ตามปกติ
 */
export default function ZoomLockGuard() {
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if ((e.ctrlKey || e.metaKey) && !isAllowedZoomTarget(e.target)) {
        e.preventDefault();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const isZoomKey =
        e.key === '+' ||
        e.key === '=' ||
        e.key === '-' ||
        e.key === '_' ||
        e.key === '0' ||
        e.code === 'Equal' ||
        e.code === 'Minus' ||
        e.code === 'NumpadAdd' ||
        e.code === 'NumpadSubtract' ||
        e.code === 'Digit0' ||
        e.code === 'Numpad0';
      if (isZoomKey && !isAllowedZoomTarget(e.target)) {
        e.preventDefault();
      }
    };

    const onGesture = (e: Event) => {
      if (!isAllowedZoomTarget(e.target)) {
        e.preventDefault();
      }
    };

    const onTouchStartOrMove = (e: TouchEvent) => {
      if (e.touches.length > 1 && !isAllowedZoomTarget(e.target)) {
        e.preventDefault();
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown, { passive: false });
    document.addEventListener('gesturestart', onGesture, { passive: false });
    document.addEventListener('gesturechange', onGesture, { passive: false });
    document.addEventListener('gestureend', onGesture, { passive: false });
    document.addEventListener('touchstart', onTouchStartOrMove, { passive: false });
    document.addEventListener('touchmove', onTouchStartOrMove, { passive: false });

    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('gesturestart', onGesture);
      document.removeEventListener('gesturechange', onGesture);
      document.removeEventListener('gestureend', onGesture);
      document.removeEventListener('touchstart', onTouchStartOrMove);
      document.removeEventListener('touchmove', onTouchStartOrMove);
    };
  }, []);

  return null;
}

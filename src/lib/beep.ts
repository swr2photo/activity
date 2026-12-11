/** เสียงสั้น ๆ ผ่าน WebAudio (ไม่ต้องมีไฟล์เสียง) — ok = เสียงสูงสั้น / ไม่ ok = เสียงต่ำสองครั้ง */
let audioCtx: AudioContext | null = null;

export function beep(ok: boolean) {
  try {
    const W = window as typeof window & { webkitAudioContext?: typeof AudioContext };
    audioCtx ??= new (window.AudioContext || W.webkitAudioContext!)();
    const ctx = audioCtx;
    const play = (freq: number, start: number, dur: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + start);
      o.stop(ctx.currentTime + start + dur + 0.02);
    };
    if (ok) {
      play(1046, 0, 0.1);
      play(1568, 0.1, 0.16);
    } else {
      play(330, 0, 0.14);
      play(260, 0.18, 0.2);
    }
  } catch {
    /* ไม่มีเสียงก็ไม่เป็นไร */
  }
}

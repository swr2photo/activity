'use client';

/**
 * บัตรเข้างาน 3 มิติ (Three.js) — บัตร PVC หนาจริง มุมมน เจาะช่องร้อยสาย ผิวเคลือบเงา/ด้าน/โฮโลแกรม
 * ห้อยจากสายคล้องคอด้วยห่วงโลหะ แกว่งเบา ๆ ตามธรรมชาติ ลาก/แตะเพื่อเอียง–หมุนดูด้านหลัง
 * - ลวดลายหน้า/หลังมาจาก badgeArt.ts (ชุดเดียวกับภาพเรียบและไฟล์ PNG)
 * - หยุดเรนเดอร์เมื่อเลื่อนพ้นจอหรือสลับแท็บ (ประหยัดแบตมือถือ)
 */
import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CARD_THEMES, type CardDesign, type CardHolder } from '@/lib/eventCardDesign';
import {
  BADGE_H,
  BADGE_RADIUS,
  BADGE_SLOT,
  BADGE_W,
  drawBadgeBack,
  drawBadgeFront,
  drawHoloMask,
  isBadgeQrHit,
  type BadgeAssets,
} from './badgeArt';

export type Badge3DHandle = { flip: () => void };

type Props = {
  design: CardDesign;
  holder: CardHolder;
  assets: BadgeAssets;
  className?: string;
  /** เรียกเมื่อสร้าง WebGL ไม่ได้ / context หลุด → ให้หน้าเว็บสลับไปภาพเรียบ */
  onFail?: () => void;
  onFlipChange?: (back: boolean) => void;
  /** แตะโดน QR ด้านหน้า → ขยาย QR เต็มจอ (แตะที่อื่น = พลิกบัตรตามเดิม) */
  onQrTap?: () => void;
};

/** ขนาดบัตรในฉาก: กว้าง 2 หน่วย (≈ 54 มม.) หนา 0.03 (≈ 0.8 มม. ตามบัตร PVC จริง) */
const CARD_W = 2;
const K = CARD_W / BADGE_W;
const CARD_H = BADGE_H * K;
const THICK = 0.03;
const TEX_SCALE = 2;

/** รูปทรงบัตร (มุมมน + ช่องเจาะ) ในพิกัดฉาก จุดศูนย์กลางบัตร = (0,0), แกน y ชี้ขึ้น */
function cardShape() {
  const w = CARD_W / 2;
  const h = CARD_H / 2;
  const r = BADGE_RADIUS * K;
  const s = new THREE.Shape();
  s.moveTo(-w + r, -h);
  s.lineTo(w - r, -h);
  s.quadraticCurveTo(w, -h, w, -h + r);
  s.lineTo(w, h - r);
  s.quadraticCurveTo(w, h, w - r, h);
  s.lineTo(-w + r, h);
  s.quadraticCurveTo(-w, h, -w, h - r);
  s.lineTo(-w, -h + r);
  s.quadraticCurveTo(-w, -h, -w + r, -h);

  const sl = BADGE_SLOT;
  const sx = sl.x * K - w;
  const sw = sl.w * K;
  const sh = sl.h * K;
  const sy = h - sl.y * K - sh;
  const sr = sh / 2;
  const hole = new THREE.Path();
  hole.moveTo(sx + sr, sy);
  hole.lineTo(sx + sw - sr, sy);
  hole.absarc(sx + sw - sr, sy + sr, sr, -Math.PI / 2, Math.PI / 2, false);
  hole.lineTo(sx + sr, sy + sh);
  hole.absarc(sx + sr, sy + sr, sr, Math.PI / 2, (Math.PI * 3) / 2, false);
  s.holes.push(hole);
  return { shape: s, slot: { cx: sx + sw / 2, cy: sy + sh / 2, w: sw, h: sh } };
}

/** UV ตามกรอบบัตร (0–1) ให้ลวดลาย 640×1000 วางตรงตำแหน่ง */
function faceGeometry(shape: THREE.Shape) {
  const g = new THREE.ShapeGeometry(shape, 28);
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) + CARD_W / 2) / CARD_W;
    uv[i * 2 + 1] = (pos.getY(i) + CARD_H / 2) / CARD_H;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

function canvasTexture(draw: (ctx: CanvasRenderingContext2D) => void, colorSpace: THREE.ColorSpace, maxAniso: number) {
  const c = document.createElement('canvas');
  c.width = BADGE_W * TEX_SCALE;
  c.height = BADGE_H * TEX_SCALE;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = colorSpace;
  tex.anisotropy = maxAniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

/** ลายผ้าสายคล้อง: สีธีม + เส้นทอ + ตัวอักษรซ้ำ */
function strapTexture(color: string, accent: string, maxAniso: number) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 1024;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, color);
  g.addColorStop(0.5, accent);
  g.addColorStop(1, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 1024);
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = '#000';
  for (let y = 0; y < 1024; y += 3) ctx.fillRect(0, y, 128, 1);
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = '#fff';
  ctx.fillRect(10, 0, 3, 1024);
  ctx.fillRect(115, 0, 3, 1024);
  ctx.globalAlpha = 0.85;
  ctx.font = '800 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(64, 0);
  ctx.rotate(Math.PI / 2);
  for (let y = 60; y < 1024; y += 260) ctx.fillText('SCC EVENT', y, 12);
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const FINISH: Record<CardDesign['finish'], { roughness: number; clearcoat: number; clearcoatRoughness: number; iridescence: number }> = {
  gloss: { roughness: 0.4, clearcoat: 0.85, clearcoatRoughness: 0.08, iridescence: 0 },
  matte: { roughness: 0.78, clearcoat: 0.15, clearcoatRoughness: 0.6, iridescence: 0 },
  holo: { roughness: 0.4, clearcoat: 0.85, clearcoatRoughness: 0.07, iridescence: 1 },
};

type BuiltCard = { hanging: THREE.Group; straps: THREE.Group; front: THREE.Mesh; back: THREE.Mesh; dispose: () => void };

/** สร้างตัวบัตร + ห่วง/ตัวหนีบ (แกว่งตาม) และสายคล้อง (อยู่กับที่) ตามดีไซน์ */
function buildCard(design: CardDesign, holder: CardHolder, assets: BadgeAssets, maxAniso: number, swingY: number): BuiltCard {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(o: T) => {
    disposables.push(o);
    return o;
  };
  const { shape, slot } = cardShape();
  // บัตรพิเศษพื้นเข้ม: ลดเงาสะท้อนเคลือบ (ไม่ให้ดูเทาซีด) — รุ้งเฉพาะตราประทับ (ดู drawHoloMask)
  const fin = design.special ? { ...FINISH[design.finish], clearcoat: 0.45, clearcoatRoughness: 0.14, roughness: 0.5 } : FINISH[design.finish];
  const theme = CARD_THEMES[design.theme];
  const strapColors = design.special
    ? [holder.band?.color ?? design.special.colorFrom ?? theme.from, design.special.colorTo ?? theme.via]
    : [theme.from, theme.via];
  const frontTex = track(canvasTexture((ctx) => drawBadgeFront(ctx, design, holder, assets, { scale: TEX_SCALE, forTexture: true }), THREE.SRGBColorSpace, maxAniso));
  const backTex = track(canvasTexture((ctx) => drawBadgeBack(ctx, design, holder, assets, { scale: TEX_SCALE }), THREE.SRGBColorSpace, maxAniso));
  const holoTex = fin.iridescence ? track(canvasTexture((ctx) => drawHoloMask(ctx, design, { scale: 0.5 * TEX_SCALE }), THREE.NoColorSpace, 1)) : null;

  const faceMat = (map: THREE.Texture, holo: boolean) =>
    track(
      new THREE.MeshPhysicalMaterial({
        map,
        roughness: fin.roughness,
        metalness: 0,
        clearcoat: fin.clearcoat,
        clearcoatRoughness: fin.clearcoatRoughness,
        iridescence: holo ? fin.iridescence : 0,
        iridescenceIOR: 1.5,
        iridescenceThicknessRange: [180, 620],
        iridescenceMap: holo ? holoTex : null,
        specularIntensity: design.special ? 0.25 : 0.35,
        envMapIntensity: design.special ? 0.55 : 1,
      })
    );

  const bevel = 0.006;
  const bodyGeo = track(
    new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 28 })
  );
  bodyGeo.translate(0, 0, -THICK / 2);
  const edgeMat = track(new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.2 }));
  const body = new THREE.Mesh(bodyGeo, edgeMat);
  body.castShadow = true;

  const frontGeo = track(faceGeometry(shape));
  const front = new THREE.Mesh(frontGeo, faceMat(frontTex, true));
  front.position.z = THICK / 2 + bevel + 0.0006;
  const backGeo = track(faceGeometry(shape));
  backGeo.rotateY(Math.PI);
  const back = new THREE.Mesh(backGeo, faceMat(backTex, false));
  back.position.z = -(THICK / 2 + bevel + 0.0006);

  const card = new THREE.Group();
  card.add(body, front, back);
  // จุดหมุน = ห่วงที่ร้อยผ่านช่องเจาะ (บัตรแกว่งรอบจุดนี้)
  card.position.set(-slot.cx, -slot.cy - 0.16, 0);

  const hanging = new THREE.Group();
  hanging.add(card);
  const straps = new THREE.Group();

  if (design.lanyard) {
    const metal = track(new THREE.MeshPhysicalMaterial({ color: 0xd4d8de, metalness: 1, roughness: 0.22, clearcoat: 0.3 }));
    // ห่วงโลหะร้อยผ่านช่อง + ตัวหนีบ
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.105, 0.014, 16, 48)), metal);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(0, -0.07, 0);
    ring.castShadow = true;
    const clip = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.045, 0.16, 6, 16)), metal);
    clip.position.set(0, 0.1, 0);
    clip.castShadow = true;
    hanging.add(ring, clip);

    // สายคล้องคอสองเส้นจากตัวหนีบขึ้นไปพ้นขอบภาพ
    const strapMat = track(
      new THREE.MeshStandardMaterial({ map: track(strapTexture(strapColors[0], strapColors[1], maxAniso)), roughness: 0.92, metalness: 0, side: THREE.DoubleSide })
    );
    const strapGeo = track(new THREE.PlaneGeometry(0.2, 4.2, 1, 1));
    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(strapGeo, strapMat);
      strap.position.set(side * 0.38, swingY + 0.18 + 2.05, -0.02);
      strap.rotation.z = side * -0.17;
      strap.rotation.y = side * 0.12;
      strap.castShadow = true;
      straps.add(strap);
    }
  }

  return { hanging, straps, front, back, dispose: () => disposables.forEach((d) => d.dispose()) };
}

const Badge3D = forwardRef<Badge3DHandle, Props>(function Badge3D({ design, holder, assets, className, onFail, onFlipChange, onQrTap }, ref) {
  const hostRef = useRef<HTMLDivElement>(null);
  const flipRef = useRef<() => void>(() => {});
  const failRef = useRef(onFail);
  const flipCbRef = useRef(onFlipChange);
  const qrTapRef = useRef(onQrTap);
  useEffect(() => {
    failRef.current = onFail;
    flipCbRef.current = onFlipChange;
    qrTapRef.current = onQrTap;
  });

  useImperativeHandle(ref, () => ({ flip: () => flipRef.current() }), []);

  const apiRef = useRef<{ rebuild: (d: CardDesign, h: CardHolder, a: BadgeAssets) => void } | null>(null);
  const latest = useRef({ design, holder, assets });
  useEffect(() => {
    latest.current = { design, holder, assets };
  });

  // ── ตั้งค่าฉาก/เรนเดอร์/การโต้ตอบครั้งเดียว ──
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      failRef.current?.();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'pan-y';
    canvas.style.cursor = 'grab';
    canvas.setAttribute('role', 'img');
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.035);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.55;
    // หมุนแหล่งแสงสะท้อนให้พ้นมุมตรงหน้า → ตอนบัตรตรงสีคงที่ / เอียงแล้วจึงเห็นแสงวาบบนผิวเคลือบ
    scene.environmentRotation.set(0.55, 0.4, 0);

    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
    camera.position.set(0, 0.35, 8.6);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(-2.5, 4, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.radius = 6;
    keyLight.shadow.camera.left = -3;
    keyLight.shadow.camera.right = 3;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    scene.add(keyLight);
    const rim = new THREE.DirectionalLight(0xbfe3ff, 0.6);
    rim.position.set(3, 1, -3);
    scene.add(rim);

    // เงาบนผนังโปร่งใสด้านหลัง (เห็นเฉพาะเงา)
    const wallGeo = new THREE.PlaneGeometry(14, 14);
    const wallMat = new THREE.ShadowMaterial({ opacity: 0.16 });
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.z = -0.9;
    wall.receiveShadow = true;
    scene.add(wall);

    const swing = new THREE.Group();
    swing.position.set(0, CARD_H / 2 + 0.05, 0);
    scene.add(swing);
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    let current: BuiltCard | null = null;

    apiRef.current = {
      rebuild: (d, h, a) => {
        const next = buildCard(d, h, a, maxAniso, swing.position.y);
        if (current) {
          swing.remove(current.hanging);
          scene.remove(current.straps);
          current.dispose();
        }
        current = next;
        swing.add(next.hanging);
        scene.add(next.straps);
        canvas.setAttribute('aria-label', `บัตรเข้างาน 3 มิติของ ${h.nickname || h.name || h.serial} — ลากหรือแตะเพื่อหมุนดูด้านหลัง`);
      },
    };
    apiRef.current.rebuild(latest.current.design, latest.current.holder, latest.current.assets);

    // ── การโต้ตอบ: ลากหมุน / เอียงตามเมาส์ / แกว่งเอง (ระบบสปริง) ──
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const st = { rx: 0, ry: 0, rz: 0, vx: 0, vy: 0, vz: 0, ty: 0, face: 0, hoverX: 0, hoverY: 0 };
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let downX = 0;
    let downY = 0;
    let pointerId: number | null = null;

    const setFace = (face: number) => {
      st.face = face;
      st.ty = face * Math.PI;
      flipCbRef.current?.(Math.abs(face) % 2 === 1);
      start();
    };
    flipRef.current = () => setFace(st.face + 1);

    // แตะ/ชี้โดน QR บนหน้าบัตรหรือไม่ (ยิงเส้นจากกล้องไปหาด้านหน้า/หลังบัตร แล้วแปลง UV → พิกัดบัตร)
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hitsQr = (e: PointerEvent) => {
      if (!current) return false;
      const r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObjects([current.front, current.back], false)[0];
      if (!hit || hit.object !== current.front || !hit.uv) return false;
      return isBadgeQrHit(hit.uv.x * BADGE_W, (1 - hit.uv.y) * BADGE_H, latest.current.design);
    };
    const onDown = (e: PointerEvent) => {
      dragging = true;
      pointerId = e.pointerId;
      lastX = downX = e.clientX;
      lastY = downY = e.clientY;
      canvas.style.cursor = 'grabbing';
    };
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      st.hoverX = ((e.clientX - r.left) / r.width - 0.5) * 2;
      st.hoverY = ((e.clientY - r.top) / r.height - 0.5) * 2;
      if (!dragging && e.pointerType === 'mouse') canvas.style.cursor = qrTapRef.current && hitsQr(e) ? 'zoom-in' : 'grab';
      if (!dragging || e.pointerId !== pointerId) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      // ลากแนวนอนเป็นหลัก → จับ pointer ไว้ (ลากแนวตั้งยังเลื่อนหน้าได้บนมือถือ)
      if (Math.abs(e.clientX - downX) > 6 && !canvas.hasPointerCapture(e.pointerId)) canvas.setPointerCapture(e.pointerId);
      st.ry += dx * 0.012;
      st.vy = dx * 0.6;
      st.rx = THREE.MathUtils.clamp(st.rx + dy * 0.006, -0.5, 0.5);
    };
    const onUp = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== pointerId) return;
      dragging = false;
      pointerId = null;
      canvas.style.cursor = 'grab';
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (e.type === 'pointerup' && moved < 6) {
        // แตะโดน QR ด้านหน้า = ขยาย QR / แตะที่อื่น = พลิกบัตร
        if (qrTapRef.current && hitsQr(e)) qrTapRef.current();
        else setFace(st.face + 1);
      } else {
        // ปล่อยแล้วตกลงที่หน้าที่ใกล้ที่สุด (ตามแรงเหวี่ยง)
        setFace(Math.round((st.ry + st.vy * 0.25) / Math.PI));
      }
    };
    const onLeave = () => {
      st.hoverX = 0;
      st.hoverY = 0;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', onLeave);

    const onLost = (e: Event) => {
      e.preventDefault();
      failRef.current?.();
    };
    canvas.addEventListener('webglcontextlost', onLost);

    // ── ขนาด / มองเห็น / ลูปเรนเดอร์ ──
    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // ให้บัตรพอดีกรอบเสมอ (จอแคบถอยกล้องออก)
      // เผื่อขอบให้บัตรที่แกว่ง/เอียง (หมุนได้ราว ±12°) ไม่ล้นออกนอกกรอบ
      const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const fitH = CARD_H * 1.06 + 0.85;
      const fitW = CARD_W + CARD_H * 0.22 + 0.55;
      camera.position.z = Math.max(fitH / 2 / tan, fitW / 2 / tan / camera.aspect);
      camera.lookAt(0, 0.12, 0);
      camera.updateProjectionMatrix();
      start();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let visible = true;
    const io = new IntersectionObserver(([en]) => {
      visible = en.isIntersecting;
      start();
    });
    io.observe(host);

    let raf = 0;
    let last = performance.now();
    const t0 = last;
    const tick = (now: number) => {
      raf = 0;
      if (!visible || document.hidden) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - t0) / 1000;

      const idle = reduce ? 0 : 1;
      if (!dragging) {
        // สปริงหมุนกลับหน้าที่เลือก + เอียงตามเมาส์เล็กน้อย + แกว่งเองเบา ๆ
        const targetY = st.ty + st.hoverX * 0.18 + idle * Math.sin(t * 0.55) * 0.05;
        st.vy += (targetY - st.ry) * 38 * dt;
        st.vy *= Math.exp(-7.5 * dt);
        st.ry += st.vy * dt;
        const targetX = -st.hoverY * 0.12 + idle * Math.sin(t * 0.8 + 1) * 0.02;
        st.vx += (targetX - st.rx) * 30 * dt;
        st.vx *= Math.exp(-8 * dt);
        st.rx += st.vx * dt;
      }
      // แกว่งแบบลูกตุ้มรอบห่วง (รับแรงจากการหมุน)
      const targetZ = idle * Math.sin(t * 1.1) * 0.02 - st.vy * 0.01;
      st.vz += (targetZ - st.rz) * 22 * dt;
      st.vz *= Math.exp(-3.5 * dt);
      st.rz = THREE.MathUtils.clamp(st.rz + st.vz * dt, -0.12, 0.12);

      swing.rotation.set(st.rx, st.ry, st.rz);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    function start() {
      if (raf || !visible || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
    const onVis = () => start();
    document.addEventListener('visibilitychange', onVis);
    resize();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('webglcontextlost', onLost);
      current?.dispose();
      wallGeo.dispose();
      wallMat.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      apiRef.current = null;
      flipRef.current = () => {};
    };
  }, []);

  // ── ดีไซน์/ข้อมูลเปลี่ยน → สร้างตัวบัตรใหม่ (หน่วงเล็กน้อยระหว่างแอดมินพิมพ์) ──
  const firstBuild = useRef(true);
  useEffect(() => {
    if (firstBuild.current) {
      firstBuild.current = false;
      return;
    }
    const id = window.setTimeout(() => apiRef.current?.rebuild(design, holder, assets), 140);
    return () => window.clearTimeout(id);
  }, [design, holder, assets]);

  return <div ref={hostRef} className={className} />;
});

export default Badge3D;

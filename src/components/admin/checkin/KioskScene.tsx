'use client';

/**
 * ฉาก 3 มิติของตู้เช็กอิน (Three.js): บัตรลอย + ลำแสงสแกน + วงโคจร + อนุภาค
 * สถานะเปลี่ยนสี/ท่าทาง: idle (ฟ้า) · busy (อำพัน) · ok (เขียว + ชีพจร + พลิกบัตร) · error (แดง + สั่น)
 * หยุดเรนเดอร์เมื่อแท็บถูกซ่อน และลดการเคลื่อนไหวตาม prefers-reduced-motion
 */
import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type KioskState = 'idle' | 'busy' | 'ok' | 'error';

const COLORS: Record<KioskState, number> = {
  idle: 0x38bdf8,
  busy: 0xfbbf24,
  ok: 0x34d399,
  error: 0xfb7185,
};

/** ลายบัตรทั่วไป: ไล่สี + แผงขาว + ลาย QR สมมุติ (ไม่ใช่ข้อมูลจริง) */
function badgeTexture(maxAniso: number) {
  const W = 512;
  const H = 800;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#312e81');
  g.addColorStop(0.55, '#4f46e5');
  g.addColorStop(1, '#0ea5e9');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  for (let i = 0; i < 16; i++) {
    ctx.beginPath();
    for (let x = 0; x <= W; x += 6) {
      const y = 40 + i * 9 + 7 * Math.sin(x / 30 + i * 0.6);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(2,6,23,0.35)';
  ctx.beginPath();
  ctx.roundRect(W / 2 - 46, 24, 92, 18, 9);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '800 38px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ENTRY PASS', W / 2, 120);
  ctx.beginPath();
  ctx.roundRect(40, 170, W - 80, H - 230, 28);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  // ลาย QR สมมุติ (กำหนดค่าคงที่ ไม่สุ่มทุกครั้ง)
  const n = 25;
  const size = 300;
  const ox = (W - size) / 2;
  const oy = 300;
  const cell = size / n;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = '#0f172a';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const finder = (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
      if (finder) continue;
      if (rnd() > 0.52) ctx.fillRect(ox + x * cell, oy + y * cell, cell + 0.3, cell + 0.3);
    }
  }
  for (const [fx, fy] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]) {
    ctx.fillRect(ox + fx * cell, oy + fy * cell, cell * 7, cell * 7);
    ctx.fillStyle = '#fff';
    ctx.fillRect(ox + (fx + 1) * cell, oy + (fy + 1) * cell, cell * 5, cell * 5);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(ox + (fx + 2) * cell, oy + (fy + 2) * cell, cell * 3, cell * 3);
  }
  ctx.fillStyle = '#334155';
  ctx.font = '700 28px sans-serif';
  ctx.fillText('SCAN TO CHECK IN', W / 2, 250);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function roundedCard(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
}

export default function KioskScene({ state, className }: { state: KioskState; className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{ state: KioskState; since: number }>({ state, since: 0 });

  useEffect(() => {
    stateRef.current = { state, since: performance.now() };
  }, [state]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // ไม่มี WebGL → พื้นหลังไล่สีของตู้ยังแสดงตามปกติ
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    const canvas = renderer.domElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.6;
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0, 9);
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(-3, 4, 6);
    scene.add(key);

    const disposables: Array<{ dispose: () => void }> = [envRT, pmrem];
    const track = <T extends { dispose: () => void }>(o: T) => {
      disposables.push(o);
      return o;
    };

    // บัตร
    const shape = roundedCard(2, 3.125, 0.14);
    const bodyGeo = track(new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 20 }));
    bodyGeo.translate(0, 0, -0.02);
    const body = new THREE.Mesh(bodyGeo, track(new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.4, clearcoat: 0.6 })));
    const faceGeo = track(new THREE.ShapeGeometry(shape, 20));
    const pos = faceGeo.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = (pos.getX(i) + 1) / 2;
      uv[i * 2 + 1] = (pos.getY(i) + 3.125 / 2) / 3.125;
    }
    faceGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const face = new THREE.Mesh(
      faceGeo,
      track(
        new THREE.MeshPhysicalMaterial({
          map: track(badgeTexture(renderer.capabilities.getMaxAnisotropy())),
          roughness: 0.35,
          clearcoat: 1,
          clearcoatRoughness: 0.06,
          iridescence: 0.25,
        })
      )
    );
    face.position.z = 0.0295;
    const card = new THREE.Group();
    card.add(body, face);
    scene.add(card);

    // ลำแสงสแกน
    const beamMat = track(new THREE.MeshBasicMaterial({ color: COLORS.idle, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
    const beam = new THREE.Mesh(track(new THREE.PlaneGeometry(2.7, 0.05)), beamMat);
    const glowMat = track(new THREE.MeshBasicMaterial({ color: COLORS.idle, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }));
    const glow = new THREE.Mesh(track(new THREE.PlaneGeometry(2.7, 0.5)), glowMat);
    beam.add(glow);
    beam.position.z = 0.25;
    scene.add(beam);

    // วงโคจร
    const ringMat = track(new THREE.MeshBasicMaterial({ color: COLORS.idle, transparent: true, opacity: 0.55 }));
    const ringGeo = track(new THREE.TorusGeometry(2.45, 0.012, 8, 160));
    const rings = [0, 1, 2].map((i) => {
      const m = new THREE.Mesh(ringGeo, ringMat);
      m.rotation.set(Math.PI / 2.4 + i * 0.5, i * 0.9, 0);
      scene.add(m);
      return m;
    });

    // อนุภาค
    const COUNT = 360;
    const pts = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      const r = 3 + Math.random() * 3.5;
      const t = Math.random() * Math.PI * 2;
      const p = Math.acos(2 * Math.random() - 1);
      pts[i * 3] = r * Math.sin(p) * Math.cos(t);
      pts[i * 3 + 1] = r * Math.sin(p) * Math.sin(t) * 0.7;
      pts[i * 3 + 2] = r * Math.cos(p) - 2;
    }
    const ptGeo = track(new THREE.BufferGeometry());
    ptGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const ptMat = track(new THREE.PointsMaterial({ color: COLORS.idle, size: 0.035, transparent: true, opacity: 0.7, depthWrite: false }));
    const points = new THREE.Points(ptGeo, ptMat);
    scene.add(points);

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // ให้ทั้งบัตรและวงโคจรพอดีจอทั้งแนวตั้ง/แนวนอน
      const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.position.z = Math.max(5.6 / 2 / tan, 5.6 / 2 / tan / camera.aspect);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const color = new THREE.Color(COLORS.idle);
    const target = new THREE.Color();
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      const t = (now - t0) / 1000;
      const { state: st, since } = stateRef.current;
      const age = (now - since) / 1000;
      target.setHex(COLORS[st]);
      color.lerp(target, 0.12);
      beamMat.color.copy(color);
      glowMat.color.copy(color);
      ringMat.color.copy(color);
      ptMat.color.copy(color);

      const m = reduce ? 0.15 : 1;
      card.position.y = Math.sin(t * 1.1) * 0.08 * m;
      card.rotation.y = Math.sin(t * 0.45) * 0.32 * m;
      card.rotation.x = Math.sin(t * 0.7) * 0.05 * m;
      card.rotation.z = 0;
      if (st === 'ok' && age < 0.9 && !reduce) card.rotation.y += (age / 0.9) * Math.PI * 2; // พลิกฉลอง
      if (st === 'error' && age < 0.5 && !reduce) card.rotation.z = Math.sin(age * 60) * 0.06 * (1 - age / 0.5);

      const sweep = st === 'busy' ? 2.6 : 1.2;
      beam.position.y = Math.sin(t * sweep) * 1.45;
      beam.rotation.y = card.rotation.y;
      beamMat.opacity = st === 'ok' ? 0.25 : 0.75;

      const pulse = st === 'ok' && age < 1.2 ? 1 + Math.sin((age / 1.2) * Math.PI) * 0.18 : 1;
      rings.forEach((r, i) => {
        r.rotation.z = t * (0.12 + i * 0.05) * m;
        r.scale.setScalar(pulse);
      });
      ringMat.opacity = st === 'ok' ? 0.85 : 0.5;
      points.rotation.y = t * 0.03 * m;
      points.scale.setScalar(st === 'ok' && age < 1 ? 1 + age * 0.15 : 1);

      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    const start = () => {
      if (!raf && !document.hidden) raf = requestAnimationFrame(tick);
    };
    document.addEventListener('visibilitychange', start);
    start();

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', start);
      ro.disconnect();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, []);

  return <div ref={hostRef} className={className} />;
}

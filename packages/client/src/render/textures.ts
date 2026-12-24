import * as THREE from "three";
import type { Material } from "@echo/shared";

// Procedural canvas textures: no image downloads (TECH.md: initial download < 5 MB).

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvas(size: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, seed: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  draw(g, rng(seed));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = size >= 256 ? 8 : 4; // B16a: 8 for High's 256 px set; Low keeps the old 4
  return t;
}

/**
 * B16a: a tangent-space normal map from a colour texture's brightness (dark seams and pits read as grooves), so
 * the procedural surfaces catch the lights. `strength` scales the slopes.
 */
export function normalFrom(src: THREE.CanvasTexture, strength: number): THREE.DataTexture {
  const img = src.image as HTMLCanvasElement;
  const n = img.width;
  const px = img.getContext("2d")!.getImageData(0, 0, n, n).data;
  const h = (x: number, y: number): number => {
    const i = (((y + n) % n) * n + ((x + n) % n)) * 4;
    return (px[i]! * 0.299 + px[i + 1]! * 0.587 + px[i + 2]! * 0.114) / 255;
  };
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * n + x) * 4;
      out[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  const t = new THREE.DataTexture(out, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/**
 * B16a: a roughness map (green channel, as three.js reads it) from a texture's brightness: `base` roughness, and
 * darker texels (grime, seams) `spread` rougher, so polished floors shine in patches rather than evenly.
 */
export function roughnessFrom(src: THREE.CanvasTexture, base: number, spread: number): THREE.DataTexture {
  const img = src.image as HTMLCanvasElement;
  const n = img.width;
  const px = img.getContext("2d")!.getImageData(0, 0, n, n).data;
  const out = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const l = (px[i * 4]! * 0.299 + px[i * 4 + 1]! * 0.587 + px[i * 4 + 2]! * 0.114) / 255;
    const r = Math.max(0.04, Math.min(1, base + (0.5 - l) * spread));
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = Math.round(r * 255);
    out[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(out, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function noise(g: CanvasRenderingContext2D, r: () => number, size: number, base: number, spread: number, n = 2200): void {
  g.fillStyle = `rgb(${base},${base},${base})`;
  g.fillRect(0, 0, size, size);
  const count = Math.round(n * (size / 128) ** 2); // the same density at any texture size
  for (let i = 0; i < count; i++) {
    const v = Math.max(0, Math.min(255, base + (r() - 0.5) * spread));
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    g.fillRect(r() * size, r() * size, 1 + r() * 2, 1 + r() * 2);
  }
}


/**
 * The map's canvas textures at `S` px. B16a: High uses 256 (crisp panel seams up close; ~0.25 s to draw on a slow
 * CPU), Low keeps the old 128.
 */
export function makeTextures(S = 256): Record<Material, THREE.Texture> {
  const t = {
    floor: canvas(S, (g, r) => {
      noise(g, r, S, 120, 40);
      g.strokeStyle = "rgba(20,22,26,0.8)";
      g.lineWidth = 2;
      g.strokeRect(1, 1, S - 2, S - 2);
      g.strokeStyle = "rgba(255,255,255,0.05)";
      g.strokeRect(4, 4, S - 8, S - 8);
    }, 1),
    concrete: canvas(S, (g, r) => {
      noise(g, r, S, 150, 46, 3000);
      g.fillStyle = "rgba(0,0,0,0.25)";
      g.fillRect(0, S / 2 - 1, S, 2);
      g.fillRect(S / 2 - 1, 0, 2, S / 2);
      for (const [x, y] of [[10, 10], [S - 14, 10], [10, S / 2 + 10], [S - 14, S / 2 + 10]] as const) {
        g.fillStyle = "rgba(0,0,0,0.35)";
        g.beginPath();
        g.arc(x, y, 2, 0, Math.PI * 2);
        g.fill();
      }
    }, 2),
    wall: canvas(S, (g, r) => {
      noise(g, r, S, 165, 22, 1200);
      g.fillStyle = "rgba(0,0,0,0.22)";
      g.fillRect(0, 0, 2, S); // panel seams
      g.fillRect(0, 0, S, 2);
      g.fillStyle = "rgba(255,255,255,0.06)";
      g.fillRect(3, 3, S - 6, 1);
    }, 3),
    metal: canvas(S, (g, r) => {
      noise(g, r, S, 130, 30, 800);
      for (let y = 0; y < S; y += 2) {
        g.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.03})`;
        g.fillRect(0, y, S, 1);
      }
      g.strokeStyle = "rgba(0,0,0,0.5)";
      g.strokeRect(2, 2, S - 4, S - 4);
    }, 4),
    grate: canvas(S, (g, r) => {
      noise(g, r, S, 90, 20, 600);
      g.strokeStyle = "rgba(150,160,170,0.22)";
      g.lineWidth = 2;
      for (let i = -S; i < S * 2; i += S / 8) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i + S, S);
        g.stroke();
        g.beginPath();
        g.moveTo(i + S, 0);
        g.lineTo(i, S);
        g.stroke();
      }
    }, 5),
    crate: canvas(S, (g, r) => {
      noise(g, r, S, 110, 30, 900);
      g.globalCompositeOperation = "multiply";
      g.fillStyle = "#b9824a";
      g.fillRect(0, 0, S, S);
      g.globalCompositeOperation = "source-over";
      g.strokeStyle = "rgba(40,24,10,0.7)";
      g.lineWidth = 6;
      g.strokeRect(3, 3, S - 6, S - 6);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(S, S);
      g.stroke();
    }, 6),
    hazard: canvas(S, (g) => {
      g.fillStyle = "#d9a91a";
      g.fillRect(0, 0, S, S);
      g.fillStyle = "#1a1a1a";
      for (let i = -S; i < S * 2; i += S / 4) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i + S / 8, 0);
        g.lineTo(i + S / 8 + S, S);
        g.lineTo(i + S, S);
        g.fill();
      }
    }, 7),
    accent: canvas(16, (g) => {
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, 16, 16);
    }, 8),
    glass: canvas(16, (g) => {
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, 16, 16);
    }, 9),
  };
  return { ...t, console: t.metal }; // B16d: consoles are never drawn by the map mesh
}

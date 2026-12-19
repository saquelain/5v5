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
  t.anisotropy = 4;
  return t;
}

function noise(g: CanvasRenderingContext2D, r: () => number, size: number, base: number, spread: number, n = 2200): void {
  g.fillStyle = `rgb(${base},${base},${base})`;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < n; i++) {
    const v = Math.max(0, Math.min(255, base + (r() - 0.5) * spread));
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    g.fillRect(r() * size, r() * size, 1 + r() * 2, 1 + r() * 2);
  }
}

const S = 128;

export function makeTextures(): Record<Material, THREE.Texture> {
  return {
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
      for (let i = -S; i < S * 2; i += 16) {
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
      for (let i = -S; i < S * 2; i += 32) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i + 16, 0);
        g.lineTo(i + 16 + S, S);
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
}

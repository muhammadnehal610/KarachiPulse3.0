import * as THREE from "three";

/** Repeatable noise, so the model looks the same on every visit. */
export function random(seed: number) {
  let n = seed;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
}
function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D, r: () => number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!, random(w * 31 + h));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}
function speckle(
  c: CanvasRenderingContext2D,
  r: () => number,
  count: number,
  tones: string[],
  size = 2,
) {
  const { width, height } = c.canvas;
  for (let i = 0; i < count; i++) {
    c.fillStyle = tones[Math.floor(r() * tones.length)];
    const d = 1 + r() * size;
    c.fillRect(r() * width, r() * height, d, d);
  }
}
/** Asphalt, 10.5 m across and 12 m along, with three lanes. `wear` runs from 0 (new) to 1. */
const asphalt = (base: string, line: string, wear: number, lanes = 3) =>
  paint(256, 256, (c, r) => {
    c.fillStyle = base;
    c.fillRect(0, 0, 256, 256);
    speckle(c, r, 2600, ["#ffffff0d", "#00000022", "#ffffff14"]);
    for (let i = 0; i < wear * 16; i++) {
      c.fillStyle = r() > 0.5 ? "#00000015" : "#d8c8a512";
      c.fillRect(r() * 240, r() * 240, 12 + r() * 50, 8 + r() * 60);
    }
    c.fillStyle = line;
    c.fillRect(5, 0, 5, 256);
    c.fillRect(246, 0, 5, 256);
    for (let i = 1; i < lanes; i++) c.fillRect((256 / lanes) * i - 2, 20, 4, 96);
  });
export function textures() {
  return {
    fresh: asphalt("#34383f", "#f4f6f8", 0),
    worn: asphalt("#5d5e60", "#c9c5b688", 1),
    pair: asphalt("#55575a", "#d7d3c5aa", 0.8, 2),
    street: paint(64, 64, (c, r) => {
      c.fillStyle = "#77756f";
      c.fillRect(0, 0, 64, 64);
      speckle(c, r, 260, ["#ffffff12", "#0000001c"]);
    }),
    bus: paint(128, 256, (c, r) => {
      c.fillStyle = "#a2392f";
      c.fillRect(0, 0, 128, 256);
      speckle(c, r, 1100, ["#ffffff12", "#0000001f"]);
      c.fillStyle = "#f6f2ea";
      c.fillRect(3, 0, 4, 256);
      c.fillRect(121, 0, 4, 256);
      c.fillRect(61, 0, 2, 256);
      c.fillRect(65, 0, 2, 256);
    }),
    soil: paint(256, 256, (c, r) => {
      c.fillStyle = "#a08a68";
      c.fillRect(0, 0, 256, 256);
      speckle(c, r, 3200, ["#6d573a3d", "#d8c39a40", "#5a46302e"], 6);
      for (let i = 0; i < 7; i++) {
        c.fillStyle = "#6b563a30";
        c.fillRect(30 + i * 32 + r() * 8, 0, 6, 256);
      }
    }),
    land: paint(512, 512, (c, r) => {
      c.fillStyle = "#a69c88";
      c.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 140; i++) {
        c.fillStyle = r() > 0.5 ? "#8b836e22" : "#c2b89f22";
        c.beginPath();
        c.arc(r() * 512, r() * 512, 12 + r() * 60, 0, 7);
        c.fill();
      }
      speckle(c, r, 5000, ["#ffffff10", "#00000012"], 3);
    }),
    paving: paint(64, 64, (c) => {
      c.fillStyle = "#b9b1a2";
      c.fillRect(0, 0, 64, 64);
      c.strokeStyle = "#978f8066";
      for (let i = 0; i <= 4; i++) {
        c.strokeRect(0, i * 16, 64, 16);
        c.strokeRect(i * 16, 0, 16, 64);
      }
    }),
    ...windows(),
  };
}
/** Building walls: one tile is 6 windows across and 6 floors up. The second image is lit at night. */
function windows() {
  const dice = random(19);
  const cells = Array.from({ length: 36 }, dice);
  const draw = (night: boolean) =>
    paint(192, 192, (c) => {
      c.fillStyle = night ? "#000" : "#fff";
      c.fillRect(0, 0, 192, 192);
      cells.forEach((v, i) => {
        const x = (i % 6) * 32,
          y = Math.floor(i / 6) * 32;
        if (night) {
          if (v > 0.42) return;
          c.fillStyle = v > 0.16 ? "#ffc978" : "#dfe9ff";
        } else c.fillStyle = v > 0.5 ? "#6f7f8c" : "#84919b";
        c.fillRect(x + 9, y + 8, 14, 15);
        if (!night) {
          c.fillStyle = "#00000018";
          c.fillRect(x, y + 29, 32, 3);
        }
      });
    });
  return { walls: draw(false), lit: draw(true) };
}

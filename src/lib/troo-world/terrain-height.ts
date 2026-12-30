function fade(t: number) { return t * t * t * (t * (t * 6 - 15) + 10); }
function lerpN(a: number, b: number, t: number) { return a + t * (b - a); }
function grad(h: number, x: number, y: number) { const u = (h & 2) ? -x : x, v = (h & 1) ? -y : y; return u + v; }
const _p = new Uint8Array(512);
(() => {
  const s = Array.from({ length: 256 }, (_, i) => i);
  let seed = 42;
  for (let i = 255; i > 0; i--) { seed = (seed * 1664525 + 1013904223) & 0xffffffff; const j = Math.abs(seed) % (i + 1); [s[i], s[j]] = [s[j], s[i]]; }
  for (let i = 0; i < 512; i++) _p[i] = s[i & 255];
})();
function noise2(x: number, y: number) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
  const xf = x - Math.floor(x), yf = y - Math.floor(y);
  const u = fade(xf), v = fade(yf);
  return lerpN(lerpN(grad(_p[_p[X]+Y],xf,yf),grad(_p[_p[X+1]+Y],xf-1,yf),u),lerpN(grad(_p[_p[X]+Y+1],xf,yf-1),grad(_p[_p[X+1]+Y+1],xf-1,yf-1),u),v);
}
function fbm(x: number, y: number, o = 5) { let v=0,a=0.5,f=1,m=0; for(let i=0;i<o;i++){v+=noise2(x*f,y*f)*a;m+=a;a*=0.5;f*=2;} return v/m; }
export const FLAT_RADIUS = 120;
// Center City (0,0) + 4 plains further out so they feel like distinct areas (not edge of center)
export const PLAIN_CENTERS: [number, number][] = [[0, 0], [0, -95], [0, 95], [95, 0], [-95, 0]];

export function terrainHeight(x: number, z: number, stadiumDepress?: { pos: [number,number,number]; radius: number; depth: number }) {
  // Flat land is exactly zero before the stadium depression. Avoid evaluating
  // ten noise octaves per vertex when the result would be discarded.
  let h = 0;
  let minD = Infinity;
  for (const [cx, cz] of PLAIN_CENTERS) {
    const d = Math.sqrt((x - cx) ** 2 + (z - cz) ** 2);
    minD = Math.min(minD, d);
  }
  if (minD < FLAT_RADIUS) h = 0;
  else {
    const nx = x / 200 + 0.5, nz = z / 200 + 0.5;
    h = fbm(nx * 3, nz * 3) * 8 + fbm(nx * 7, nz * 7) * 2;
    const t = Math.min(1, (minD - FLAT_RADIUS) / 30);
    h *= t * t * (3 - 2 * t);
  }
  // Depression near stadium so terrain doesn't overlay it
  if (stadiumDepress) {
    const dx = x - stadiumDepress.pos[0], dz = z - stadiumDepress.pos[2];
    const dist = Math.sqrt(dx*dx + dz*dz);
    if (dist < stadiumDepress.radius) {
      const fade = Math.min(1, dist / stadiumDepress.radius);
      const depress = stadiumDepress.depth * (1 - fade * fade);
      h = Math.max(-1, h - depress);
    }
  }
  return h;
}

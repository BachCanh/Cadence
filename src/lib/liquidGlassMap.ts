/**
 * Procedural Snell's Law Convex-Bevel Displacement Map generator for Apple iOS 26 Liquid Glass.
 *
 * Uses a rounded-rectangle Signed Distance Field (SDF):
 * - Flat interior core (d >= bevelWidth): exact neutral (R=128, G=128) -> zero distortion of text/icons.
 * - Curved outer perimeter bevel (0 <= d < bevelWidth): smooth outward SDF normal mapped to
 *   inward convex lens displacement (dx, dy), encoded into R & G channels for <feDisplacementMap>.
 * - Cached in memory by quantized dimensions so resizing never thrashes CPU.
 */

export interface LiquidGlassMapParams {
  width: number;
  height: number;
  radius: number;
  bevelWidth?: number;
  ior?: number;
}

const mapCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 64;

function quantize(value: number, step: number, min: number, max: number): number {
  const clamped = Math.max(min, Math.min(max, value));
  return Math.max(min, Math.round(clamped / step) * step);
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function getLiquidGlassDisplacementMap({
  width,
  height,
  radius,
  bevelWidth = 14,
  ior = 1.48,
}: LiquidGlassMapParams): string | null {
  if (typeof document === 'undefined') return null;

  // Keep offscreen canvas compact while preserving exact aspect ratio for preserveAspectRatio="none"
  const maxDim = 320;
  const scaleFactor = Math.min(1, maxDim / Math.max(width, height, 1));
  const w = quantize(width * scaleFactor, 8, 32, maxDim);
  const h = quantize(height * scaleFactor, 8, 32, maxDim);
  const r = quantize(Math.min(radius * scaleFactor, w / 2, h / 2), 2, 4, Math.floor(Math.min(w, h) / 2));
  const bw = quantize(Math.min(bevelWidth * scaleFactor, w * 0.42, h * 0.42), 2, 4, 48);
  const iorKey = Math.round(ior * 100);

  const key = `${w}x${h}:${r}:${bw}:${iorKey}`;
  const cached = mapCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const imgData = ctx.createImageData(w, h);
  const data = imgData.data;

  const hx = w * 0.5;
  const hy = h * 0.5;
  const bx = Math.max(0, hx - r);
  const by = Math.max(0, hy - r);
  // Effective refractive strength derived from Snell's law (n - 1) / n
  const snellGain = clamp((ior - 1) / ior, 0.15, 0.85) * 1.9;

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - hy;
    const ay = Math.abs(py);
    const qy = ay - by;

    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hx;
      const ax = Math.abs(px);
      const qx = ax - bx;

      const ox = qx > 0 ? qx : 0;
      const oy = qy > 0 ? qy : 0;
      const distOut = Math.hypot(ox, oy);
      const distIn = Math.min(Math.max(qx, qy), 0);
      const sdf = distOut + distIn - r;

      // Distance inward from outer edge
      const d = -sdf;
      const idx = (y * w + x) * 4;

      if (d <= 0 || d >= bw) {
        // Neutral interior core (zero distortion) or outside boundary
        data[idx] = 128;
        data[idx + 1] = 128;
        data[idx + 2] = 128;
        data[idx + 3] = 255;
        continue;
      }

      // Compute exact unit outward normal of rounded rectangle SDF
      let nx = 0;
      let ny = 0;
      if (qx > 0 && qy > 0) {
        const len = distOut || 1;
        nx = (px < 0 ? -1 : 1) * (qx / len);
        ny = (py < 0 ? -1 : 1) * (qy / len);
      } else if (qx > qy) {
        nx = px < 0 ? -1 : 1;
        ny = 0;
      } else {
        nx = 0;
        ny = py < 0 ? -1 : 1;
      }

      // Smooth convex dome bevel curve: 0 at inner bevel boundary -> 1 at outer rim
      const t = 1 - d / bw;
      // Smoothstep-weighted convex power profile for clean optical bend without harsh crease
      const smoothT = t * t * (3 - 2 * t);
      const bend = Math.pow(smoothT, 1.35) * snellGain;

      // Convex lens bends background rays inward along -normal
      const dx = clamp(-nx * bend, -1, 1);
      const dy = clamp(-ny * bend, -1, 1);

      data[idx] = Math.round(128 + dx * 127);
      data[idx + 1] = Math.round(128 + dy * 127);
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const url = canvas.toDataURL('image/png');

  if (mapCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = mapCache.keys().next().value;
    if (firstKey !== undefined) mapCache.delete(firstKey);
  }
  mapCache.set(key, url);
  return url;
}

/**
 * Runtime check for Chromium's SVG backdrop-filter: url(#id) support.
 * Safari and Firefox fall back cleanly to high-saturation optical frosted blur.
 */
let cachedSvgBackdropSupport: boolean | null = null;

export function supportsSvgBackdropFilter(): boolean {
  if (cachedSvgBackdropSupport !== null) return cachedSvgBackdropSupport;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    cachedSvgBackdropSupport = false;
    return false;
  }
  const ua = navigator.userAgent;
  const isChromium =
    /Chrome|Chromium|Edg|OPR|Brave/i.test(ua) && !/Firefox|FxiOS/i.test(ua);
  const cssSupports =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('backdrop-filter', 'blur(2px)');

  cachedSvgBackdropSupport = isChromium && cssSupports;
  return cachedSvgBackdropSupport;
}

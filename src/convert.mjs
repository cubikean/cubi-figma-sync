/**
 * Conversions Figma → CSS : couleurs sRGB → OKLCH, px → rem, valeurs fluides clamp().
 * Format de sortie aligné sur 00-tokens.css du thème Cubi.
 */

/** Arrondit et supprime les zéros inutiles : fmt(1.5000) → "1.5". */
export function fmt(n, decimals = 4) {
    const r = Number(n.toFixed(decimals));
    return Object.is(r, -0) ? '0' : String(r);
}

const linear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

/** Couleur Figma ({ r, g, b, a } entre 0 et 1) → { l, c, h, a } en OKLCH. */
export function rgbToOklch({ r, g, b, a = 1 }) {
    const R = linear(r);
    const G = linear(g);
    const B = linear(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    let h = (Math.atan2(Bb, A) * 180) / Math.PI;
    if (h < 0) h += 360;
    return { l: L, c: Math.hypot(A, Bb), h, a };
}

/** { l, c, h, a } → "oklch(84.16% 0.16489 115.102)" (avec " / a" si transparente). */
export function formatOklch({ l, c, h, a = 1 }) {
    const achromatic = c < 0.0002;
    const body = `${fmt(l * 100, 3)}% ${achromatic ? '0' : fmt(c, 5)} ${achromatic ? '0' : fmt(h, 3)}`;
    return a < 0.9995 ? `oklch(${body} / ${fmt(a, 3)})` : `oklch(${body})`;
}

export const colorToCss = (rgba) => formatOklch(rgbToOklch(rgba));

export const rem = (px, base = 16) => `${fmt(px / base)}rem`;

/**
 * Valeur fluide entre la largeur mobile et la largeur desktop du viewport
 * (320 → 1600 px dans le thème), même formule que les clamp() existants :
 * fluid(40, 96) → "clamp(2.5rem, 1.625rem + 4.375vi, 6rem)".
 */
export function fluid(mobilePx, desktopPx, { min = 320, max = 1600, base = 16 } = {}) {
    if (mobilePx === desktopPx) return rem(desktopPx, base);
    const m = mobilePx / base;
    const d = desktopPx / base;
    const slope = (d - m) / ((max - min) / base);
    const intercept = m - slope * (min / base);
    const vi = slope * 100;
    const preferred = `${fmt(intercept)}rem ${vi < 0 ? '-' : '+'} ${fmt(Math.abs(vi))}vi`;
    return `clamp(${fmt(Math.min(m, d))}rem, ${preferred}, ${fmt(Math.max(m, d))}rem)`;
}

/** Lit un clamp() du thème → { mobilePx, desktopPx }, ou null si le format diffère. */
export function parseClamp(value, { base = 16 } = {}) {
    const m = value.match(
        /^clamp\(\s*([\d.]+)rem\s*,\s*-?[\d.]+rem\s*([+-])\s*[\d.]+vi\s*,\s*([\d.]+)rem\s*\)$/,
    );
    if (!m) return null;
    const low = Number(m[1]) * base;
    const high = Number(m[3]) * base;
    const growing = m[2] === '+';
    return { mobilePx: growing ? low : high, desktopPx: growing ? high : low };
}

const NUMBER = /-?\d*\.?\d+/g;

/**
 * Deux valeurs CSS sont « identiques » si elles ont la même forme et des nombres
 * très proches (les arrondis Figma ↔ OKLCH ne comptent pas comme des écarts).
 */
export function sameValue(a, b) {
    const shape = (s) => s.replace(NUMBER, '#').replace(/\s+/g, ' ').trim();
    if (shape(a) !== shape(b)) return false;
    const na = a.match(NUMBER) ?? [];
    const nb = b.match(NUMBER) ?? [];
    return na.every((x, i) => {
        const p = Number(x);
        const q = Number(nb[i]);
        return Math.abs(p - q) <= Math.max(0.01, 0.003 * Math.abs(p));
    });
}

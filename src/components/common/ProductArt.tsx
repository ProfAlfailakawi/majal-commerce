import React from 'react';
import { tr } from '../../i18n';

/**
 * MAJAL house art for products that have no approved photograph yet.
 *
 * One frame for every product: a cream (light) or ink (dark) ground, the brand's gate arch
 * in the middle, and a fine gold line drawing of what the product *is* inside it — a glass,
 * a loaf, a bowl, a jar. The family comes from the product's name and category, and a small
 * stable variant (hash of the name) shifts the texture and ornament so neighbours in a grid
 * never look stamped from one mould. Pure inline SVG: no requests, themable through CSS
 * variables (see `.mj-art` in index.css), and it scales cleanly to any card.
 *
 * Real food photography replaces it the moment a platform-approved photo is registered in
 * `HOUSE_PHOTOS` (lib/productImage.ts); ProductImage decides which one to show.
 */
export type ArtFamily = 'sweets' | 'bakery' | 'drinks' | 'meals' | 'sauces' | 'starters' | 'other';

const FAMILY_KEYWORDS: [string, ArtFamily][] = [
  [tr('سوبيا'), 'drinks'], [tr('قهوة'), 'drinks'], [tr('ليمون'), 'drinks'], [tr('شراب'), 'drinks'], [tr('عصير'), 'drinks'], [tr('شاي'), 'drinks'],
  [tr('دقوس'), 'sauces'], [tr('دقّوس'), 'sauces'], [tr('شطة'), 'sauces'], [tr('مخلل'), 'sauces'], [tr('صلصة'), 'sauces'],
  [tr('تنور'), 'bakery'], [tr('رقاق'), 'bakery'], [tr('خبز'), 'bakery'], [tr('فطائر'), 'bakery'], [tr('فطيرة'), 'bakery'],
  [tr('مجبوس'), 'meals'], [tr('برجر'), 'meals'], [tr('أرز'), 'meals'], [tr('كبسة'), 'meals'],
  [tr('كبة'), 'starters'], [tr('سمبوسة'), 'starters'], [tr('مازة'), 'starters'],
  [tr('قرص'), 'sweets'], [tr('عقيلي'), 'sweets'], [tr('غريبة'), 'sweets'], [tr('معمول'), 'sweets'], [tr('لقيمات'), 'sweets'], [tr('حلا'), 'sweets'],
  [tr('بلاليط'), 'sweets'], [tr('عصيدة'), 'sweets'], [tr('كيك'), 'sweets']
];

const FAMILY_BY_CATEGORY: Record<string, ArtFamily> = {
  'حلويات': 'sweets', 'مخبوزات': 'bakery', 'مشروبات': 'drinks', 'وجبات': 'meals', 'صلصات': 'sauces', 'مقبلات': 'starters'
};

export const artFamilyOf = (name = '', category = ''): ArtFamily => {
  const hit = FAMILY_KEYWORDS.find(([keyword]) => name.includes(keyword));
  return hit ? hit[1] : FAMILY_BY_CATEGORY[category] ?? 'other';
};

const hashOf = (key: string) => {
  let h = 7;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h;
};

/** The line drawing for each family, centred on (240,172), roughly 110 wide. */
const Glyph: React.FC<{ family: ArtFamily; v: number }> = ({ family, v }) => {
  switch (family) {
    case 'sweets':
      // A pyramid of round sweets on a footed plate.
      return (
        <g>
          <path d="M180 214 h120 M196 214 l8 10 h72 l8 -10" className="mj-art-line" />
          {[[204, 196], [228, 196], [252, 196], [276, 196], [216, 174], [240, 174], [264, 174], [228, 152], [252, 152], ...(v % 2 ? [[240, 130]] : [])].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="11.5" className={i % 3 === v % 3 ? 'mj-art-fill' : 'mj-art-line'} />
          ))}
          <path d="M226 122 q14 -14 28 0" className="mj-art-line mj-art-thin" opacity={v % 2 ? 0 : 1} />
        </g>
      );
    case 'bakery':
      // A scored loaf with wheat sprigs.
      return (
        <g>
          <path d="M176 206 q-6 -44 64 -50 q70 6 64 50 z" className="mj-art-fill-soft" />
          <path d="M176 206 q-6 -44 64 -50 q70 6 64 50 z" className="mj-art-line" />
          {[0, 1, 2, 3].map(i => <path key={i} d={`M${206 + i * 22} ${178 - (i === 1 || i === 2 ? 6 : 0)} l12 -12`} className="mj-art-line" />)}
          <path d="M170 216 h140" className="mj-art-line" />
          <path d={`M${v % 2 ? 300 : 180} 150 q${v % 2 ? 10 : -10} -24 0 -44`} className="mj-art-line mj-art-thin" />
          {[0, 1, 2].map(i => <ellipse key={i} cx={(v % 2 ? 300 : 180) + (v % 2 ? 6 : -6)} cy={140 - i * 12} rx="3.5" ry="6" className="mj-art-fill" />)}
        </g>
      );
    case 'drinks':
      // A tall glass, a straw and two drops.
      return (
        <g>
          <path d="M212 112 h56 l-7 104 h-42 z" className="mj-art-fill-soft" />
          <path d="M212 112 h56 l-7 104 h-42 z" className="mj-art-line" />
          <path d="M216 146 h48" className="mj-art-line mj-art-thin" />
          <path d={`M${250 + (v % 3) * 2} 160 L268 96 l14 -8`} className="mj-art-line" />
          <circle cx="228" cy="176" r="3" className="mj-art-fill" /><circle cx="244" cy="194" r="2.5" className="mj-art-fill" /><circle cx="236" cy="160" r="2" className="mj-art-fill" />
          <path d="M296 150 q6 10 0 14 q-6 -4 0 -14 z M184 170 q5 8 0 11 q-5 -3 0 -11 z" className="mj-art-fill" />
          <path d="M196 220 h88" className="mj-art-line" />
        </g>
      );
    case 'meals':
      // A deep bowl, a rice mound and rising steam.
      return (
        <g>
          <path d="M184 176 q10 -38 56 -40 q46 2 56 40" className="mj-art-fill-soft" />
          <path d="M176 176 h128 q-6 38 -64 40 q-58 -2 -64 -40 z" className="mj-art-fill-soft" />
          <path d="M176 176 h128 q-6 38 -64 40 q-58 -2 -64 -40 z M184 176 q10 -38 56 -40 q46 2 56 40" className="mj-art-line" />
          <path d="M220 220 h40" className="mj-art-line" />
          {[0, 1, 2].map(i => <path key={i} d={`M${222 + i * 18} 124 q-8 -10 0 -20 q8 -10 0 -20`} className="mj-art-line mj-art-thin" opacity={i === v % 3 ? 0.5 : 1} />)}
          <circle cx={226 + (v % 4) * 8} cy="160" r="4" className="mj-art-fill" />
        </g>
      );
    case 'sauces':
      // A jar with a tied cloth lid and a label band.
      return (
        <g>
          <path d="M210 128 h60 v14 q14 8 14 26 v40 q0 10 -10 10 h-68 q-10 0 -10 -10 v-40 q0 -18 14 -26 z" className="mj-art-fill-soft" />
          <path d="M210 128 h60 v14 q14 8 14 26 v40 q0 10 -10 10 h-68 q-10 0 -10 -10 v-40 q0 -18 14 -26 z" className="mj-art-line" />
          <path d="M204 128 q36 -16 72 0 M208 120 l-6 -8 M272 120 l6 -8" className="mj-art-line" />
          <rect x="206" y="168" width="68" height="26" rx="5" className="mj-art-fill" opacity="0.85" />
          <path d={`M300 ${196 - (v % 3) * 4} q8 -14 16 0 q-8 10 -16 0 z`} className="mj-art-fill" />
        </g>
      );
    case 'starters':
      // A small plate with three folded pastries.
      return (
        <g>
          <ellipse cx="240" cy="204" rx="70" ry="14" className="mj-art-fill-soft" />
          <ellipse cx="240" cy="204" rx="70" ry="14" className="mj-art-line" />
          {[[208, 196], [240, 186], [272, 196]].map(([x, y], i) => (
            <path key={i} d={`M${x - 18} ${y} l18 -30 l18 30 z`} className={i === v % 3 ? 'mj-art-fill' : 'mj-art-line'} />
          ))}
          <path d="M226 140 q6 -8 12 0 M248 132 q6 -8 12 0" className="mj-art-line mj-art-thin" />
        </g>
      );
    default:
      // A cloche: something is being prepared.
      return (
        <g>
          <path d="M184 204 q0 -58 56 -60 q56 2 56 60 z" className="mj-art-fill-soft" />
          <path d="M184 204 q0 -58 56 -60 q56 2 56 60 z M174 210 h132 M240 144 v-10" className="mj-art-line" />
          <circle cx="240" cy="128" r="6" className="mj-art-fill" />
        </g>
      );
  }
};

interface ProductArtProps {
  name: string;
  category?: string;
  className?: string;
  /** Accessible name; the art is decorative when omitted. */
  label?: string;
}

export const ProductArt: React.FC<ProductArtProps> = ({ name, category = '', className = '', label }) => {
  const family = artFamilyOf(name, category);
  const h = hashOf(name || category || 'majal');
  const v = h % 6;
  const id = `mja${h.toString(36)}`;
  return (
    <div className={`mj-art mj-art-${family} ${className}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <svg viewBox="0 0 480 270" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" focusable="false">
        <defs>
          <pattern id={`${id}p`} width="24" height="24" patternUnits="userSpaceOnUse" patternTransform={`rotate(${v * 15})`}>
            <circle cx="12" cy="12" r="1.1" className="mj-art-dot" />
          </pattern>
          <radialGradient id={`${id}g`} cx="50%" cy="38%" r="60%">
            <stop offset="0%" className="mj-art-glow" />
            <stop offset="100%" className="mj-art-glow" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="480" height="270" className="mj-art-ground" />
        <rect width="480" height="270" fill={`url(#${id}p)`} />
        <rect width="480" height="270" fill={`url(#${id}g)`} />
        {/* The gate: an outer ring arch and the inner window the product stands in. */}
        <path d="M154 262 V122 A86 86 0 0 1 326 122 V262" className="mj-art-ring" />
        <path d="M166 262 V124 A74 74 0 0 1 314 124 V262 Z" className="mj-art-window" />
        <path d="M120 238 H360" className="mj-art-ground-line" />
        {/* A Sadu-like chevron band on the ground line, shifted per product. */}
        <g className="mj-art-band" transform={`translate(${(v % 3) * 8} 0)`}>
          {Array.from({ length: 10 }, (_, i) => <path key={i} d={`M${100 + i * 30} 252 l8 -6 l8 6`} />)}
        </g>
        <Glyph family={family} v={v} />
      </svg>
    </div>
  );
};

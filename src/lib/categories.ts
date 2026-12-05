import {
  BookOpen,
  Briefcase,
  Car,
  Clapperboard,
  Code2,
  Cpu,
  Dumbbell,
  Film,
  FlaskConical,
  Gamepad2,
  Globe2,
  HeartPulse,
  Landmark,
  Leaf,
  Music,
  Newspaper,
  Palette,
  Plane,
  Rocket,
  Shield,
  Smartphone,
  Sparkles,
  TrendingUp,
  Trophy,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import type { CategoryDef } from "./types";

/** カテゴリに使えるアイコン（チューニングのAIはこの名前から選ぶ） */
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  sparkles: Sparkles,
  cpu: Cpu,
  code: Code2,
  clapperboard: Clapperboard,
  briefcase: Briefcase,
  flask: FlaskConical,
  smartphone: Smartphone,
  globe: Globe2,
  palette: Palette,
  trophy: Trophy,
  dumbbell: Dumbbell,
  "trending-up": TrendingUp,
  landmark: Landmark,
  gamepad: Gamepad2,
  music: Music,
  film: Film,
  "heart-pulse": HeartPulse,
  car: Car,
  plane: Plane,
  utensils: Utensils,
  book: BookOpen,
  shield: Shield,
  rocket: Rocket,
  leaf: Leaf,
  newspaper: Newspaper,
};

/** カテゴリに使える色（パステル基調の RGB） */
export const CATEGORY_COLORS: Record<string, string> = {
  violet: "196 181 253",
  sky: "147 197 253",
  green: "134 239 172",
  pink: "249 168 212",
  amber: "253 230 138",
  cyan: "103 232 249",
  orange: "253 186 116",
  indigo: "165 180 252",
  rose: "252 165 165",
  lime: "190 242 100",
  teal: "94 234 212",
  fuchsia: "240 171 252",
  emerald: "110 231 183",
  yellow: "253 224 71",
};

export const MIN_CATEGORIES = 3;
export const MAX_CATEGORIES = 10;
const ID_PATTERN = /^[a-z][a-z0-9_]{1,19}$/;

export interface CategoryMeta {
  label: string;
  icon: LucideIcon;
  /** パステル基調色（RGB）。カード背景・アクセントに透過で使う */
  rgb: string;
}

/** 定義に無いカテゴリ（カテゴリを変えた直後の古い記事など） */
export const FALLBACK_META: CategoryMeta = { label: "その他", icon: Newspaper, rgb: "212 212 216" };

export function toMeta(def: CategoryDef): CategoryMeta {
  return {
    label: def.label,
    icon: CATEGORY_ICONS[def.icon] ?? Newspaper,
    rgb: CATEGORY_COLORS[def.color] ?? FALLBACK_META.rgb,
  };
}

/**
 * カテゴリ1件を検査して整える。使えないものは null。
 * 色が無い・使えないときは usedColors と重ならない色を当てる。
 */
export function sanitizeCategory(raw: unknown, usedColors: Set<string> = new Set()): CategoryDef | null {
  const c = raw as Partial<CategoryDef> | null;
  const id = typeof c?.id === "string" ? c.id.trim().toLowerCase() : "";
  const label = typeof c?.label === "string" ? c.label.trim().slice(0, 10) : "";
  if (!ID_PATTERN.test(id) || !label) return null;
  const icon = typeof c?.icon === "string" && CATEGORY_ICONS[c.icon] ? c.icon : "newspaper";
  const color =
    typeof c?.color === "string" && CATEGORY_COLORS[c.color]
      ? c.color
      : (Object.keys(CATEGORY_COLORS).find((k) => !usedColors.has(k)) ?? "sky");
  const guide = typeof c?.guide === "string" ? c.guide.replace(/\s+/g, " ").trim().slice(0, 160) : "";
  return { id, label, icon, color, guide };
}

/**
 * AIやファイルから来たカテゴリ定義を検査して整える。使えないものは null。
 * id の重複・形式、表示名・説明の長さ、アイコン・色の名前をそろえる。
 */
export function sanitizeCategories(raw: unknown): CategoryDef[] | null {
  if (!Array.isArray(raw)) return null;
  const out: CategoryDef[] = [];
  for (const c of raw) {
    const def = sanitizeCategory(c, new Set(out.map((o) => o.color)));
    if (!def || out.some((o) => o.id === def.id)) continue;
    out.push(def);
  }
  return out.length >= MIN_CATEGORIES && out.length <= MAX_CATEGORIES ? out : null;
}

export function rgba(rgb: string, alpha: number): string {
  return `rgb(${rgb} / ${alpha})`;
}

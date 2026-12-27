/**
 * 画像に差し替えられる挿絵。public/art/ に同じ名前の画像（webp / png / avif / jpg）を置いてビルドすると、
 * 自作の SVG の代わりにその画像を出す。無ければ SVG のまま。頼み方は docs/gemini-image-prompts.md
 */
export const ART_SLOTS = ["ranbiki-hero", "archive-empty"] as const;
export type ArtSlot = (typeof ART_SLOTS)[number];
/** 置いてある画像のURL。無い挿絵は入らない */
export type ArtFiles = Partial<Record<ArtSlot, string>>;

/**
 * ranbiki-hero の画像の中で、側管の先（雫が離れる点）がある位置。左上が 0、右下が 1。
 * 雫はいつも同じ場所から落ちるので、画像のほうをこの点に合わせて置く。生成した画像に合わせて直す
 */
export const HERO_TIP = { x: 0.813, y: 0.527 };

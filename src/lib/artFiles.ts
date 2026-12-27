import "server-only";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ART_SLOTS, type ArtFiles } from "./art";

const TYPES = [".avif", ".webp", ".png", ".jpg"];

/** public/art/ にある画像を調べる（ビルド時に1回）。中身が変わればURLも変え、端末の古いキャッシュを使わせない */
export function findArt(): ArtFiles {
  const dir = path.join(process.cwd(), "public", "art");
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return {};
  }
  const art: ArtFiles = {};
  for (const slot of ART_SLOTS) {
    const name = TYPES.map((t) => slot + t).find((n) => names.includes(n));
    if (!name) continue;
    const hash = createHash("sha256").update(readFileSync(path.join(dir, name))).digest("hex").slice(0, 8);
    art[slot] = `/art/${name}?v=${hash}`;
  }
  return art;
}

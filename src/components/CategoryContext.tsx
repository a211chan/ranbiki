"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { FALLBACK_META, toMeta, type CategoryMeta } from "@/lib/categories";
import type { CategoryDef } from "@/lib/types";

interface CategoryContextValue {
  /** 定義の並び（タブの順） */
  order: string[];
  meta: (id: string) => CategoryMeta;
}

const CategoryContext = createContext<CategoryContextValue>({ order: [], meta: () => FALLBACK_META });

/** いまのカテゴリ定義（/api/articles に添えて届く）を画面全体に配る */
export function CategoryProvider({ categories, children }: { categories: CategoryDef[]; children: ReactNode }) {
  const value = useMemo<CategoryContextValue>(() => {
    const map = new Map(categories.map((c) => [c.id, toMeta(c)]));
    return { order: categories.map((c) => c.id), meta: (id) => map.get(id) ?? FALLBACK_META };
  }, [categories]);
  return <CategoryContext.Provider value={value}>{children}</CategoryContext.Provider>;
}

export function useCategories(): CategoryContextValue {
  return useContext(CategoryContext);
}

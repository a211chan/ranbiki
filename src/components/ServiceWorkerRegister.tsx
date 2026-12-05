"use client";

import { useEffect } from "react";

/** 本番ビルド時のみ Service Worker を登録（開発中のキャッシュ混乱を避ける） */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}

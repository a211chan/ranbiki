import { connection } from "next/server";
import { currentModel, SettingsError, testGeminiKey, writeGeminiEnv } from "@/lib/settings";

/**
 * POST { action: "test", model? }        … 今のキーで接続を確かめる
 * POST { action: "save", key?, model? }  … 確かめてから設定ファイルに保存する
 * キーはレスポンスにもログにも出さない。
 */
export async function POST(req: Request) {
  await connection();
  const body = (await req.json().catch(() => null)) as { action?: unknown; key?: unknown; model?: unknown } | null;
  const key = typeof body?.key === "string" && body.key.trim() ? body.key.trim() : undefined;
  const model = typeof body?.model === "string" && body.model.trim() ? body.model.trim() : undefined;

  if (body?.action === "test") {
    const current = process.env.GEMINI_API_KEY?.trim();
    if (!current) return Response.json({ ok: false, message: "APIキーが未設定です" });
    return Response.json(await testGeminiKey(current, model ?? currentModel()));
  }

  if (body?.action === "save") {
    if (!key && !model) return Response.json({ ok: false, message: "変更する項目がありません" }, { status: 400 });
    const useKey = key ?? process.env.GEMINI_API_KEY?.trim();
    if (!useKey) return Response.json({ ok: false, message: "APIキーを入力してください" }, { status: 400 });
    const result = await testGeminiKey(useKey, model ?? currentModel());
    if (!result.ok) return Response.json(result, { status: 400 });
    try {
      await writeGeminiEnv({ ...(key && { key }), ...(model && { model }) });
    } catch (e) {
      const message = e instanceof SettingsError ? e.message : "設定ファイルに書き込めませんでした";
      return Response.json({ ok: false, message }, { status: e instanceof SettingsError ? 400 : 500 });
    }
    return Response.json({
      ...result,
      message: key ? `APIキーを保存しました。${result.message}` : `モデルを ${model} に変更しました`,
    });
  }

  return Response.json({ ok: false, message: "invalid action" }, { status: 400 });
}

/**
 * リリースの名前と番号。画面にはこの名前を出し、順番は番号で分かるようにする。
 * 名前は大きな更新のときだけ付け替える。番号は package.json と同じにする（tests/release.test.mjs で確かめる）
 */
export const RELEASE = { name: "琥珀", reading: "Kohaku", version: "2.0.8" } as const;

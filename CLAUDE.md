# career-log-bot

LINEで週次インタビューを行って業務記録を貯め、提出用の職務経歴書（Word / PDF）として出力する個人向けツール。
Cloudflare Workers + D1 + Claude Haiku + LINE Messaging API。将来的なプロダクト化を想定している。

デプロイ単位は2つ。リポジトリ直下がバックエンド（`career-log-bot`）、`web/` がLIFFのSPA（`career-log-bot-web`）。

## コマンド

```bash
npm test                      # vitest（61件）
npm run typecheck             # tsc --noEmit
npm run deploy                # バックエンドをデプロイ
cd web && npm run deploy      # フロントエンドをデプロイ（型チェック+ビルドを含む）

npm run db:migrate:0009:local    # マイグレーション（0001〜0009。local と remote がある）
npm run db:migrate:0009:remote

npm run view:status           # デモ/実データ どちらを表示中か
npm run view:demo             # 表示をデモデータに切り替え
npm run view:real             # 表示を実データに切り替え

npm run diagram:architecture  # docs/ の構成図を再生成
npm run richmenu:generate     # リッチメニュー画像を生成
npm run richmenu:setup        # LINEに登録
```

`web/` の型チェックは `cd web && npx tsc --noEmit`。ルートの `npm run typecheck` はバックエンドのみ。

## 壊しやすい不変条件

**画面と出力はロジックを共有している。** `src/documents/entriesFormatter.ts`（並び順・グループ化・案件行の組み立て）を
`web/src/projectSections.ts` が直接importしている。片方だけ変えるとWebアプリと経歴書の表示が食い違う。

**表示先の解決は `src/api/auth.ts` の1箇所だけ。** `users.view_as_user_id` が設定されていると、認証済みAPIは
そのアカウント（デモ）を読み書きする。**LINE webhookと週次cronはこのポインタを絶対に参照しない** — 参照すると
受信した会話がデモ側に紛れ込む。新しいAPIルートを足すときは `auth.effectiveUserId` を使うこと（`auth.user.line_user_id` ではない）。

**Webhookは処理前に重複排除フラグを立て、失敗時だけ解放する。** 立てっぱなしにするとLINEの再送も弾かれ、
ユーザーのメッセージが無応答のまま失われる。

## ハマりどころ（実際に踏んだもの）

- **D1は外部キーを無効化できない。** `PRAGMA foreign_keys=OFF` / `defer_foreign_keys` / `legacy_alter_table` /
  `writable_schema` はすべて無視または拒否される。他テーブルから参照されているテーブルの再構築は、
  仮名で作る→参照元を張り替える→参照している側を一時NULLにする→drop→rename→復元、という手順が要る。
  実例は `0006_past_kind_and_imported_source.sql`。**マイグレーションは必ずlocalで再現してからremoteに当てる。**
- **`ALTER TABLE ADD COLUMN` で足した列は行の物理的な末尾にある。** `schema.sql` の見た目の位置とは違うので、
  テーブル再構築時の `INSERT ... SELECT *` は列がずれる。両側で列名を明示すること。
- **Cronの曜日は 1=日曜。** 金曜は `5` ではなく `6`。
- **LINE webhookは約2秒で切れる。** `200` を即返して `ctx.waitUntil` に逃がす。
- **PDFの日本語はTrueTypeのみ。** CFF/OTFはサブセット時に文字化けする（IPAexGothicの `.ttf` を使用）。
- **`web/` に独自の `wrangler.toml` が必要。** ないと親のD1バインディングとCronを引き継ぐ。
- **Tailwind v4の任意値で `calc()` 内のスペースは `_`。** `left-[calc(50%_-_42rem)]`。書き忘れると
  ルールが黙って消えるので、迷ったらビルド後のCSSをgrepして確認する。

## 進め方の約束

- **生成物は必ず目視で確認してから渡す。** PDF・画像・リッチメニューは「エラーが出ていない」では不十分。
  Readツールで実際に開いて、文字化けやレイアウト崩れを確認する。過去に日本語フォントの文字化けとPDFの
  見出し重なりを、確認せずに渡して見逃している。
- **LLMへの分量指示は数値だけでは効かない。** 「150文字以内」だけでは倍の出力が返る。
  出力例をプロンプトに埋め込み、行数・1行あたりの文字数を併記し、末尾で再度念押しする。
- **本番データを変更する前にバックアップを取る。** `~/career-log-bot-backups/` に全テーブルのJSONダンプ。
- UIの文言・AIの出力はすべて日本語。コード内のコメントは英語。

## 現在の状態

`users` は2アカウント。実データ（LINE由来のみ）とデモ（`DEMO_showcase`、見栄えのする完成形）に分離済みで、
**いまWebアプリはデモを表示している**。LINEでの会話と週次リマインダーは実データ側に貯まり続ける。

リリース前の宿題として、**エラー発生時の通知が未実装**。週次リマインダーとwebhookは失敗を `console.error` に
出すだけで、`ctx.waitUntil` 配下のため誰も気づけない。他人に配る前に対応が必要。

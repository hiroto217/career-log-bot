# career-log-bot

LINE Bot で毎週の作業内容を蓄積し、簡易な職務経歴書・スキル棚卸しシートをLINE上で出力するフェーズ1（LINE Bot）＋
生データ編集・PDF/Word生成ができるフェーズ2（Webアプリ）の実装。
設計の詳細は `~/.claude/plans/lexical-stargazing-bunny.md` を参照。

## セットアップ

```bash
npm install
```

### 1. Cloudflareアカウント連携

```bash
npx wrangler login
```

### 2. D1データベース作成

```bash
npx wrangler d1 create career-log-bot-db
```

出力される `database_id` を `wrangler.toml` の `REPLACE_WITH_D1_DATABASE_ID` に貼り付ける。

### 3. マイグレーション適用

```bash
npm run db:migrate:local   # ローカル開発用
npm run db:migrate:remote  # 本番D1に反映
```

### 4. シークレット設定

```bash
npx wrangler secret put LINE_CHANNEL_SECRET
npx wrangler secret put LINE_CHANNEL_ACCESS_TOKEN
npx wrangler secret put ANTHROPIC_API_KEY
```

ローカル開発では `.dev.vars.example` を `.dev.vars` にコピーし、同じ3つの値を記入する（`.dev.vars` はgitignore済み）。

### 5. LINE Developersコンソール側の設定

1. Messaging APIチャネルを作成（開発中は実運用と別のテスト用チャネルを推奨）
2. Webhook URLに、後述のトンネルURル + `/webhook/line` を登録し「検証」で疎通確認
3. 応答メッセージ・あいさつメッセージは無効化しておく（Bot側で制御するため）

## 開発

```bash
npm run dev
```

別ターミナルでトンネルを立て、LINE DevelopersコンソールのWebhook URLに設定する:

```bash
cloudflared tunnel --url http://localhost:8787
# または
ngrok http 8787
```

## テスト・型チェック

```bash
npm test
npm run typecheck
```

## デプロイ

```bash
npm run deploy
```

金曜18:00 JST（`wrangler.toml`のcronは `0 9 * * 6`。Workers独自の曜日番号（1=日曜〜7=土曜）なので注意）に全アクティブユーザーへ週次リマインドがプッシュされる。

---

## フェーズ2: Webアプリ（LIFF）

### 1. migration 0002の適用

```bash
npm run db:migrate:0002:local
npm run db:migrate:0002:remote
```

### 2. LINE DevelopersコンソールでLIFFアプリを作成

1. 既存のMessaging APIチャネルの「LIFF」タブから「追加」
2. サイズ: Full、Endpoint URL: `web/`をデプロイしたWorkerのURL（後述のデプロイ後に判明するので、一旦仮のURLで登録し後で更新してもよい）、スコープ: `profile` + `openid`（`openid`必須。なければID Tokenが取得できない）
3. 発行されたLIFF ID（例: `1234567890-AbCdEfGh`）を控える
4. チャネル基本設定タブにある「チャネルID」（LIFF IDとは別物、数字のみ）も控える

### 3. Worker側の環境変数を設定

`wrangler.toml`の`[vars]`を編集:

```toml
LIFF_CHANNEL_ID = "<チャネルID>"
ALLOWED_ORIGINS = "https://<web側Workerの名前>.<アカウントのworkers.devサブドメイン>.workers.dev,http://localhost:5173"
LIFF_URL = "https://liff.line.me/<LIFF ID>"
```

設定後、`npm run deploy`で反映する。

### 4. フロントエンドのセットアップ

```bash
cd web
npm install
cp .env.example .env
```

`.env`に`VITE_LIFF_ID`（LIFF ID）と`VITE_API_BASE_URL`（Workerのデプロイ先URL）を設定する。

### 5. フロントエンド開発・デプロイ

`web/`はリポジトリ直下とは別のWorkerとして、独自の`web/wrangler.toml`（`[assets] directory = "dist"`）でデプロイされる
（Cloudflare Pagesではない）。`web/`に`wrangler.toml`がないと親のD1バインディングとCronを引き継いでしまうので注意。

```bash
npm run dev      # ローカル開発（http://localhost:5173）
npm run deploy   # tsc --noEmit && vite build のあと、Workerとしてデプロイ
```

LIFFアプリはLINEアプリ内ブラウザからのアクセスが前提。LINEでBotに「マイページ」「編集」「ダッシュボード」のいずれかを送るとLIFF URLが案内される。

# Hibiki Worlds

共有ワールドの入口と接続サーバーを同じサイトに置きます。友達と同じURLを開いてください。部屋の一覧は公開しません。

## Cloudflare Pages での公開

この `pages` ブランチは Pages 専用です。`main` は既存の Worker 用に残します。既存の `hibiki-worlds` Worker と同じ Cloudflare アカウントの Workers Free を使ってください。ゲーム本体は静的配信し、`/relay/` のみ既存の Durable Object `Relay` に接続します。中継の利用枠と部屋は Worker 版と共通です。Worker は削除しないでください。

1. [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) → **Create application** → 下部の **Continue to Pages** → **Import an existing Git repository** を選びます。
2. GitHub の `Hibiki2026/EaglercraftX-1.8` だけを選び、プロジェクト名 `hibiki-worlds-18`、Production branch `pages`、Framework preset `None` にします。
3. Build command に `node relay/build.mjs`、Build output directory に `dist` を指定します。ルートは変更不要です。プレビューの対象ブランチは必要なものに限定してください。
4. **Save and Deploy** の後、表示された本番 URL で「中継先に接続OK」を確認します。同じ URL を友達と共有してください。利用するネットワークや端末でアクセス許可が必要な場合は管理者に確認してください。

[Pages の公式手順](https://developers.cloudflare.com/pages/get-started/git-integration/) · [Durable Objects 連携](https://developers.cloudflare.com/pages/functions/bindings/#durable-objects) · [無料枠](https://developers.cloudflare.com/pages/functions/pricing/)

## 遊び方と保存

- 開く人は Singleplayer でワールドに入り、一時停止 → Invite → Start Shared World。緑の7文字を友達だけに伝えます。コードは一時停止画面でも確認できます。
- 参加者は別のプレイヤー名を使い、Singleplayer → 左上の Join Shared World → コード入力 → Join World。初回の説明は Continue で進みます。
- 直接接続では相手にIPアドレスが伝わることがあります。両者がこの専用サイトを使用している場合、WebRTCで直接つながらなければ同じサイトのWebSocketでゲーム通信を中継します。中継中はサイトの無料枠を消費します。上限に達すると通信できなくなることがあります。
- ワールドはホストのブラウザのIndexedDBに残ります。ホストは画面を開いたままにし、終了は Save and Quit to Title でタイトルに戻るまで待ちます。続きは同じ端末、ブラウザ、URLの Singleplayer から開き直して新しいコードを発行します。サーバーはワールドを保存しません。
- URLが変わると保存先も変わります。元のワールドは以前のURLで選んで Backup からEPKとして書き出し、新しいURLの Create New World → Load EPK File で読み込みます。プライベートブラウズ、履歴やサイトデータの削除に注意してください。
- 一つの部屋に同時に参加手続きできるのは12人までです。手続きが済むと枠は空きます。サーバー全体の同時接続上限は192ソケットで、中継中は参加者1人につき2ソケットを使います。実際に遊べる人数はホストの性能と回線に依存します。

## 動作確認

Node.js 22 以降で `npm ci`、`npm test`、`node relay/build.mjs` を実行します。ローカルでの結合テストは別々の作業ディレクトリで、まず `main` で `npx wrangler dev --local --port 8112 --inspector-port 9311` を起動し、次に `pages` で `npx wrangler pages dev --port 8111 --inspector-port 9312` を起動します。両方とも同じ Wrangler バージョンを使用し、[Pages のローカル版](http://127.0.0.1:8111/) から確認します。

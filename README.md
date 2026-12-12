# Hibiki Worlds

共有ワールドの入口と接続サーバーを同じサイトに置きます。友達と同じURLを開いてください。部屋の一覧は公開しません。

## iPadから公開する

1. ほかのサービスと利用枠を共有しない専用の [Cloudflare ダッシュボード](https://dash.cloudflare.com/) で **Workers Free** を使います。有料プランや課金が必要な設定には進まないでください。
2. **Workers & Pages → Create application → GitHub** で、このリポジトリだけを接続します。対象は `Hibiki2026/EaglercraftX-1.8` の `feature/shared-worlds` ブランチです。マージ後は `main` が使えます。
3. 名前を **hibiki-worlds** にします。ルートはリポジトリ直下、ビルドコマンドは空欄、デプロイコマンドは `npx wrangler deploy` です。**Save and Deploy** を押します。ビルドとSQLite対応Durable Objectの作成は wrangler.jsonc で指定済みです。
4. 表示された workers.dev のURLを開きます。「中継先に接続OK」と出たら、同じURLを友達に送ってください。ゲームの入口は `/play/`、中継は `/relay/` です。RenderとGASの設定は変更不要です。

[Workers と GitHub の公式連携手順](https://developers.cloudflare.com/workers/ci-cd/builds/) · [Workers の上限](https://developers.cloudflare.com/workers/platform/limits/) · [Durable Objects の無料枠](https://developers.cloudflare.com/durable-objects/platform/pricing/)

## 遊び方と保存

- 開く人は Singleplayer でワールドに入り、一時停止 → Invite → Start Shared World。緑の7文字を友達だけに伝えます。コードは一時停止画面でも確認できます。
- 参加者は別のプレイヤー名を使い、Singleplayer → 左上の Join Shared World → コード入力 → Join World。初回の説明は Continue で進みます。
- 直接接続では相手にIPアドレスが伝わることがあります。両者がこの専用サイトを使用している場合、WebRTCで直接つながらなければ同じサイトのWebSocketでゲーム通信を中継します。中継中はサイトの無料枠を消費します。上限に達すると通信できなくなることがあります。
- ワールドはホストのブラウザのIndexedDBに残ります。ホストは画面を開いたままにし、終了は Save and Quit to Title でタイトルに戻るまで待ちます。続きは同じ端末、ブラウザ、URLの Singleplayer から開き直して新しいコードを発行します。サーバーはワールドを保存しません。
- URLが変わると保存先も変わります。元のワールドは以前のURLで選んで Backup からEPKとして書き出し、新しいURLの Create New World → Load EPK File で読み込みます。プライベートブラウズ、履歴やサイトデータの削除に注意してください。
- 一つの部屋に同時に参加手続きできるのは12人までです。手続きが済むと枠は空きます。サーバー全体の同時接続上限は192ソケットで、中継中は参加者1人につき2ソケットを使います。実際に遊べる人数はホストの性能と回線に依存します。

## 動作確認と別の起動方法

Node.js 22以降でリポジトリ直下から `npm ci`、`npm test`、`npm start` を実行すると [ローカル版](http://127.0.0.1:8111/) が起動します。Cloudflareの検証は `npx wrangler dev` です。

Oracle Cloudなどの専用VMを使う場合は、同じNode版を1プロセスで起動し、環境変数 PUBLIC_ORIGIN に公開先のHTTPSオリジンを指定します。WebSocketに対応したTLSリバースプロキシから同じマシンの 127.0.0.1:8111 に転送します。クラウド版とVM版を両方立てる必要はありません。

## ソース構成

通信・起動処理・画面デザインは `client/`、中継サーバーは `relay/`、HTML生成は `scripts/` に分離しています。変更箇所とビルド方法は [構成ガイド](docs/architecture.md) を参照してください。ルートの署名付きオフライン版 `index.html` はそのまま維持しています。

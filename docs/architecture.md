# 開発用ファイル構成

ゲームの共有サイト（`/` と `/play/`）を今後改修するため、ソースを役割別に分けています。既存の署名付きエンジンや共有ワールドの通信仕様は変更しません。

| パス | 役割 |
| --- | --- |
| `index.html` | 元の署名付きオフライン版。直接公開・オフライン利用の互換性を維持するため編集せず保管する。 |
| `client/network/config.js` | 共有サイトの中継先設定 |
| `client/network/transport.js` | WebRTC・WebSocketの接続とデータ転送 |
| `client/network/status.js` | ホーム画面の中継先接続確認 |
| `client/ui/home.html` / `home.css` | ホーム画面の配置・デザイン |
| `client/ui/countdown.html` / `countdown.css` | 起動画面の配置・デザイン |
| `client/home/index.js` | ホーム画面のイベント登録・初期化 |
| `client/home/share.js` / `storage.js` | URL共有・保存先の確認 |
| `client/launcher/options.js` | ゲーム起動オプション |
| `client/launcher/startup.js` | 起動処理・状態管理 |
| `client/launcher/payload.js` | 署名データと圧縮済みゲームデータの読込・展開 |
| `client/launcher/countdown.js` | 起動までのカウントダウン |
| `client/input/launch-buttons.js` | スキップ・起動メニューのボタン操作 |
| `client/launcher/error-events.js` | 起動中の例外検知 |
| `client/launcher/error-ui.js` | 起動エラーの表示 |
| `relay/protocol.mjs` | 中継通信のプロトコル・部屋管理 |
| `relay/node.mjs` / `worker.mjs` | Node.js / Cloudflareのサーバー |
| `scripts/assemble.mjs` / `build.mjs` | HTMLの組立・出力 |

## ビルド

```sh
npm ci
npm test
npm run build
npm start
```

ビルド出力は `dist/index.html`（ホーム）と `dist/play/index.html`（ゲーム）。互換性のため、CSSとJSをビルド時にHTMLへ組み込む。テンプレート内の `@` マーカーは組立位置であり、起動フラグメントは従来どおり同じスコープで動く。生成した `dist/` を直接編集しないこと。Cloudflareの設定と既存の `node relay/build.mjs` コマンドも引き続き利用できる。

## 変更する場所

- ホーム・起動画面の配置と色、サイズ、レスポンシブ対応: `client/ui/`
- 起動時間、初期設定: `client/launcher/`
- 共有ワールドの接続や通信: `client/network/` と `relay/`
- ゲーム内の移動・視点・タッチ操作やHUD: 署名付きコンパイル済みペイロードの内部。現在のリポジトリには元のゲームソースが含まれていない。ゲーム内部の改造は、対応するソースコードからのビルド方法または外側から追加できる操作UIとの連携を検討する。署名済みデータの直接書換えは行わない。

ルートのオフライン版を直接配信している既存サイトには、共有サイトのビルド変更は自動では反映されない。共有サイトでは既存と同じURL・保存DB名を維持する。

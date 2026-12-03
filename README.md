# Circu — フリマアプリのハッカソンMVP

AIコースを想定し、Python・Reactで登録、ログイン、出品、検索、デモ購入、購入履歴を実装しています。出品時に価格推定とGeminiによる説明文の下書きを使えます。商品一覧には教師なし学習による価格帯を表示します。

## 起動方法

`hackathon/` で以下を実行します。Python 3.9以上、Node.js 22.12以上が必要です。

```sh
npm --prefix web ci
npm --prefix web run build
python3 server/market.py
```

ブラウザで `http://127.0.0.1:8765/` を開きます。MacBookのCursorからMac mini上で起動する場合は、Ports画面で `8765` を転送します。初回起動時にSQLiteデータベースとデモ商品4件が作成されます。`MARKET_DB` でDBの保存先、`PORT` でポートを指定できます。

フロントエンドの開発時は、別ターミナルで `npm --prefix web run dev` を実行します。Viteの `/api` プロキシがPythonサーバーに接続します。

## デモの流れ

1. 「出品する」から登録し、商品名・カテゴリ・状態を入力する。
2. 「デモ価格を推定する」を試し、必要なら推定値を価格欄に反映する。説明文を入力して出品する。
3. ログアウトして別アカウントを登録し、商品一覧から出品した商品を探してデモ購入する。
4. 購入履歴と一覧の売り切れ表示を確認する。

実際の支払いや配送は発生しません。分類と価格推定には固定シードで生成した288件の合成データを使用しています。教師ありモデルはカテゴリ・状態別の価格平均を学習し、保留した72件のMAEを、全体平均を使う基準と比較します。教師なしモデルは対数価格と状態を特徴量としたk-meansです。合成データの評価値は実際の相場を示しません。

## Gemini

`GEMINI_API_KEY` と、対象アカウントで利用できるモデルIDを `GEMINI_MODEL` に設定してPythonサーバーを起動します。商品名・カテゴリ・状態のみを送信し、返った説明は出品者が編集してから保存できます。[Gemini APIの仕様](https://aistudio.google.com/api-reference/interactions-api)

## データとAPI

`users` が出品者・購入者および `sessions` に関連し、`listings` に販売状態と購入日時を記録します。商品の購入は販売可能な行を条件付きで更新し、同時購入が発生しても成功するのは1件です。

- `GET /api/catalog`, `GET /api/me`, `GET /api/purchases`
- `POST /api/register`, `/api/login`, `/api/logout`
- `POST /api/listings`, `/api/purchase`, `/api/estimate`, `/api/description`

```sh
python3 -m unittest discover -s server -q
```

今回の構成はローカルデモ用です。Cloud Run・Vercel・Cloud SQLでの公開、Cloud SQLへの永続化、Gemini実アカウントでの疎通確認は今後の作業です。公開前にHTTPSとセキュアCookieを有効にし、ログインおよびGemini呼び出しに制限を設けます。

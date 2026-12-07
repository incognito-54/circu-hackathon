# Circu — フリマアプリのハッカソンMVP

Circuは、買い手が欲しいものを伝えるところから始まるフリマアプリです。「探しものポスト」に使い道と予算を書くと、出品データから学習したモデルが予算内の商品を理由つきで薦めます。売り手も出品フォームから条件の合う探しものを見つけ、その投稿に応える形で出品できます。出品時に価格推定とGeminiによる説明文の下書きも使えます。

## ハッカソンの最低要件

| 要件 | Circuで確認するところ |
| --- | --- |
| ユーザー登録・認証 | メニューの「ログイン」「登録する」とログアウト |
| 商品出品 | 「出品する」から商品名・説明・カテゴリ・状態・価格を登録 |
| 商品購入 | 別アカウントで商品をデモ購入し、購入履歴と売り切れを確認 |
| 機械学習によるレコメンド | 商品詳細の「似ている商品」、探しものの「候補を探す」 |
| 指定サービスへの公開 | フロントエンドはVercel、APIはCloud Run、データはCloud SQL |

## 起動方法

リポジトリのルートで以下を実行します。Python 3.9以上（SQLite 3.35以上）、Node.js 22.12以上が必要です。カリキュラムのリポジトリ内では `hackathon/` がこのアプリのルートです。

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
5. 商品詳細の「似ている商品」から、別の出品へ移動する。

「探しものを書く」では、ログイン前でも希望と予算を入力して候補を確認できます。投稿すると探しものポストに表示されます。別のアカウントで「この探しものに出品する」から条件に合った商品を提案し、投稿者がデモ購入すると受付が終了します。ボードの初期表示にはサンプルの探しものが2件あります。

売り手側から試すには、「出品する」で商品名に「フィルムカメラ」、カテゴリに「家電」、価格に「9800」と入力します。「探しものに応える」でカメラの投稿を選ぶと、出品後にその投稿の詳細へ進みます。初期デモ商品4件には、AIで生成した商品別のイメージ画像が付きます。

実際の支払いや配送は発生しません。分類と価格推定には固定シードで生成した288件の合成データを使用しています。教師ありモデルはカテゴリ・状態別の価格平均を学習し、保留した72件のMAEを、全体平均を使う基準と比較します。教師なしモデルは対数価格と状態を特徴量としたk-meansです。合成データの評価値は実際の相場を示しません。

商品レコメンドでは、現在の出品一覧から商品名・説明の文字2-gramの出現頻度を学習します。TF-IDFのコサイン類似度に、カテゴリの一致と価格の近さを加えて近傍を順位付けし、閲覧中の商品と売り切れを除く上位3件を表示します。
探しものの候補にも同じモデルを使います。販売中かつ予算内の商品に絞り、カテゴリの指定があれば一致する商品だけを比べます。指定がない場合は文章に共通点のある商品を表示します。
出品フォームでは、募集中の探しものを使って同じ手法で語句の重みを学習します。商品名・説明と文章が近く、カテゴリと予算が合う投稿を最大3件表示します。受付終了済みと自分自身の投稿は候補から外します。

## Gemini

`GEMINI_API_KEY` と、対象アカウントで利用できるモデルIDを `GEMINI_MODEL` に設定してPythonサーバーを起動します。商品名・カテゴリ・状態のみを送信し、返った説明は出品者が編集してから保存できます。[Gemini APIの仕様](https://aistudio.google.com/api-reference/interactions-api)

Cloud Runでは `GEMINI_GOOGLE_CLOUD_PROJECT` に課金先プロジェクトIDを設定すると、実行サービスアカウントでGoogle CloudのGeminiを利用します。APIを有効にし、サービスアカウントに `aiplatform.endpoints.predict` 権限を付与して、`GEMINI_MODEL=gemini-3.1-flash-lite` を設定します。ローカルで同じ接続方式を使う場合は、Python 3.10以上で `server/requirements.txt` をインストールし、アプリケーションのデフォルト認証情報を設定します。生成はアプリ全体で1日30回（UTC）、利用者ごとに1分4回までです。[Google CloudのGemini API](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/models/inference)

## データとAPI

`users` が出品者・購入者および `sessions` に関連し、`listings` に販売状態と購入日時を記録します。`wants` に探しもの、`want_offers` に探しものと出品の対応を記録します。商品の購入は販売可能な行を条件付きで更新し、同時購入が発生しても成功するのは1件です。ログインや投稿、Geminiへのリクエストの回数はDBで管理するため、Cloud Runに複数のインスタンスがあっても共有されます。

- `GET /api/health`, `GET /api/catalog`, `GET /api/me`, `GET /api/purchases`, `GET /api/wants`
- `POST /api/register`, `/api/login`, `/api/logout`
- `POST /api/listings`, `/api/purchase`, `/api/estimate`, `/api/description`
- `POST /api/wants`, `/api/wants/close`

```sh
python3 -m unittest discover -s server -q
npm --prefix web test
```

## Cloud Run・Cloud SQL・Vercel

1. Google CloudでCircu用のCloud SQL for PostgreSQLのデータベースとDBユーザーを用意します。Cloud Runの実行サービスアカウントにCloud SQL Clientを付与し、使用するSecret Managerのシークレットへのアクセスを許可します。`DATABASE_URL` は libpq 接続文字列で、Cloud SQLのUnixソケットを使う場合は `host=/cloudsql/接続名 dbname=circu user=アプリ用ユーザー password=パスワード` の形式です。これをSecret Managerに保存します。[Cloud SQLの接続手順](https://docs.cloud.google.com/sql/docs/postgres/connect-run)
2. リポジトリのルートで、対象プロジェクト、リージョン、Cloud SQLの接続名、実行サービスアカウント、DB接続文字列のシークレット名を指定してデプロイします。初回起動時にテーブルとデモ商品が作成されます。

   ```sh
   gcloud run deploy circu-api --source=server \
     --project="$CIRCU_GCP_PROJECT" --region="$CIRCU_GCP_REGION" \
     --service-account="$CIRCU_SERVICE_ACCOUNT" \
     --add-cloudsql-instances="$CIRCU_SQL_INSTANCE" \
     --set-secrets="DATABASE_URL=$CIRCU_DATABASE_SECRET:latest" \
     --allow-unauthenticated --concurrency=4 --max-instances=2 --timeout=30s
   ```

   Cloud RunのURLで `/api/health` が `{"ok": true}` を返すことを確かめます。Geminiを使う場合は、上記のGoogle Cloud向け設定を追加します。

3. VercelのRoot Directoryを `web` に設定し、`CIRCU_API_ORIGIN` にCloud RunのHTTPS URLを入れてデプロイします。`web/vercel.ts` が `/api/*` をCloud Runに転送するため、ブラウザーからは画面とAPIが同じオリジンになります。Cloud RunのコンテナではSecure Cookieが有効です。VercelのURLで登録、出品、別アカウントでのデモ購入、購入履歴の反映までを確認します。[Vercelの外部URLへのリライト](https://vercel.com/docs/routing/rewrites)

ローカルのSQLiteとCloud SQLにはそれぞれ別のデータが保存されます。PostgreSQLでテストする場合は、`server/requirements.txt` をインストールし、テスト用DBの接続文字列を `TEST_DATABASE_URL` に設定して上記のテストコマンドを実行します。

# Circu — フリマアプリのハッカソンMVP

Circuは、買い手が欲しいものを伝えるところから始まるフリマアプリです。「探しものポスト」に使い道と予算を書くと、出品データから学習したモデルが予算内の商品を理由つきで薦めます。売り手も出品フォームから条件の合う探しものを見つけ、その投稿に応える形で出品できます。出品時に価格推定とGeminiによる説明文の下書きも使えます。

**[公開デモを開く](https://circu-market-demo.vercel.app/)**

## ハッカソンの必須要件

| 要件 | Circuで確認するところ |
| --- | --- |
| 技術スタック | PythonのAPIとReactの画面 |
| ユーザー登録・認証 | メニューの「ログイン」「登録する」とログアウト |
| 商品出品 | 「出品する」から商品名・説明・カテゴリ・状態・価格を登録。商品写真を1枚添付できる |
| 商品購入 | 別アカウントで商品をデモ購入し、購入履歴と売り切れを確認 |
| DM（Webコース） | 商品詳細から出品者へメッセージを送り、買い手と売り手がメッセージ一覧からその会話を開いて返信できる |
| Gemini API連携 | 出品フォームでGoogle CloudのGemini APIを使い、商品説明の下書きを生成する |
| 教師あり学習（AIコース） | 「デモ価格を推定する」で、カテゴリと商品の状態を使った価格の回帰を確認 |
| 教師なし学習（AIコース） | 商品一覧で、k-meansで分けた価格と状態のグループを「お手頃」「スタンダード」「プレミアム」として表示 |
| 指定サービスへの公開 | フロントエンドはVercel、APIはCloud Run、データはCloud SQL |

## 評価項目と確認箇所

| 評価の観点 | 審査で確認できること |
| --- | --- |
| 技術・設計 | React/Vite、PythonのAPI、PostgreSQLで画面・取引・保存を分担。商品を購入できるのは先着1件であることや履歴の閲覧権限をAPIテストで確認。GitHub Actionsが変更ごとにテストとビルドを実行 |
| 完成度・使いやすさ | 商品一覧から詳細・購入へ進む流れと、買い手の投稿に売り手が応える流れを公開デモで操作。出品前に商品写真をプレビューでき、購入後は履歴・売り切れ・探しものの受付終了を確認できる |
| テーマ・AIの価値・独自性 | 探しものと出品を双方向に推薦。文章の類似度と予算・カテゴリを使い、買い手は候補を絞り、売り手は探している相手を見つけられる |
| 発表 | 下記のデモで課題、推薦が役立つ場面、取引の結果を順に見せる。価格推定の検証結果と合成データを使った範囲も説明できる |

[UTTCハッカソンの必須要件](https://app.notion.com/p/utokyotechclub/hackathon-3b4b8178296f80288c68c77b71d5a308#3b4b8178296f80149294f798f13ee630) · [評価項目](https://app.notion.com/p/utokyotechclub/hackathon-3b4b8178296f80288c68c77b71d5a308#3b4b8178296f80debeccd15d91c0add8)

## 起動方法

リポジトリのルートで以下を実行します。Python 3.11以上（SQLite 3.35以上）、Node.js 22.12以上が必要です。カリキュラムのリポジトリ内では `hackathon/` がこのアプリのルートです。

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r server/requirements.txt
(cd web && npm ci && npm run build)
python3 server/market.py
```

ブラウザで `http://127.0.0.1:8765/` を開きます。MacBookのCursorからMac mini上で起動する場合は、Ports画面で `8765` を転送します。初回起動時にSQLiteデータベースとデモ商品16件が作成されます。`MARKET_DB` でDBの保存先、`PORT` でポートを指定できます。

フロントエンドの開発時は、別ターミナルで `npm --prefix web run dev` を実行します。Viteの `/api` プロキシがPythonサーバーに接続します。

## デモの流れ

1. **買い手が希望を書く。** 「探しものを書く」に「旅行に持っていけるフィルムカメラがほしい」、予算「12000」、カテゴリ「家電」と入力する。「候補を探す」で既存商品の推薦理由を確認し、買い手のアカウントで投稿する。
2. **売り手が応える。** 別のアカウントで「コンパクトなフィルムカメラ」を「家電」「良好」で出品する。写真と説明を添え、「デモ価格を推定する」を試した後、価格を「9500」にする。「探しものに応える」から手順1の投稿を選び、出品する。
3. **購入と受付終了を確認する。** 買い手で「探しものポスト」から手順1の投稿を開く。「この探しものへの出品」から商品をデモ購入し、購入履歴を確認する。投稿に戻ると受付終了と商品の売り切れが分かる。

初期状態にはサンプル投稿2件と、AIで生成したイメージ画像つきのデモ商品16件があります。各カテゴリに4件ずつあり、商品一覧ではカテゴリの絞り込みと価格順の並べ替えを併用できます。買い手と売り手を別のブラウザプロファイルで開いておくと、発表中に切り替えやすくなります。デモ購入に請求や配送は発生しません。

DMは、売り手アカウントで出品した商品を買い手アカウントで開いて試せます。商品詳細から出品者へメッセージを送り、売り手側の「メッセージ」で会話を開いて返信します。買い手側で同じ会話を開くと返信が読めます。

探しものを公開しておくと、受付中に予算と指定カテゴリに合い、探しものの文章に近い商品が出品されたときに、投稿者の「通知」に届きます。探しものにひもづけて出品された商品も対象です。通知を開くと、該当する商品詳細へ進めます。

## モデルと評価

分類と価格推定には固定シードで生成した288件の合成データを使用しています。教師ありモデルはカテゴリ・状態別の価格平均を学習します。学習に使わなかった72件での平均絶対誤差は547円、学習データの全体平均を使う基準では2,142円でした。教師なしモデルは対数価格と状態を特徴量としたk-meansです。合成データの評価値は実際の相場を示しません。

商品レコメンドでは、現在の出品一覧から商品名・説明の文字2-gramの出現頻度を学習します。TF-IDFのコサイン類似度に、カテゴリの一致と価格の近さを加えて近傍を順位付けし、閲覧中の商品と売り切れを除く上位3件を表示します。
探しものの候補にも同じモデルを使います。販売中かつ予算内の商品に絞り、カテゴリの指定があれば一致する商品だけを比べます。指定がない場合は文章に共通点のある商品を表示します。
出品フォームでは、募集中の探しものを使って同じ手法で語句の重みを学習します。商品名・説明と文章が近く、カテゴリと予算が合う投稿を最大3件表示します。受付終了済みと自分自身の投稿は候補から外します。

買い手向け推薦の確認では、デモ用の17商品と、正解を手作業で決めた12件の希望を使用しました。予算・カテゴリで絞った新着順と比べ、正解がある10件で1位に正解が出たのは9件（新着順は1件）、上位3件の順位を加味したMRR@3は0.900（同0.367）でした。対象商品がない2件では、2件とも候補なしと判定しました（新着順は0件）。`npm --prefix web test` で同じ比較を再現できます。結果はこのデモ用データでの値です。

### 商品詳細の関連推薦に使う公開データ

商品詳細の「似ている商品」では、商品名・説明・カテゴリ・価格の近さに加えて、米国Mercariが公開した **MerRec** の閲覧ログから学んだカテゴリの遷移確率を使います。同じセッション内で、あるカテゴリの商品を見た後にどのカテゴリの商品を見たかを集計し、関連商品の順位に15%の重みで加えています。

学習には2023年5月の公開Parquetファイル1個（504,013行）を使いました。5月25日を境に、セッションが重ならないよう学習176,581件と評価42,377件のカテゴリ遷移に分けました。ファイルの版、カテゴリの対応関係、評価結果は[学習スクリプト](scripts/train_merrec_transitions.py)と[集計結果](web/merrec-category-transitions.json)に記録しています。公開版で読み込むのは、この集計結果です。

次に閲覧されるカテゴリの1位正解率は、カテゴリ遷移モデルが91.0%、全体の閲覧人気順が61.6%、直前と同じカテゴリを選ぶ基準が91.0%でした。同カテゴリを優先する基準との確率の比較では、対数損失が0.394から0.362に下がりました。比較の対象は、MerRecの評価分に含まれるカテゴリの閲覧順です。

再現するときは、`pandas` と `pyarrow` を用意し、固定版の[元ファイル](https://huggingface.co/datasets/mercari-us/merrec/resolve/dd2b3c6f6f19d4814bb839ee6e8ab41926a14343/20230501/000000000000.parquet)を手元に保存してから実行します。

```sh
python3 scripts/train_merrec_transitions.py /tmp/000000000000.parquet --output web/merrec-category-transitions.json
```

データ提供元はMercari USです。公開データをカテゴリ遷移の集計表に加工し、非商用のハッカソンデモに使っています。[MerRec Dataset](https://huggingface.co/datasets/mercari-us/merrec) · [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)

## Gemini

`GEMINI_API_KEY` と、対象アカウントで利用できるモデルIDを `GEMINI_MODEL` に設定してPythonサーバーを起動します。今回の商品名・カテゴリ・状態に加え、同カテゴリで商品名が近い公開出品を最大3件、説明の書き方の参考として送ります。参考出品が見つからない場合は今回の商品情報だけで生成します。返った説明は出品者が編集してから保存できます。[Gemini APIの仕様](https://aistudio.google.com/api-reference/interactions-api)

Cloud Runでは `GEMINI_GOOGLE_CLOUD_PROJECT` に課金先プロジェクトIDを設定すると、実行サービスアカウントでGoogle CloudのGeminiを利用します。APIを有効にし、サービスアカウントに `aiplatform.endpoints.predict` 権限を付与して、`GEMINI_MODEL=gemini-3.1-flash-lite` を設定します。ローカルで同じ接続方式を使う場合は、起動手順に加えてアプリケーションのデフォルト認証情報を設定します。生成はアプリ全体で1日30回（UTC）、利用者ごとに1分4回までです。[Google CloudのGemini API](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/models/inference)

## データとAPI

`users` が出品者・購入者および `sessions` に関連し、`listings` に販売状態と購入日時を記録します。`wants` に探しもの、`want_offers` に探しものと出品の対応を記録します。商品の購入は販売可能な行を条件付きで更新し、同時購入が発生しても成功するのは1件です。ログインや投稿、Geminiへのリクエストの回数はDBで管理するため、Cloud Runに複数のインスタンスがあっても共有されます。

商品写真はブラウザで縮小し、APIで内容を確認して付加情報を除いたJPEGに変換します。`listing_photos` に保存し、商品一覧から必要な画像だけを別リクエストで取得します。公開写真の応答には共有キャッシュ向けの保持時間を設定しています。

- `GET /api/health`, `GET /api/catalog`, `GET /api/me`, `GET /api/purchases`, `GET /api/wants`
- `GET /api/listing-photos/:id`
- `POST /api/register`, `/api/login`, `/api/logout`
- `POST /api/listings`, `/api/purchase`, `/api/estimate`, `/api/description`
- `POST /api/wants`, `/api/wants/close`
- `GET /api/conversations`, `POST /api/conversations`
- `GET /api/conversations/:id`, `POST /api/conversations/:id`
- `GET /api/notifications`, `POST /api/notifications/read`

メッセージの会話は商品ごとに買い手と出品者をひもづけ、サーバーで参加者を確認してから、会話とメッセージを取得・保存します。

新着通知は出品を保存するときに作成し、探しものごとに同じ出品の通知を一件だけ記録します。通知の取得と既読の更新は、その探しものの投稿者に限ります。

```sh
python3 -m unittest discover -s server -q
npm --prefix web test
```

[GitHub Actions](https://github.com/incognito-54/circu-hackathon/actions)は `main` へのpushとプルリクエストで動きます。フロントエンドは `npm ci`・推薦機能のテスト・ビルド、APIはSQLiteと使い捨てのPostgreSQLで同じテストを実行します。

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

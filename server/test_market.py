import base64
import io
import json
import os
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from http.cookiejar import CookieJar
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener
from uuid import uuid4

from PIL import Image

import market
from listing_photos import MAX_BYTES, MAX_DIMENSION


PHOTO_LISTING = {"title": "写真付きのコーヒー器具", "description": "写真管理テスト用です。",
                 "category": "暮らし", "condition": "良好", "price": 1800}


def image_bytes(format="JPEG", size=(160, 90), **options):
    with Image.new("RGB", size, "#78462c") as image, io.BytesIO() as output:
        image.save(output, format, **options)
        return output.getvalue()


def encode_photo(raw):
    return base64.b64encode(raw).decode("ascii")


class MarketplaceTest(unittest.TestCase):
    def setUp(self):
        dsn = os.environ.get("TEST_DATABASE_URL")
        if dsn:
            import psycopg
            from psycopg.conninfo import make_conninfo
            from psycopg.sql import Identifier, SQL

            name = f"test_{uuid4().hex}"
            schema = Identifier(name)
            with psycopg.connect(dsn) as db:
                db.execute(SQL("CREATE SCHEMA {}").format(schema))

            def drop_schema():
                with psycopg.connect(dsn) as db:
                    db.execute(SQL("DROP SCHEMA {} CASCADE").format(schema))

            self.addCleanup(drop_schema)
            test_dsn = make_conninfo(dsn, options=f"-c search_path={name}")
        else:
            test_dsn = ""
            temp = tempfile.TemporaryDirectory()
            self.addCleanup(temp.cleanup)
            self.enter_patch(patch.object(market, "DB", Path(temp.name) / "test.sqlite3"))
        self.enter_patch(patch.dict(os.environ, {"DATABASE_URL": test_dsn, "GEMINI_GOOGLE_CLOUD_PROJECT": ""}))
        market.init_db()
        self.server = market.ThreadingHTTPServer(("127.0.0.1", 0), market.Handler)
        self.addCleanup(self.server.server_close)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.shutdown)
        self.url = f"http://127.0.0.1:{self.server.server_port}/api/"
        self.guest = build_opener(HTTPCookieProcessor(CookieJar()))

    def enter_patch(self, patcher):
        patcher.start()
        self.addCleanup(patcher.stop)

    def call(self, client, path, data=None):
        request = Request(self.url + path, data=None if data is None else json.dumps(data).encode(),
                          headers={"Content-Type": "application/json"})
        try:
            response = client.open(request, timeout=8)
        except HTTPError as error:
            response = error
        with response:
            return response.code, json.load(response)

    def register(self, name):
        client = build_opener(HTTPCookieProcessor(CookieJar()))
        self.assertEqual(self.call(client, "register", {"name": name, "password": "synthetic-password"})[0], 201)
        return client

    def test_purchase_is_atomic_and_private(self):
        seller = self.register("テスト出品者")
        buyer_a = self.register("購入者A")
        buyer_b = self.register("購入者B")
        listing = {"title": "テスト商品", "description": "テスト用", "category": "暮らし", "condition": "良好", "price": 2000}
        self.assertEqual(self.call(self.guest, "listings", listing)[0], 401)
        status, created = self.call(seller, "listings", listing)
        self.assertEqual(status, 201)
        order = {"id": created["id"]}
        self.assertEqual(self.call(seller, "purchase", order)[0], 409)
        with ThreadPoolExecutor() as executor:
            outcomes = list(executor.map(lambda client: self.call(client, "purchase", order)[0], (buyer_a, buyer_b)))
        self.assertEqual(sorted(outcomes), [200, 409])
        for buyer, outcome in zip((buyer_a, buyer_b), outcomes):
            history = self.call(buyer, "purchases")[1]["items"]
            self.assertEqual([entry["id"] for entry in history], [order["id"]] if outcome == 200 else [])
        self.assertEqual(self.call(self.guest, "purchases")[0], 401)
        latest = self.call(self.guest, "catalog")[1]["items"][0]
        self.assertEqual(latest["sold"], 1)
        self.assertNotIn("buyer_id", latest)

    def test_listing_conversation_is_private_and_supports_replies(self):
        seller = self.register("メッセージ出品者")
        buyer = self.register("メッセージ購入希望者")
        outsider = self.register("別の購入希望者")
        listing = {"listing_id": self.call(seller, "listings", PHOTO_LISTING)[1]["id"]}

        self.assertEqual(self.call(self.guest, "conversations")[0], 401)
        self.assertEqual(self.call(self.guest, "conversations", listing)[0], 401)
        self.assertEqual(self.call(seller, "conversations", listing)[0], 409)
        self.assertEqual(self.call(buyer, "conversations", {"listing_id": True})[0], 400)
        self.assertEqual(self.call(buyer, "conversations", {"listing_id": 2**63})[0], 400)
        self.assertEqual(self.call(buyer, "conversations", {"listing_id": 2**63 - 1})[0], 404)
        with ThreadPoolExecutor(max_workers=2) as executor:
            first = executor.submit(self.call, buyer, "conversations", listing)
            second = executor.submit(self.call, buyer, "conversations", listing)
            status, opened = first.result()
            self.assertEqual(second.result(), (status, opened))
        self.assertEqual(status, 200)
        path = f"conversations/{opened['id']}"

        self.assertEqual(self.call(seller, "conversations"), (200, {"conversations": []}))
        self.assertEqual(self.call(buyer, "conversations"), (200, {"conversations": []}))
        status, empty = self.call(buyer, path)
        self.assertEqual(status, 200)
        self.assertEqual(empty["messages"], [])
        self.assertIsNone(empty["conversation"]["last_message"])
        self.assertEqual(self.call(self.guest, path)[0], 401)
        self.assertEqual(self.call(outsider, path)[0], 404)
        self.assertEqual(self.call(outsider, path, {"body": "他人の会話"})[0], 404)
        self.assertEqual(self.call(buyer, "conversations/99999999999999999999")[0], 404)
        for body in (" ", "あ" * 1001, "a\x00b", "\ud800"):
            self.assertEqual(self.call(buyer, path, {"body": body})[0], 400)

        inquiry = "  まだ購入できますか？\n発送日はいつですか？  "
        status, sent = self.call(buyer, path, {"body": inquiry})
        self.assertEqual(status, 201)
        status, second_thread = self.call(outsider, "conversations", listing)
        self.assertEqual(status, 200)
        self.assertNotEqual(second_thread["id"], opened["id"])
        self.assertEqual(self.call(outsider, f"conversations/{second_thread['id']}", {"body": "在庫の確認"})[0], 201)
        reply = "購入できます。金曜に発送予定です。"
        status, answered = self.call(seller, path, {"body": reply})
        self.assertEqual(status, 201)
        market.init_db()

        status, seller_inbox = self.call(seller, "conversations")
        self.assertEqual(status, 200)
        self.assertEqual([row["id"] for row in seller_inbox["conversations"]], [opened["id"], second_thread["id"]])
        self.assertEqual(seller_inbox["conversations"][0]["counterpart"], "メッセージ購入希望者")
        status, detail = self.call(buyer, path)
        self.assertEqual(status, 200)
        messages = detail["messages"]
        self.assertEqual(detail["conversation"], {
            **opened, **listing, "title": PHOTO_LISTING["title"], "counterpart": "メッセージ出品者",
            "last_message": reply, "updated_at": messages[-1]["created_at"],
        })
        self.assertEqual([(m["id"], m["sender_name"], m["mine"], m["body"]) for m in messages], [
            (sent["id"], "メッセージ購入希望者", True, inquiry.strip()),
            (answered["id"], "メッセージ出品者", False, reply),
        ])
        self.assertEqual([m["mine"] for m in self.call(seller, path)[1]["messages"]], [False, True])
        self.assertEqual(self.call(outsider, path)[0], 404)

    def test_session_and_models(self):
        client = self.register("テストユーザー")
        account = {"name": "テストユーザー", "password": "synthetic-password"}
        self.assertEqual(self.call(client, "logout", {})[0], 200)
        self.assertIsNone(self.call(client, "me")[1]["user"])
        self.assertEqual(self.call(client, "login", {**account, "password": "incorrect-password"})[0], 401)
        self.assertEqual(self.call(client, "login", account)[0], 200)
        payload = {"category": "家電", "condition": "良好"}
        status, estimate = self.call(client, "estimate", payload)
        self.assertEqual(status, 200)
        self.assertGreater(estimate["price"], 100)
        self.assertLess(estimate["metrics"]["mae"], estimate["metrics"]["baseline_mae"])
        self.assertTrue(all(item["segment"] for item in self.call(client, "catalog")[1]["items"]))
        with patch.dict(os.environ, {"GEMINI_API_KEY": "", "GEMINI_MODEL": ""}):
            self.assertEqual(self.call(client, "description", {**payload, "title": "カメラ"})[0], 503)
        model_reply = {"steps": [{"type": "model_output", "content": [{"type": "text", "text": "説明文の下書き"}]}]}
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key", "GEMINI_MODEL": "test"}), \
                patch.object(market, "urlopen", return_value=io.BytesIO(json.dumps(model_reply).encode())) as call:
            result = self.call(client, "description", {**payload, "title": "カメラ", "password": "do not send"})
            self.assertEqual(result, (200, {"description": "説明文の下書き"}))
            request = json.loads(call.call_args.args[0].data)
            self.assertNotIn("do not send", request["input"])
            self.assertEqual(json.loads(request["input"])["参考出品"][0]["商品名"], "フィルムカメラ入門セット")
        with patch.dict(os.environ, {"GEMINI_API_KEY": "", "GEMINI_GOOGLE_CLOUD_PROJECT": "demo-project",
                                     "GEMINI_MODEL": "gemini-3.1-flash-lite"}), \
                patch.object(market, "gemini_cloud_description", return_value="説明文の下書き") as call:
            result = self.call(client, "description", {**payload, "title": "炊飯器", "password": "do not send"})
            self.assertEqual(result, (200, {"description": "説明文の下書き"}))
            project, model, product = call.call_args.args
            self.assertEqual((project, model), ("demo-project", "gemini-3.1-flash-lite"))
            self.assertEqual(json.loads(product), {
                "今回の商品": {"商品名": "炊飯器", "カテゴリ": "家電", "状態": "良好"}, "参考出品": [],
            })

    def test_description_ranks_similar_listings_in_the_same_category(self):
        seller = self.register("参考出品者")
        category, condition = "暮らし", "良好"
        example_text = "一文目で商品を紹介し、二文目で状態を補足します。" * 13
        for title, item_category in [("ガラスの急須", category), ("白い急須", category), ("陶器の急須", category),
                                     ("ガラス製の急須", category), ("ガラスの急須", "本・ホビー"), ("ワイングラス", category)]:
            listing = {"title": title, "description": example_text if item_category == category else "別カテゴリの出品です。",
                       "category": item_category,
                       "condition": condition, "price": 1500}
            self.assertEqual(self.call(seller, "listings", listing)[0], 201)

        with patch.dict(os.environ, {"GEMINI_GOOGLE_CLOUD_PROJECT": "demo-project", "GEMINI_MODEL": "test"}), \
                patch.object(market, "gemini_cloud_description", return_value="説明文の下書き") as call:
            listing = {"title": "ガラスの急須", "category": category, "condition": condition}
            self.assertEqual(self.call(seller, "description", listing), (200, {"description": "説明文の下書き"}))

        prompt = json.loads(call.call_args.args[2])
        examples = prompt["参考出品"]
        self.assertEqual(examples, [{"商品名": title, "説明の抜粋": example_text[:240]}
                                    for title in ("ガラスの急須", "ガラス製の急須", "陶器の急須")])

    def test_seed_and_login_name_limit(self):
        market.init_db()
        items = self.call(self.guest, "catalog")[1]["items"]
        self.assertEqual(len(items), 16)
        self.assertEqual([item["category"] for item in items[:4]], ["ファッション", "家電", "暮らし", "本・ホビー"])
        samples = self.call(self.guest, "wants")[1]["wants"]
        self.assertEqual(len(samples), 2)
        self.assertTrue(all(entry["sample"] for entry in samples))
        client = self.register("CaseSensitive")
        same_name = {"name": "casesensitive", "password": "synthetic-password"}
        self.assertEqual(self.call(client, "register", same_name)[0], 409)
        self.assertEqual(self.call(client, "login", same_name)[0], 200)

        now = time.time()
        with patch.object(market.time, "time", return_value=now):
            for _ in range(10):
                market.enforce_limits(("auth", market.session_digest("limited"), 60, 10))
            self.assertEqual(self.call(client, "login", {**same_name, "name": "LIMITED"})[0], 429)

    def test_expanded_seed_preserves_existing_catalog_and_purchase_history(self):
        legacy_titles = ("生成りのキャンバストート", "フィルムカメラ入門セット",
                         "陶器のコーヒードリッパー", "週末の写真集 3冊セット")
        with market.database() as db:
            # Recreate the catalog from before the expansion while keeping its existing IDs.
            demo_id = db.execute("SELECT id FROM users WHERE name = ?", (market.DEMO_SELLER,)).fetchone()["id"]
            db.execute("DELETE FROM listings WHERE seller_id = ? AND title NOT IN (?, ?, ?, ?)",
                       (demo_id, *legacy_titles))

        buyer = self.register("デモ商品を購入するユーザー")
        seller = self.register("同名の商品を出品するユーザー")
        original = self.call(self.guest, "catalog")[1]["items"]
        self.assertCountEqual([item["title"] for item in original], legacy_titles)
        purchase = {"id": original[0]["id"]}
        self.assertEqual(self.call(buyer, "purchase", purchase)[0], 200)
        history = self.call(buyer, "purchases")[1]["items"]
        shared_title = "サックスブルーのリネンシャツ"
        status, user_listing = self.call(seller, "listings", {**PHOTO_LISTING, "title": shared_title})
        self.assertEqual(status, 201)
        previous = {item["id"]: item for item in self.call(self.guest, "catalog")[1]["items"]}

        with ThreadPoolExecutor(max_workers=2) as executor:
            list(executor.map(lambda _: market.init_db(), range(2)))

        catalog = self.call(self.guest, "catalog")[1]["items"]
        seeded = [item for item in catalog if item["seller"] == market.DEMO_SELLER]
        self.assertCountEqual([item["title"] for item in seeded], [item[0] for item in market.ITEMS])
        self.assertEqual({item["id"]: item for item in catalog if item["id"] in previous}, previous)
        self.assertEqual(self.call(buyer, "purchases")[1]["items"], history)
        self.assertTrue(previous[purchase["id"]]["sold"])
        same_title = [item for item in catalog if item["title"] == shared_title]
        self.assertEqual(len(same_title), 2)
        self.assertEqual({item["seller"] for item in same_title}, {market.DEMO_SELLER, previous[user_listing["id"]]["seller"]})

    def test_want_offer_and_purchase(self):
        buyer = self.register("探しものの投稿者")
        seller = self.register("探しものの出品者")
        request = {"title": "コーヒーを家で淹れたい", "category": "暮らし", "budget": 3000}
        self.assertEqual(self.call(self.guest, "wants", request)[0], 401)
        self.assertEqual(self.call(buyer, "wants", {**request, "budget": 0})[0], 400)
        status, result = self.call(buyer, "wants", request)
        self.assertEqual(status, 201)
        want = result["id"]

        public_request = next(entry for entry in self.call(self.guest, "wants")[1]["wants"]
                              if entry["id"] == want)
        self.assertFalse(public_request["mine"])
        self.assertNotIn("requester_id", public_request)
        self.assertEqual(self.call(seller, "wants/close", {"id": want})[0], 404)

        offer = {"title": "コーヒーサーバー", "description": "試験用の出品です。", "category": "暮らし",
                 "condition": "良好", "price": 2500, "want_id": want}
        self.assertEqual(self.call(buyer, "listings", offer)[0], 409)
        self.assertEqual(self.call(seller, "listings", {**offer, "price": 3500})[0], 400)
        self.assertEqual(self.call(seller, "listings", {**offer, "category": "家電"})[0], 400)
        status, created = self.call(seller, "listings", offer)
        self.assertEqual(status, 201)
        listing = next(entry for entry in self.call(self.guest, "catalog")[1]["items"]
                       if entry["id"] == created["id"])
        self.assertEqual(listing["want_id"], want)

        self.assertEqual(self.call(buyer, "purchase", {"id": created["id"]}),
                         (200, {"purchased": created["id"], "closed_want_id": want}))
        self.assertEqual(self.call(buyer, "purchases")[1]["items"][0]["id"], created["id"])
        own_request = next(entry for entry in self.call(buyer, "wants")[1]["wants"] if entry["id"] == want)
        self.assertTrue(own_request["closed"])
        self.assertTrue(own_request["mine"])
        self.assertFalse(any(entry["id"] == want for entry in self.call(self.guest, "wants")[1]["wants"]))
        self.assertEqual(self.call(seller, "listings", offer)[0], 409)

    def test_want_can_be_closed_by_its_owner(self):
        buyer = self.register("探しものを閉じるユーザー")
        request = {"title": "A4が入るバッグを探したい", "budget": 5000}
        status, result = self.call(buyer, "wants", request)
        self.assertEqual(status, 201)
        for _ in range(2):
            self.assertEqual(self.call(buyer, "wants/close", result), (200, result))

    def test_new_matching_listings_create_private_want_notifications(self):
        buyer = self.register("通知の購入希望者")
        seller = self.register("通知の出品者")
        other = self.register("通知の別アカウント")
        request = {"title": "家でハンドドリップのコーヒーを淹れたい", "category": "暮らし", "budget": 2500}
        status, want = self.call(buyer, "wants", request)
        self.assertEqual(status, 201)
        status, closed_want = self.call(buyer, "wants", request)
        self.assertEqual(status, 201)
        self.assertEqual(self.call(buyer, "wants/close", closed_want)[0], 200)

        coffee = {**PHOTO_LISTING, "title": "耐熱ガラスのｺｰﾋｰサーバー", "price": 2500}
        self.assertEqual(self.call(buyer, "listings", coffee)[0], 201)
        for fields in ({"title": "木製の小物入れ", "description": "玄関で鍵を保管する箱です。"},
                       {"price": 2501}, {"category": "家電"}):
            self.assertEqual(self.call(seller, "listings", {**coffee, **fields})[0], 201)
        empty_inbox = (200, {"notifications": [], "unread_count": 0})
        self.assertEqual(self.call(buyer, "notifications"), empty_inbox)
        self.assertEqual(self.call(other, "notifications"), empty_inbox)
        self.assertEqual(self.call(self.guest, "notifications")[0], 401)
        self.assertEqual(self.call(self.guest, "notifications/read", {"id": 1})[0], 401)

        status, categoryless = self.call(other, "wants", {**request, "category": ""})
        self.assertEqual(status, 201)
        status, listed = self.call(seller, "listings", coffee)
        self.assertEqual(status, 201)
        status, described = self.call(seller, "listings", {**PHOTO_LISTING, "title": "キッチン用のガラス器",
            "description": "ハンドドリップのコーヒーを淹れるのに使えます。"})
        self.assertEqual(status, 201)
        status, linked = self.call(seller, "listings", {**coffee, "want_id": want["id"]})
        self.assertEqual(status, 201)
        status, direct_only = self.call(seller, "listings", {**PHOTO_LISTING, "title": "木製の台",
            "description": "小さな道具を収納できます。", "want_id": want["id"]})
        self.assertEqual(status, 201)

        market.init_db()
        status, inbox = self.call(buyer, "notifications")
        self.assertEqual(status, 200)
        self.assertEqual(inbox["unread_count"], 4)
        notifications = inbox["notifications"]
        self.assertEqual([row["listing_id"] for row in notifications],
                         [direct_only["id"], linked["id"], described["id"], listed["id"]])
        self.assertEqual({row["want_id"] for row in notifications}, {want["id"]})
        latest = notifications[0]
        self.assertEqual(latest, {"id": latest["id"], "want_id": want["id"], "want_title": request["title"],
            "listing_id": direct_only["id"], "listing_title": "木製の台", "price": PHOTO_LISTING["price"],
            "created_at": latest["created_at"], "read_at": None})
        self.assertIsInstance(latest["created_at"], int)
        self.assertEqual(self.call(seller, "notifications"), empty_inbox)
        self.assertEqual({row["want_id"] for row in self.call(other, "notifications")[1]["notifications"]},
                         {categoryless["id"]})
        self.assertEqual(self.call(other, "notifications")[1]["unread_count"], 3)
        target = {"id": latest["id"]}
        self.assertEqual(self.call(other, "notifications/read", target)[0], 404)
        self.assertEqual(self.call(buyer, "notifications/read", {"id": True})[0], 400)
        for _ in range(2):
            self.assertEqual(self.call(buyer, "notifications/read", target), (200, target))
            inbox = self.call(buyer, "notifications")[1]
            self.assertEqual(inbox["unread_count"], 3)
            self.assertIsInstance(inbox["notifications"][0]["read_at"], int)

    def test_listing_rolls_back_if_notification_creation_fails(self):
        seller = self.register("出品の巻き戻し確認用")
        with patch.object(market, "create_want_notifications", side_effect=market.Problem(503, "テスト用の失敗")):
            self.assertEqual(self.call(seller, "listings", PHOTO_LISTING)[0], 503)
        self.assertNotIn(PHOTO_LISTING["title"],
                         {item["title"] for item in self.call(self.guest, "catalog")[1]["items"]})

    def test_listing_photo_is_public_without_metadata_and_persists_after_purchase(self):
        seller = self.register("写真を登録する出品者")
        buyer = self.register("写真を確認する購入者")
        exif = Image.Exif()
        exif[271] = "synthetic-camera-info"
        photo = encode_photo(image_bytes(exif=exif, comment=b"discarded-comment" * 800))
        self.assertGreater(len(photo), market.JSON_BODY_LIMIT)
        self.assertEqual(self.call(self.guest, "listings", {**PHOTO_LISTING, "photo": photo})[0], 401)

        status, listing = self.call(seller, "listings", {**PHOTO_LISTING, "photo": photo})
        self.assertEqual(status, 201)
        item_id = listing["id"]
        catalog = self.call(self.guest, "catalog")[1]["items"]
        self.assertIs(catalog[0]["has_photo"], True)
        self.assertTrue(all(item["has_photo"] is False for item in catalog[1:]))
        self.assertNotIn("photo", catalog[0])

        url = f"{self.url}listing-photos/{item_id}"
        with self.guest.open(url, timeout=8) as response:
            self.assertEqual(response.code, 200)
            self.assertEqual(response.headers.get_content_type(), "image/jpeg")
            self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
            self.assertIn("s-maxage=86400", response.headers["Cache-Control"])
            self.assertNotIn("Set-Cookie", response.headers)
            body = response.read()
        with Image.open(io.BytesIO(body)) as normalized:
            self.assertEqual(normalized.size, (160, 90))
            self.assertEqual(dict(normalized.getexif()), {})
            self.assertNotIn("comment", normalized.info)
        with self.guest.open(Request(url, method="HEAD"), timeout=8) as response:
            self.assertEqual(int(response.headers["Content-Length"]), len(body))
            self.assertEqual(response.read(), b"")

        self.assertEqual(self.call(buyer, "purchase", listing)[0], 200)
        self.assertIs(self.call(buyer, "purchases")[1]["items"][0]["has_photo"], True)
        self.assertEqual(self.call(self.guest, "listing-photos/1")[0], 404)

    def test_malformed_photos_do_not_create_listings_or_raise_other_route_limits(self):
        seller = self.register("写真を検証する出品者")
        previous = self.call(self.guest, "catalog")[1]["items"]
        jpeg = image_bytes()
        invalid = (None, "not-base64!", encode_photo(image_bytes("PNG")), encode_photo(jpeg[:len(jpeg) // 2]),
                   encode_photo(image_bytes(size=(MAX_DIMENSION + 1, 3))), encode_photo(b"x" * (MAX_BYTES + 1)))
        for photo in invalid:
            self.assertEqual(self.call(seller, "listings", {**PHOTO_LISTING, "photo": photo})[0], 400)
        # The server rejects the declared size before reading any body. Testing with
        # headers alone avoids racing a client upload against the closed connection.
        for route, size in (("listings", 600 * 1024), ("estimate", 9000)):
            with self.subTest(route=route):
                connection = HTTPConnection("127.0.0.1", self.server.server_port, timeout=8)
                try:
                    connection.request("POST", f"/api/{route}", headers={
                        "Content-Type": "application/json", "Content-Length": str(size),
                    })
                    with connection.getresponse() as response:
                        self.assertEqual(response.status, 413)
                finally:
                    connection.close()
        self.assertEqual(self.call(self.guest, "catalog")[1]["items"], previous)


if __name__ == "__main__":
    unittest.main()

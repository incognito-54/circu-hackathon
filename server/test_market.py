import io
import json
import os
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.cookiejar import CookieJar
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener
from uuid import uuid4

import market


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
            self.assertNotIn("do not send", call.call_args.args[0].data.decode())
        with patch.dict(os.environ, {"GEMINI_API_KEY": "", "GEMINI_GOOGLE_CLOUD_PROJECT": "demo-project",
                                     "GEMINI_MODEL": "gemini-3.1-flash-lite"}), \
                patch.object(market, "gemini_cloud_description", return_value="説明文の下書き") as call:
            result = self.call(client, "description", {**payload, "title": "カメラ", "password": "do not send"})
            self.assertEqual(result, (200, {"description": "説明文の下書き"}))
            project, model, product = call.call_args.args
            self.assertEqual((project, model), ("demo-project", "gemini-3.1-flash-lite"))
            self.assertEqual(json.loads(product), {"商品名": "カメラ", "カテゴリ": "家電", "状態": "良好"})

    def test_seed_and_login_name_limit(self):
        market.init_db()
        self.assertEqual(len(self.call(self.guest, "catalog")[1]["items"]), 4)
        client = self.register("CaseSensitive")
        same_name = {"name": "casesensitive", "password": "synthetic-password"}
        self.assertEqual(self.call(client, "register", same_name)[0], 409)
        self.assertEqual(self.call(client, "login", same_name)[0], 200)

        now = time.time()
        with patch.object(market.time, "time", return_value=now):
            for _ in range(10):
                market.enforce_limits(("auth", market.session_digest("limited"), 60, 10))
            self.assertEqual(self.call(client, "login", {**same_name, "name": "LIMITED"})[0], 429)


if __name__ == "__main__":
    unittest.main()

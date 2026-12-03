"""Same-origin marketplace API and static web server for the demo."""

import contextlib
import hashlib
import hmac
import json
import mimetypes
import os
from pathlib import Path
import secrets
import sqlite3
import time
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from learning import CATEGORIES, CONDITIONS, METRICS, cluster, estimate


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "web" / "dist"
DB = Path(os.environ.get("MARKET_DB", ROOT / ".market.sqlite3"))
TTL = 86_400
ITEMS = [
    ("生成りのキャンバストート", "A4が入る帆布のトートバッグ。内ポケットが1つあります。", "ファッション", "良好", 3200),
    ("フィルムカメラ入門セット", "35mmフィルム用。ストラップと説明書付き。", "家電", "良好", 9800),
    ("陶器のコーヒードリッパー", "1〜2杯用。色は深緑です。", "暮らし", "新品同様", 2500),
    ("週末の写真集 3冊セット", "風景写真を中心に集めた3冊。表紙に少し折れがあります。", "本・ホビー", "使用感あり", 1800),
]


class Problem(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


@contextlib.contextmanager
def database():
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        with db:
            yield db
    finally:
        db.close()


def init_db():
    with database() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
                salt BLOB NOT NULL, password BLOB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS listings (
                id INTEGER PRIMARY KEY, seller_id INTEGER NOT NULL REFERENCES users(id),
                title TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL,
                condition TEXT NOT NULL, price INTEGER NOT NULL CHECK(price > 0),
                buyer_id INTEGER REFERENCES users(id), purchased_at INTEGER,
                CHECK(buyer_id IS NULL OR buyer_id != seller_id)
            );
        """)
        seeded = db.execute("INSERT OR IGNORE INTO users VALUES (1, 'デモ出品者', X'', X'')")
        if seeded.rowcount:
            db.executemany("""INSERT INTO listings(seller_id, title, description, category, condition, price)
                VALUES (1, ?, ?, ?, ?, ?)""", ITEMS)


def field(data, key, minimum, maximum, label, trim=True):
    value = data.get(key)
    if isinstance(value, str):
        value = value.strip() if trim else value
        if minimum <= len(value) <= maximum:
            return value
    raise Problem(400, f"{label}は{minimum}〜{maximum}文字で入力してください。")


def product_fields(data):
    category = data.get("category")
    condition = data.get("condition")
    if not isinstance(category, str) or category not in CATEGORIES:
        raise Problem(400, "カテゴリを選んでください。")
    if not isinstance(condition, str) or condition not in CONDITIONS:
        raise Problem(400, "商品の状態を選んでください。")
    return category, condition


def password_hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)


def session_digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(db, user):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires <= ?", (int(time.time()),))
    db.execute("INSERT INTO sessions VALUES (?, ?, ?)", (session_digest(token), user, int(time.time()) + TTL))
    return token


def gemini_description(title, category, condition):
    key, model = os.getenv("GEMINI_API_KEY"), os.getenv("GEMINI_MODEL")
    if not key or not model:
        raise Problem(503, "Geminiの接続設定が必要です。")
    body = {
        "system_instruction": "入力された商品情報だけに基づく日本語の商品説明を100字程度で書く。未提供の仕様、使用回数、保証などは推測せず、説明文のみ返す。",
        "input": json.dumps({"商品名": title, "カテゴリ": category, "状態": condition}, ensure_ascii=False),
        "model": model,
        "store": False,
    }
    request = Request("https://generativelanguage.googleapis.com/v1beta/interactions",
                      data=json.dumps(body).encode(), headers={"Content-Type": "application/json",
                      "Api-Revision": "2026-05-20"})
    request.add_unredirected_header("x-goog-api-key", key)
    try:
        with urlopen(request, timeout=20) as response:
            interaction = json.load(response)
        text = "\n".join(content["text"] for step in interaction.get("steps", [])
                         if step.get("type") == "model_output" for content in step.get("content", [])
                         if content.get("type") == "text").strip()
        if text:
            return text[:800]
    except (OSError, URLError, ValueError, KeyError, TypeError):
        pass
    raise Problem(502, "商品説明を生成できませんでした。少し待ってから再試行できます。")


LIST_QUERY = """SELECT l.id, l.seller_id, l.title, l.description, l.category, l.condition, l.price,
               l.buyer_id IS NOT NULL AS sold, u.name AS seller
               FROM listings l JOIN users u ON u.id = l.seller_id"""


def cookie_header(token, ttl):
    secure = "; Secure" if os.getenv("MARKET_SECURE_COOKIE") == "1" else ""
    return f"market_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={ttl}{secure}"


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def json_body(self):
        if self.headers.get_content_type() != "application/json":
            raise Problem(415, "JSON形式で送信してください。")
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 8192:
                raise Problem(413, "送信内容が空か、サイズが上限を超えています。")
            data = json.loads(self.rfile.read(length))
        except (ValueError, UnicodeError):
            raise Problem(400, "JSONを読み取れませんでした。") from None
        if not isinstance(data, dict):
            raise Problem(400, "入力形式が正しくありません。")
        return data

    def token(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", "")).get("market_session")
            return cookie.value if cookie else ""
        except (CookieError, ValueError):
            return ""

    def dispatch(self, method):
        path = urlsplit(self.path).path
        try:
            if method == "GET" and not path.startswith("/api/"):
                self.static(path)
                return
            data = self.json_body() if method == "POST" else {}
            with database() as db:
                status, result, session = self.route(db, method, path, data)
            self.respond(status, result, session)
        except Problem as exc:
            self.respond(exc.status, {"error": str(exc)})
        except sqlite3.Error:
            self.respond(503, {"error": "データベースに接続できませんでした。"})

    def respond(self, status, result, session=None):
        body = json.dumps(result, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        if session is not None:
            self.send_header("Set-Cookie", cookie_header(session, TTL if session else 0))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def static(self, path):
        if path == "/":
            asset = ASSETS / "index.html"
        elif path.startswith("/assets/") and path.count("/") == 2 and path.split("/")[-1] not in ("", ".", ".."):
            asset = ASSETS / "assets" / path.split("/")[-1]
        else:
            raise Problem(404, "ページが見つかりません。")
        if not asset.is_file():
            raise Problem(404, "画面を表示するにはフロントエンドをビルドしてください。")
        body = asset.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(asset)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def route(self, db, method, path, data):
        token = self.token()
        user = db.execute("""SELECT u.id, u.name FROM users u JOIN sessions s ON u.id = s.user_id
            WHERE s.digest = ? AND s.expires > ?""", (session_digest(token), int(time.time()))).fetchone()
        if method == "GET":
            if path == "/api/health":
                return 200, {"ok": True}, None
            if path == "/api/me":
                return 200, {"user": dict(user) if user else None}, None
            if path == "/api/catalog":
                items = [dict(row) for row in db.execute(f"{LIST_QUERY} ORDER BY l.id DESC")]
                for item in items:
                    item["segment"] = cluster(item["price"], item["condition"])
                return 200, {"items": items, "categories": list(CATEGORIES), "conditions": list(CONDITIONS)}, None
            if path == "/api/purchases" and user:
                rows = db.execute(f"{LIST_QUERY} WHERE l.buyer_id = ? ORDER BY l.purchased_at DESC", (user["id"],))
                return 200, {"items": [dict(row) for row in rows]}, None
        if method == "POST":
            if path in ("/api/register", "/api/login"):
                name = field(data, "name", 2, 40, "ユーザー名")
                password = field(data, "password", 10, 128, "パスワード", trim=False)
                if path == "/api/register":
                    salt = secrets.token_bytes(16)
                    try:
                        inserted = db.execute("INSERT INTO users(name, salt, password) VALUES (?, ?, ?)",
                                              (name, salt, password_hash(password, salt)))
                    except sqlite3.IntegrityError:
                        raise Problem(409, "そのユーザー名は使用済みです。") from None
                    userid = inserted.lastrowid
                else:
                    account = db.execute("SELECT * FROM users WHERE name = ?", (name,)).fetchone()
                    digest = password_hash(password, account["salt"] if account else bytes(16))
                    if not account or not hmac.compare_digest(digest, account["password"]):
                        raise Problem(401, "ユーザー名かパスワードを確認してください。")
                    userid, name = account["id"], account["name"]
                db.execute("DELETE FROM sessions WHERE digest = ?", (session_digest(token),))
                return (201 if path.endswith("register") else 200), {"user": {"id": userid, "name": name}}, create_session(db, userid)
            if path == "/api/logout":
                db.execute("DELETE FROM sessions WHERE digest = ?", (session_digest(token),))
                return 200, {"user": None}, ""
            if path == "/api/estimate":
                category, condition = product_fields(data)
                return 200, {"price": estimate(category, condition), "metrics": METRICS}, None
            if path in ("/api/listings", "/api/purchase", "/api/description"):
                if not user:
                    raise Problem(401, "ログインしてください。")
                if path == "/api/purchase":
                    item_id = data.get("id")
                    if type(item_id) is not int or not 0 < item_id < 2**63:
                        raise Problem(400, "商品が指定されていません。")
                    changed = db.execute("""UPDATE listings SET buyer_id = ?, purchased_at = ?
                        WHERE id = ? AND buyer_id IS NULL AND seller_id != ?""",
                        (user["id"], int(time.time()), item_id, user["id"]))
                    if not changed.rowcount:
                        raise Problem(409, "この商品は購入できません。販売状況を確認してください。")
                    return 200, {"purchased": item_id}, None
                category, condition = product_fields(data)
                title = field(data, "title", 2, 80, "商品名")
                if path == "/api/description":
                    return 200, {"description": gemini_description(title, category, condition)}, None
                description = field(data, "description", 1, 800, "説明")
                price = data.get("price")
                if type(price) is not int or not 100 <= price <= 1_000_000:
                    raise Problem(400, "価格は100〜1,000,000円の整数で入力してください。")
                item = db.execute("""INSERT INTO listings(seller_id, title, description, category, condition, price)
                    VALUES (?, ?, ?, ?, ?, ?)""", (user["id"], title, description, category, condition, price))
                return 201, {"id": item.lastrowid}, None
        if path == "/api/purchases":
            raise Problem(401, "ログインしてください。")
        raise Problem(404, "ページが見つかりません。")


if __name__ == "__main__":
    init_db()
    with ThreadingHTTPServer((os.getenv("MARKET_HOST", "127.0.0.1"), int(os.getenv("PORT", "8765"))), Handler) as server:
        server.serve_forever()

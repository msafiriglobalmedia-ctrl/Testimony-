"""TESTIMONY — CONNECT BEYOND
Production-oriented FastAPI backend foundation.

Version: 1.1.0
Features: account registration/login, secure sessions, profiles, avatar uploads,
community posts, likes, saved posts/reels, AI Council demo endpoint, static assets,
and original ambient piano audio.

This file uses SQLite and the Python standard library for authentication.
It preserves existing users/posts where their schema is compatible and applies
additive migrations. For persistent hosting, set TESTIMONY_DATA_DIR to a mounted
persistent directory (for example /opt/render/project/src/database).
"""

from __future__ import annotations

import hashlib
import json
import mimetypes
import os
import re
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from fastapi import FastAPI, File, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field


# ============================================================
# 1. APPLICATION AND PATH CONFIGURATION
# ============================================================

APP_NAME = "TESTIMONY — CONNECT BEYOND"
APP_VERSION = "1.1.0"
BASE_DIR = Path(__file__).resolve().parent

DATA_DIR = Path(
    os.getenv("TESTIMONY_DATA_DIR", str(BASE_DIR / "database"))
).expanduser().resolve()
DB_PATH = Path(
    os.getenv("TESTIMONY_DB_PATH", str(DATA_DIR / "testimony.db"))
).expanduser().resolve()

UPLOAD_DIR = DATA_DIR / "uploads"
AVATAR_DIR = UPLOAD_DIR / "avatars"
POST_MEDIA_DIR = UPLOAD_DIR / "posts"

for directory in (DATA_DIR, UPLOAD_DIR, AVATAR_DIR, POST_MEDIA_DIR):
    directory.mkdir(parents=True, exist_ok=True)

MAX_AVATAR_BYTES = 2 * 1024 * 1024
MAX_POST_MEDIA_BYTES = 100 * 1024 * 1024
MAX_POST_LENGTH = 2000
SESSION_DAYS = 7

COOKIE_NAME = "testimony_session"
COOKIE_SECURE_ENV = os.getenv("TESTIMONY_COOKIE_SECURE", "auto").lower()

ALLOWED_AVATAR_TYPES = {
    "image/jpeg": (".jpg", lambda b: b.startswith(b"\xff\xd8\xff")),
    "image/png": (".png", lambda b: b.startswith(b"\x89PNG\r\n\x1a\n")),
    "image/webp": (".webp", lambda b: len(b) >= 12 and b[:4] == b"RIFF" and b[8:12] == b"WEBP"),
}

ALLOWED_POST_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/quicktime": ".mov",
    "audio/mpeg": ".mp3",
    "audio/mp4": ".m4a",
    "audio/wav": ".wav",
}

app = FastAPI(
    title=APP_NAME,
    version=APP_VERSION,
    description="TESTIMONY social platform backend.",
)


# ============================================================
# 2. DATABASE UTILITIES AND NON-DESTRUCTIVE MIGRATIONS
# ============================================================

@contextmanager
def db_connection():
    connection = sqlite3.connect(
        str(DB_PATH),
        timeout=30,
        check_same_thread=False,
    )
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 30000")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def table_exists(db: sqlite3.Connection, table: str) -> bool:
    row = db.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        (table,),
    ).fetchone()
    return row is not None


def table_columns(db: sqlite3.Connection, table: str) -> set[str]:
    if not table_exists(db, table):
        return set()
    return {
        str(row["name"])
        for row in db.execute(f'PRAGMA table_info("{table}")').fetchall()
    }


def add_column_if_missing(
    db: sqlite3.Connection,
    table: str,
    column: str,
    definition: str,
) -> None:
    if column not in table_columns(db, table):
        db.execute(f'ALTER TABLE "{table}" ADD COLUMN "{column}" {definition}')


def initialize_database() -> None:
    """Create new tables and add missing fields without dropping user content."""
    with db_connection() as db:
        # User table: support older `name` and newer `display_name` layouts.
        if not table_exists(db, "users"):
            db.execute(
                """
                CREATE TABLE users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    display_name TEXT NOT NULL,
                    name TEXT,
                    email TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    username TEXT NOT NULL DEFAULT '',
                    bio TEXT NOT NULL DEFAULT '',
                    avatar_url TEXT,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
        else:
            user_columns = table_columns(db, "users")
            add_column_if_missing(db, "users", "display_name", "TEXT NOT NULL DEFAULT ''")
            add_column_if_missing(db, "users", "username", "TEXT NOT NULL DEFAULT ''")
            add_column_if_missing(db, "users", "bio", "TEXT NOT NULL DEFAULT ''")
            add_column_if_missing(db, "users", "avatar_url", "TEXT")
            add_column_if_missing(db, "users", "created_at", "TEXT")
            add_column_if_missing(db, "users", "updated_at", "TEXT")
            user_columns = table_columns(db, "users")
            if "name" in user_columns:
                db.execute(
                    "UPDATE users SET display_name=name "
                    "WHERE (display_name IS NULL OR display_name='') AND name IS NOT NULL"
                )
            elif "display_name" in user_columns:
                pass
            db.execute(
                "UPDATE users SET display_name='TESTIMONY Member' "
                "WHERE display_name IS NULL OR display_name=''"
            )
            db.execute(
                "UPDATE users SET bio='' WHERE bio IS NULL"
            )
            db.execute(
                "UPDATE users SET created_at=CURRENT_TIMESTAMP WHERE created_at IS NULL OR created_at=''"
            )
            db.execute(
                "UPDATE users SET updated_at=CURRENT_TIMESTAMP WHERE updated_at IS NULL OR updated_at=''"
            )

        db.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_testimony_users_email "
            "ON users(email)"
        )
        db.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_testimony_users_username "
            "ON users(username) WHERE username <> ''"
        )

        # Independent session table avoids depending on an earlier experimental schema.
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS testimony_sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                token_hash TEXT NOT NULL UNIQUE,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )
        db.execute(
            "CREATE INDEX IF NOT EXISTS idx_testimony_sessions_user "
            "ON testimony_sessions(user_id)"
        )

        # Posts table: preserve the legacy author/content/likes format.
        if not table_exists(db, "posts"):
            db.execute(
                """
                CREATE TABLE posts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    author TEXT NOT NULL DEFAULT 'Community Member',
                    content TEXT NOT NULL DEFAULT '',
                    caption TEXT,
                    media_url TEXT,
                    media_type TEXT,
                    video_url TEXT,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    likes INTEGER NOT NULL DEFAULT 0
                )
                """
            )
        else:
            for column, definition in (
                ("user_id", "INTEGER"),
                ("author", "TEXT NOT NULL DEFAULT 'Community Member'"),
                ("content", "TEXT NOT NULL DEFAULT ''"),
                ("caption", "TEXT"),
                ("media_url", "TEXT"),
                ("media_type", "TEXT"),
                ("video_url", "TEXT"),
                ("created_at", "TEXT"),
                ("likes", "INTEGER NOT NULL DEFAULT 0"),
            ):
                add_column_if_missing(db, "posts", column, definition)
            db.execute(
                "UPDATE posts SET created_at=CURRENT_TIMESTAMP "
                "WHERE created_at IS NULL OR created_at=''"
            )
            db.execute(
                "UPDATE posts SET likes=0 WHERE likes IS NULL"
            )
            db.execute(
                "UPDATE posts SET content=caption "
                "WHERE (content IS NULL OR content='') AND caption IS NOT NULL"
            )

        db.execute(
            "CREATE INDEX IF NOT EXISTS idx_testimony_posts_created "
            "ON posts(created_at DESC)"
        )
        db.execute(
            "CREATE INDEX IF NOT EXISTS idx_testimony_posts_user "
            "ON posts(user_id)"
        )

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS testimony_post_likes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                post_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(post_id, user_id),
                FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS saved_posts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                post_id INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(user_id, post_id),
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE
            )
            """
        )
        add_column_if_missing(db, "saved_posts", "created_at", "TEXT")
        db.execute(
            "UPDATE saved_posts SET created_at=CURRENT_TIMESTAMP WHERE created_at IS NULL OR created_at=''"
        )
        db.execute(
            "CREATE INDEX IF NOT EXISTS idx_testimony_saved_user "
            "ON saved_posts(user_id, created_at DESC)"
        )

        db.execute(
            """
            CREATE TABLE IF NOT EXISTS testimony_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                reporter_id INTEGER NOT NULL,
                post_id INTEGER,
                reason TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )

        # Private direct messages used by the four-tab Connect workspace.
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS testimony_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sender_id INTEGER NOT NULL,
                receiver_id INTEGER NOT NULL,
                text TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                read_at TEXT,
                FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY(receiver_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )
        db.execute(
            "CREATE INDEX IF NOT EXISTS idx_testimony_messages_pair "
            "ON testimony_messages(sender_id, receiver_id, id DESC)"
        )
        db.execute(
            "CREATE INDEX IF NOT EXISTS idx_testimony_messages_receiver "
            "ON testimony_messages(receiver_id, read_at, id DESC)"
        )


@app.on_event("startup")
def on_startup() -> None:
    initialize_database()
    print(f"{APP_NAME} v{APP_VERSION} database ready: {DB_PATH}")


# ============================================================
# 3. PASSWORD HASHING AND SESSION AUTHENTICATION
# ============================================================

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=64,
    )
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    """Verify current scrypt hashes and common earlier salt:hash formats."""
    if not stored:
        return False
    try:
        parts = stored.split("$")
        if len(parts) == 3 and parts[0].lower() == "scrypt":
            salt = bytes.fromhex(parts[1])
            expected = bytes.fromhex(parts[2])
        elif ":" in stored:
            salt_hex, digest_hex = stored.split(":", 1)
            if salt_hex.lower() == "scrypt":
                raise ValueError("Unsupported legacy hash format")
            salt = bytes.fromhex(salt_hex)
            expected = bytes.fromhex(digest_hex)
        elif len(parts) == 2:
            salt = bytes.fromhex(parts[0])
            expected = bytes.fromhex(parts[1])
        else:
            return False

        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=2**14,
            r=8,
            p=1,
            dklen=len(expected),
        )
        return secrets.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def cookie_is_secure(request: Request) -> bool:
    if COOKIE_SECURE_ENV in {"true", "1", "yes"}:
        return True
    if COOKIE_SECURE_ENV in {"false", "0", "no"}:
        return False
    forwarded = request.headers.get("x-forwarded-proto", "").lower()
    return request.url.scheme == "https" or forwarded == "https"


def create_session(response: Response, request: Request, user_id: int) -> None:
    token = secrets.token_urlsafe(48)
    expires = datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)
    with db_connection() as db:
        db.execute(
            "INSERT INTO testimony_sessions(user_id, token_hash, expires_at) VALUES(?,?,?)",
            (user_id, token_digest(token), expires.isoformat()),
        )
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        max_age=SESSION_DAYS * 24 * 60 * 60,
        expires=expires,
        path="/",
        secure=cookie_is_secure(request),
        httponly=True,
        samesite="lax",
    )


def get_current_user(request: Request, required: bool = True) -> dict[str, Any] | None:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        if required:
            raise HTTPException(status_code=401, detail="Please log in to continue.")
        return None

    now = datetime.now(timezone.utc).isoformat()
    with db_connection() as db:
        row = db.execute(
            """
            SELECT u.*
            FROM testimony_sessions s
            JOIN users u ON u.id=s.user_id
            WHERE s.token_hash=? AND s.expires_at>? 
            LIMIT 1
            """,
            (token_digest(token), now),
        ).fetchone()

    if row is None:
        if required:
            raise HTTPException(status_code=401, detail="Session expired. Please log in again.")
        return None
    return dict(row)


def public_user(user: dict[str, Any], include_email: bool = True) -> dict[str, Any]:
    display_name = user.get("display_name") or user.get("name") or "TESTIMONY Member"
    result = {
        "id": user.get("id"),
        "display_name": display_name,
        "name": display_name,
        "username": user.get("username") or "",
        "bio": user.get("bio") or "",
        "avatar_url": user.get("avatar_url"),
        "created_at": user.get("created_at"),
    }
    # Email is returned to the signed-in account owner, never on public profiles.
    if include_email:
        result["email"] = user.get("email") or ""
    return result


def insert_user_compatibly(
    db: sqlite3.Connection,
    display_name: str,
    email: str,
    password_hash: str,
) -> int:
    columns = table_columns(db, "users")
    values: dict[str, Any] = {
        "display_name": display_name,
        "name": display_name,
        "email": email,
        "password_hash": password_hash,
        "username": "",
        "bio": "",
        "avatar_url": None,
    }
    selected = [(key, value) for key, value in values.items() if key in columns]
    names = ",".join(f'"{key}"' for key, _ in selected)
    placeholders = ",".join("?" for _ in selected)
    cursor = db.execute(
        f"INSERT INTO users ({names}) VALUES ({placeholders})",
        tuple(value for _, value in selected),
    )
    return int(cursor.lastrowid)


# ============================================================
# 4. AUTHENTICATION API
# ============================================================

class RegisterPayload(BaseModel):
    display_name: str = Field(min_length=2, max_length=60)
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=8, max_length=256)


class LoginPayload(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=1, max_length=256)


@app.post("/api/auth/register")
async def register(payload: RegisterPayload, request: Request):
    display_name = payload.display_name.strip()
    email = payload.email.strip().lower()
    if len(display_name) < 2:
        raise HTTPException(status_code=400, detail="Display name is too short.")
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(status_code=400, detail="Enter a valid email address.")

    with db_connection() as db:
        exists = db.execute(
            "SELECT id FROM users WHERE lower(email)=lower(?) LIMIT 1",
            (email,),
        ).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")
        user_id = insert_user_compatibly(
            db,
            display_name,
            email,
            hash_password(payload.password),
        )
        user_row = db.execute(
            "SELECT * FROM users WHERE id=?",
            (user_id,),
        ).fetchone()

    return {
        "message": "Account created successfully. Please log in.",
        "user": public_user(dict(user_row)),
    }


@app.post("/api/auth/login")
async def login(payload: LoginPayload, request: Request):
    email = payload.email.strip().lower()

    with db_connection() as db:
        row = db.execute(
            "SELECT * FROM users WHERE lower(email)=lower(?) LIMIT 1",
            (email,),
        ).fetchone()

    if row is None:
        print("AUTH_DIAG: account_found=False")
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password."
        )

    stored = str(row["password_hash"] or "")

    if stored.startswith("$argon2"):
        scheme = "argon2"
    elif stored.startswith(("$2a$", "$2b$", "$2y$")):
        scheme = "bcrypt"
    elif stored.startswith("scrypt$"):
        scheme = "scrypt"
    elif stored.startswith("$pbkdf2"):
        scheme = "pbkdf2"
    elif ":" in stored:
        scheme = "salt-colon"
    else:
        scheme = "unknown"

    password_ok = verify_password(payload.password, stored)

    print(
        f"AUTH_DIAG: account_found=True "
        f"hash_scheme={scheme} "
        f"password_verified={password_ok}"
    )

    if not password_ok:
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password."
        )

    user = dict(row)
    response = JSONResponse({
        "message": "Login successful.",
        "user": public_user(user),
    })

    create_session(response, request, int(user["id"]))
    return response

    if row is None or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    user = dict(row)
    response = JSONResponse(
        {
            "message": "Login successful.",
            "user": public_user(user),
        }
    )
    create_session(response, request, int(user["id"]))
    return response


@app.get("/api/auth/me")
async def auth_me(request: Request):
    user = get_current_user(request)
    return {"user": public_user(user)}


@app.post("/api/auth/logout")
@app.post("/api/logout")
async def logout(request: Request):
    token = request.cookies.get(COOKIE_NAME)
    if token:
        with db_connection() as db:
            db.execute(
                "DELETE FROM testimony_sessions WHERE token_hash=?",
                (token_digest(token),),
            )
    response = JSONResponse({"message": "Logged out successfully."})
    response.delete_cookie(
        COOKIE_NAME,
        path="/",
        secure=cookie_is_secure(request),
        httponly=True,
        samesite="lax",
    )
    return response


# Older route aliases for clients from early prototypes.
@app.post("/api/register")
async def register_legacy(request: Request):
    data = await request.json()
    payload = RegisterPayload(
        display_name=data.get("display_name") or data.get("name") or "",
        email=data.get("email") or "",
        password=data.get("password") or "",
    )
    return await register(payload, request)


@app.post("/api/login")
async def login_legacy(request: Request):
    data = await request.json()
    payload = LoginPayload(
        email=data.get("email") or "",
        password=data.get("password") or "",
    )
    return await login(payload, request)


@app.get("/api/me")
async def me_legacy(request: Request):
    return await auth_me(request)


# ============================================================
# 5. PROFILE API
# ============================================================

@app.get("/api/profile/me")
@app.get("/api/profile")
async def profile_me(request: Request):
    user = get_current_user(request)
    return {"user": public_user(user)}


@app.patch("/api/profile")
async def update_profile(request: Request):
    user = get_current_user(request)
    try:
        data = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Send profile details as JSON.")

    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="Invalid profile details.")

    name = str(
        data.get("display_name", data.get("name", user.get("display_name") or user.get("name") or ""))
    ).strip()
    username = str(data.get("username", user.get("username") or "")).strip().lstrip("@").lower()
    bio = str(data.get("bio", user.get("bio") or "")).strip()

    if not 2 <= len(name) <= 60:
        raise HTTPException(status_code=400, detail="Display name must contain 2–60 characters.")
    if username and not re.fullmatch(r"[a-z0-9_]{3,30}", username):
        raise HTTPException(status_code=400, detail="Username must be 3–30 letters, numbers or underscores.")
    if len(bio) > 180:
        raise HTTPException(status_code=400, detail="Bio must be 180 characters or fewer.")

    with db_connection() as db:
        if username:
            duplicate = db.execute(
                "SELECT id FROM users WHERE lower(username)=? AND id<>? LIMIT 1",
                (username, user["id"]),
            ).fetchone()
            if duplicate:
                raise HTTPException(status_code=409, detail="That username is already taken.")

        columns = table_columns(db, "users")
        name_column = "display_name" if "display_name" in columns else "name"
        db.execute(
            f'UPDATE users SET "{name_column}"=?, username=?, bio=?, updated_at=CURRENT_TIMESTAMP WHERE id=?',
            (name, username, bio, user["id"]),
        )
        updated = db.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()

    return {"message": "Profile updated.", "user": public_user(dict(updated))}


@app.post("/api/profile/avatar")
async def upload_avatar(
    request: Request,
    file: UploadFile = File(...),
):
    user = get_current_user(request)
    content_type = (file.content_type or "").lower()
    validator = ALLOWED_AVATAR_TYPES.get(content_type)
    if validator is None:
        raise HTTPException(status_code=400, detail="Choose a JPG, PNG or WebP image.")

    content = await file.read(MAX_AVATAR_BYTES + 1)
    if not content or len(content) > MAX_AVATAR_BYTES:
        raise HTTPException(status_code=400, detail="Profile picture must be 2 MB or smaller.")

    extension, verify_magic = validator
    if not verify_magic(content):
        raise HTTPException(status_code=400, detail="The selected file is not a valid image.")

    filename = secrets.token_hex(16) + extension
    destination = AVATAR_DIR / filename
    destination.write_bytes(content)
    avatar_url = f"/media/avatars/{filename}"

    with db_connection() as db:
        db.execute(
            "UPDATE users SET avatar_url=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
            (avatar_url, user["id"]),
        )
        updated = db.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()

    return {
        "message": "Profile picture uploaded.",
        "avatar_url": avatar_url,
        "user": public_user(dict(updated)),
    }


@app.get("/api/users/{user_id}")
@app.get("/api/profile/{user_id}")
async def public_profile(user_id: int):
    with db_connection() as db:
        user = db.execute(
            "SELECT * FROM users WHERE id=? LIMIT 1",
            (user_id,),
        ).fetchone()
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")
    return {"user": public_user(dict(user), include_email=False)}


@app.get("/media/avatars/{filename}")
async def serve_avatar(filename: str):
    if not re.fullmatch(r"[a-f0-9]{32}\.(jpg|png|webp)", filename):
        raise HTTPException(status_code=404, detail="Profile picture not found.")
    path = (AVATAR_DIR / filename).resolve()
    if path.parent != AVATAR_DIR.resolve() or not path.is_file():
        raise HTTPException(status_code=404, detail="Profile picture not found.")
    return FileResponse(
        path,
        media_type=mimetypes.guess_type(str(path))[0] or "application/octet-stream",
        headers={"Cache-Control": "public, max-age=86400"},
    )


# ============================================================
# 6. POST AND REEL MEDIA STORAGE
# ============================================================

async def save_post_upload(upload: UploadFile) -> tuple[str, str]:
    content_type = (upload.content_type or "").lower()
    extension = ALLOWED_POST_TYPES.get(content_type)
    if extension is None:
        raise HTTPException(
            status_code=400,
            detail="Unsupported media type. Use an image, video or audio file.",
        )
    content = await upload.read(MAX_POST_MEDIA_BYTES + 1)
    if not content or len(content) > MAX_POST_MEDIA_BYTES:
        raise HTTPException(status_code=400, detail="Media file must be 100 MB or smaller.")
    filename = secrets.token_hex(16) + extension
    destination = POST_MEDIA_DIR / filename
    destination.write_bytes(content)
    return f"/media/posts/{filename}", content_type


@app.get("/media/posts/{filename}")
async def serve_post_media(filename: str):
    if not re.fullmatch(r"[a-f0-9]{32}\.(jpg|png|webp|gif|mp4|webm|mov|mp3|m4a|wav)", filename):
        raise HTTPException(status_code=404, detail="Media not found.")
    path = (POST_MEDIA_DIR / filename).resolve()
    if path.parent != POST_MEDIA_DIR.resolve() or not path.is_file():
        raise HTTPException(status_code=404, detail="Media not found.")
    return FileResponse(
        path,
        media_type=mimetypes.guess_type(str(path))[0] or "application/octet-stream",
        headers={"Cache-Control": "public, max-age=86400"},
    )


# ============================================================
# 7. COMMUNITY POSTS API
# ============================================================

@app.post("/api/posts")
async def create_post(request: Request):
    user = get_current_user(request)
    content_type = request.headers.get("content-type", "").lower()
    content = ""
    media_url = None
    media_type = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        content = str(form.get("content") or form.get("caption") or "").strip()
        upload = form.get("file") or form.get("media")
        if upload is not None and hasattr(upload, "filename") and getattr(upload, "filename", ""):
            media_url, media_type = await save_post_upload(upload)
    else:
        try:
            data = await request.json()
        except Exception:
            data = {}
        if not isinstance(data, dict):
            raise HTTPException(status_code=400, detail="Invalid post data.")
        content = str(data.get("content") or data.get("caption") or "").strip()
        # Accept only URLs already hosted by TESTIMONY or regular HTTPS media.
        supplied_media = data.get("video_url") or data.get("media_url")
        if supplied_media:
            parsed = urlparse(str(supplied_media))
            if parsed.scheme in {"https", "http"}:
                media_url = str(supplied_media)
                media_type = str(data.get("media_type") or "video/mp4")

    if len(content) > MAX_POST_LENGTH:
        raise HTTPException(status_code=400, detail=f"Post must be {MAX_POST_LENGTH} characters or fewer.")
    if not content and not media_url:
        raise HTTPException(status_code=400, detail="Write a story or choose media before publishing.")

    author = user.get("display_name") or user.get("name") or "Community Member"
    with db_connection() as db:
        columns = table_columns(db, "posts")
        fields: dict[str, Any] = {
            "user_id": user["id"],
            "author": author,
            "content": content,
            "caption": content,
            "media_url": media_url,
            "media_type": media_type,
            "video_url": media_url if media_type and media_type.startswith("video/") else None,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "likes": 0,
        }
        selected = [(key, value) for key, value in fields.items() if key in columns]
        names = ",".join(f'"{key}"' for key, _ in selected)
        placeholders = ",".join("?" for _ in selected)
        cursor = db.execute(
            f"INSERT INTO posts ({names}) VALUES ({placeholders})",
            tuple(value for _, value in selected),
        )
        post_id = cursor.lastrowid
        row = db.execute("SELECT * FROM posts WHERE id=?", (post_id,)).fetchone()

    return {"message": "Post published.", "post": serialize_post(dict(row), user_id=int(user["id"]))}


def serialize_post(post: dict[str, Any], user_id: int | None = None) -> dict[str, Any]:
    content = post.get("content") or post.get("caption") or ""
    media_url = post.get("video_url") or post.get("media_url")
    media_type = post.get("media_type") or ""
    author = post.get("author") or post.get("user_name") or "Community Member"
    result = {
        "id": post.get("id"),
        "user_id": post.get("user_id"),
        "author": author,
        "user_name": author,
        "content": content,
        "caption": content,
        "created_at": post.get("created_at"),
        "likes": int(post.get("likes") or post.get("likes_count") or 0),
        "media_url": media_url,
        "media_type": media_type,
        "video_url": post.get("video_url") or (
            media_url if str(media_type).startswith("video/") else None
        ),
        "user_avatar": post.get("user_avatar"),
        "saved": bool(post.get("saved")),
    }
    if user_id is not None:
        result["saved"] = bool(post.get("saved"))
    return result


@app.get("/api/posts")
async def list_posts(
    request: Request,
    limit: int = 50,
    offset: int = 0,
):
    limit = max(1, min(int(limit), 100))
    offset = max(0, int(offset))
    user = get_current_user(request, required=False)
    current_user_id = int(user["id"]) if user else None

    with db_connection() as db:
        columns = table_columns(db, "posts")
        if "user_id" in columns:
            rows = db.execute(
                """
                SELECT p.*, u.display_name AS user_display_name,
                       u.avatar_url AS user_avatar,
                       CASE WHEN sp.id IS NULL THEN 0 ELSE 1 END AS saved
                FROM posts p
                LEFT JOIN users u ON u.id=p.user_id
                LEFT JOIN saved_posts sp ON sp.post_id=p.id AND sp.user_id=?
                ORDER BY p.created_at DESC, p.id DESC
                LIMIT ? OFFSET ?
                """,
                (current_user_id or -1, limit, offset),
            ).fetchall()
        else:
            rows = db.execute(
                "SELECT * FROM posts ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
                (limit, offset),
            ).fetchall()

    posts = []
    for row in rows:
        post = dict(row)
        if post.get("user_display_name"):
            post["author"] = post["user_display_name"]
        posts.append(serialize_post(post, current_user_id))

    return {"posts": posts, "limit": limit, "offset": offset}


@app.post("/api/posts/{post_id}/like")
async def like_post(post_id: int, request: Request):
    user = get_current_user(request)
    with db_connection() as db:
        post = db.execute("SELECT id FROM posts WHERE id=?", (post_id,)).fetchone()
        if post is None:
            raise HTTPException(status_code=404, detail="Post not found.")
        inserted = db.execute(
            "INSERT OR IGNORE INTO testimony_post_likes(post_id,user_id) VALUES(?,?)",
            (post_id, user["id"]),
        ).rowcount
        if inserted:
            db.execute(
                "UPDATE posts SET likes=COALESCE(likes,0)+1 WHERE id=?",
                (post_id,),
            )
        row = db.execute("SELECT * FROM posts WHERE id=?", (post_id,)).fetchone()
    return {
        "liked": True,
        "post": serialize_post(dict(row), int(user["id"])),
    }


@app.delete("/api/posts/{post_id}/like")
async def unlike_post(post_id: int, request: Request):
    user = get_current_user(request)
    with db_connection() as db:
        deleted = db.execute(
            "DELETE FROM testimony_post_likes WHERE post_id=? AND user_id=?",
            (post_id, user["id"]),
        ).rowcount
        if deleted:
            db.execute(
                "UPDATE posts SET likes=MAX(0,COALESCE(likes,0)-1) WHERE id=?",
                (post_id,),
            )
        row = db.execute("SELECT * FROM posts WHERE id=?", (post_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Post not found.")
    return {"liked": False, "post": serialize_post(dict(row), int(user["id"]))}


@app.delete("/api/posts/{post_id}")
async def delete_post(post_id: int, request: Request):
    user = get_current_user(request)
    with db_connection() as db:
        row = db.execute(
            "SELECT id FROM posts WHERE id=? AND user_id=?",
            (post_id, user["id"]),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Post not found or you do not own it.")
        db.execute("DELETE FROM posts WHERE id=?", (post_id,))
    return {"message": "Post deleted."}


# ============================================================
# 8. SAVED POSTS AND REELS
# ============================================================

@app.post("/api/posts/{post_id}/save")
async def save_post(post_id: int, request: Request):
    user = get_current_user(request)
    with db_connection() as db:
        exists = db.execute("SELECT id FROM posts WHERE id=?", (post_id,)).fetchone()
        if exists is None:
            raise HTTPException(status_code=404, detail="Post not found.")
        db.execute(
            "INSERT OR IGNORE INTO saved_posts(user_id,post_id) VALUES(?,?)",
            (user["id"], post_id),
        )
    return {"saved": True, "post_id": post_id}


@app.delete("/api/posts/{post_id}/save")
async def unsave_post(post_id: int, request: Request):
    user = get_current_user(request)
    with db_connection() as db:
        db.execute(
            "DELETE FROM saved_posts WHERE user_id=? AND post_id=?",
            (user["id"], post_id),
        )
    return {"saved": False, "post_id": post_id}


@app.get("/api/saved")
async def list_saved(request: Request, kind: str = "all"):
    user = get_current_user(request)
    if kind not in {"all", "post", "reel"}:
        raise HTTPException(status_code=400, detail="kind must be all, post or reel.")

    with db_connection() as db:
        rows = db.execute(
            """
            SELECT p.*, sp.created_at AS saved_at,
                   u.display_name AS user_display_name,
                   u.avatar_url AS user_avatar
            FROM saved_posts sp
            JOIN posts p ON p.id=sp.post_id
            LEFT JOIN users u ON u.id=p.user_id
            WHERE sp.user_id=?
            ORDER BY sp.created_at DESC
            """,
            (user["id"],),
        ).fetchall()

    items = []
    for row in rows:
        item = serialize_post(dict(row), int(user["id"]))
        item["saved_at"] = row["saved_at"]
        media_type = str(item.get("media_type") or "").lower()
        is_reel = media_type.startswith("video/") or bool(item.get("video_url"))
        item["type"] = "reel" if is_reel else "post"
        if kind == "all" or kind == item["type"]:
            items.append(item)

    return {"items": items, "count": len(items)}


# ============================================================
# 9. CONNECT — DIRECT MESSAGES, PRESENCE AND TYPING
# ============================================================

class MessagePayload(BaseModel):
    receiver_id: int
    text: str = Field(min_length=1, max_length=4000)


def get_user_for_websocket(token: str | None) -> dict[str, Any] | None:
    if not token:
        return None
    with db_connection() as db:
        row = db.execute(
            """SELECT u.* FROM testimony_sessions s
               JOIN users u ON u.id=s.user_id
               WHERE s.token_hash=? AND s.expires_at>? LIMIT 1""",
            (token_digest(token), datetime.now(timezone.utc).isoformat()),
        ).fetchone()
    return dict(row) if row else None


class ChatConnectionManager:
    def __init__(self) -> None:
        self.connections: dict[int, set[WebSocket]] = {}

    async def connect(self, user_id: int, websocket: WebSocket) -> None:
        await websocket.accept()
        self.connections.setdefault(user_id, set()).add(websocket)

    def disconnect(self, user_id: int, websocket: WebSocket) -> bool:
        sockets = self.connections.get(user_id)
        if not sockets:
            return True
        sockets.discard(websocket)
        if not sockets:
            self.connections.pop(user_id, None)
            return True
        return False

    def online_ids(self) -> list[int]:
        return list(self.connections.keys())

    async def send_user(self, user_id: int, payload: dict[str, Any]) -> None:
        sockets = list(self.connections.get(user_id, set()))
        for socket in sockets:
            try:
                await socket.send_json(payload)
            except Exception:
                self.disconnect(user_id, socket)

    async def broadcast(self, payload: dict[str, Any], exclude: int | None = None) -> None:
        for user_id in list(self.connections.keys()):
            if user_id != exclude:
                await self.send_user(user_id, payload)


chat_manager = ChatConnectionManager()


def store_direct_message(sender_id: int, receiver_id: int, text: str) -> dict[str, Any]:
    clean = text.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")
    if len(clean) > 4000:
        raise HTTPException(status_code=400, detail="Message is too long.")
    if sender_id == receiver_id:
        raise HTTPException(status_code=400, detail="You cannot message your own account.")
    with db_connection() as db:
        receiver = db.execute(
            "SELECT id FROM users WHERE id=? LIMIT 1", (receiver_id,)
        ).fetchone()
        if receiver is None:
            raise HTTPException(status_code=404, detail="Recipient not found.")
        row = db.execute(
            """INSERT INTO testimony_messages(sender_id,receiver_id,text)
               VALUES(?,?,?) RETURNING id,sender_id,receiver_id,text,created_at,read_at""",
            (sender_id, receiver_id, clean),
        ).fetchone()
    return dict(row)


@app.get("/api/discover/people")
@app.get("/api/users/search")
async def search_users(request: Request, q: str = ""):
    current = get_current_user(request)
    term = q.strip()
    if not term:
        return {"users": []}
    pattern = f"%{term}%"
    with db_connection() as db:
        rows = db.execute(
            """SELECT id,display_name,name,username,bio,avatar_url
               FROM users WHERE id<>? AND
               (display_name LIKE ? OR name LIKE ? OR username LIKE ?)
               ORDER BY display_name LIMIT 30""",
            (current["id"], pattern, pattern, pattern),
        ).fetchall()
    users = []
    online = set(chat_manager.online_ids())
    for row in rows:
        item = dict(row)
        item["display_name"] = item.get("display_name") or item.get("name") or "TESTIMONY Member"
        item["online"] = int(item["id"]) in online
        users.append(item)
    return {"users": users}


@app.get("/api/chats")
async def list_chats(request: Request):
    current = get_current_user(request)
    uid = int(current["id"])
    with db_connection() as db:
        rows = db.execute(
            """WITH peers AS (
                   SELECT CASE WHEN sender_id=? THEN receiver_id ELSE sender_id END AS other_id,
                          MAX(id) AS last_id
                   FROM testimony_messages
                   WHERE sender_id=? OR receiver_id=?
                   GROUP BY CASE WHEN sender_id=? THEN receiver_id ELSE sender_id END
               )
               SELECT u.id,u.display_name,u.name,u.username,u.avatar_url,
                      m.text AS last_message,m.created_at AS last_message_at,
                      (SELECT COUNT(*) FROM testimony_messages unread
                       WHERE unread.sender_id=u.id AND unread.receiver_id=?
                         AND unread.read_at IS NULL) AS unread_count
               FROM peers p JOIN users u ON u.id=p.other_id
               JOIN testimony_messages m ON m.id=p.last_id
               ORDER BY m.id DESC LIMIT 100""",
            (uid, uid, uid, uid, uid),
        ).fetchall()
    online = set(chat_manager.online_ids())
    chats = []
    for row in rows:
        item = dict(row)
        item["display_name"] = item.get("display_name") or item.get("name") or "TESTIMONY Member"
        item["online"] = int(item["id"]) in online
        chats.append(item)
    return {"chats": chats}


@app.get("/api/messages/{other_user_id}")
async def message_history(other_user_id: int, request: Request, limit: int = 100):
    current = get_current_user(request)
    uid = int(current["id"])
    limit = max(1, min(int(limit), 200))
    with db_connection() as db:
        rows = db.execute(
            """SELECT id,sender_id,receiver_id,text,created_at,read_at
               FROM testimony_messages
               WHERE (sender_id=? AND receiver_id=?)
                  OR (sender_id=? AND receiver_id=?)
               ORDER BY id DESC LIMIT ?""",
            (uid, other_user_id, other_user_id, uid, limit),
        ).fetchall()
        db.execute(
            """UPDATE testimony_messages SET read_at=?
               WHERE sender_id=? AND receiver_id=? AND read_at IS NULL""",
            (datetime.now(timezone.utc).isoformat(), other_user_id, uid),
        )
    messages = [dict(row) for row in reversed(rows)]
    await chat_manager.send_user(
        other_user_id,
        {"type": "read_receipt", "reader_id": uid, "other_user_id": uid},
    )
    return {"messages": messages}


@app.post("/api/messages")
async def send_direct_message(payload: MessagePayload, request: Request):
    current = get_current_user(request)
    message = store_direct_message(
        int(current["id"]), payload.receiver_id, payload.text
    )
    name = current.get("display_name") or current.get("name") or "TESTIMONY Member"
    await chat_manager.send_user(
        payload.receiver_id,
        {"type": "message", "message": message, "from_name": name},
    )
    await chat_manager.send_user(
        int(current["id"]), {"type": "message", "message": message, "from_name": name}
    )
    return {"message": message}


@app.websocket("/ws/chat")
async def chat_websocket(websocket: WebSocket):
    token = websocket.cookies.get(COOKIE_NAME)
    user = get_user_for_websocket(token)
    if user is None:
        await websocket.close(code=4401, reason="Authentication required")
        return

    user_id = int(user["id"])
    display_name = user.get("display_name") or user.get("name") or "TESTIMONY Member"
    await chat_manager.connect(user_id, websocket)
    await chat_manager.broadcast(
        {"type": "presence", "user_id": user_id, "online": True},
        exclude=user_id,
    )
    await websocket.send_json(
        {"type": "connected", "user_id": user_id, "online_users": chat_manager.online_ids()}
    )

    try:
        while True:
            event = await websocket.receive_json()
            if not isinstance(event, dict):
                continue
            event_type = str(event.get("type", ""))
            target = event.get("to")
            try:
                target_id = int(target)
            except (TypeError, ValueError):
                target_id = -1

            if event_type == "message":
                message = store_direct_message(user_id, target_id, str(event.get("text", "")))
                payload = {
                    "type": "message",
                    "message": message,
                    "from_name": display_name,
                }
                await chat_manager.send_user(target_id, payload)
                await chat_manager.send_user(user_id, payload)

            elif event_type == "typing" and target_id > 0:
                await chat_manager.send_user(
                    target_id,
                    {"type": "typing", "user_id": user_id, "typing": bool(event.get("typing"))},
                )

            elif event_type in {"call_offer", "call_answer", "ice_candidate", "call_end", "call_decline"} and target_id > 0:
                await chat_manager.send_user(
                    target_id,
                    {
                        "type": event_type,
                        "from": user_id,
                        "from_name": display_name,
                        "mode": event.get("mode"),
                        "description": event.get("description"),
                        "candidate": event.get("candidate"),
                    },
                )

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        print(f"TESTIMONY websocket error for user {user_id}: {type(exc).__name__}: {exc}")
    finally:
        became_offline = chat_manager.disconnect(user_id, websocket)
        if became_offline:
            await chat_manager.broadcast(
                {"type": "presence", "user_id": user_id, "online": False},
                exclude=user_id,
            )


# ============================================================
# 9. REPORTING / BASIC SAFETY
# ============================================================

class ReportPayload(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@app.post("/api/posts/{post_id}/report")
async def report_post(post_id: int, payload: ReportPayload, request: Request):
    user = get_current_user(request)
    with db_connection() as db:
        exists = db.execute("SELECT id FROM posts WHERE id=?", (post_id,)).fetchone()
        if exists is None:
            raise HTTPException(status_code=404, detail="Post not found.")
        db.execute(
            "INSERT INTO testimony_reports(reporter_id,post_id,reason) VALUES(?,?,?)",
            (user["id"], post_id, payload.reason.strip()),
        )
    return {"message": "Report submitted. Thank you."}


# ============================================================
# 10. AI COUNCIL DEMONSTRATION ENDPOINT
# NOTE: This is a rule-based prototype, not a connected LLM.
# ============================================================

class CouncilPayload(BaseModel):
    question: str = Field(min_length=3, max_length=4000)


@app.post("/api/council")
async def ai_council(payload: CouncilPayload):
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Enter a question first.")

    members = [
        {
            "name": "Strategist AI",
            "role": "Planning and direction",
            "analysis": (
                "Clarify the desired outcome, identify the people affected, "
                "and divide the challenge into achievable stages. "
                "Question: " + question
            ),
        },
        {
            "name": "Researcher AI",
            "role": "Evidence and analysis",
            "analysis": (
                "Identify what is known, what still needs evidence, "
                "and which reliable sources or measurements would validate the approach."
            ),
        },
        {
            "name": "Engineer AI",
            "role": "Technical solutions",
            "analysis": (
                "Start with a small working prototype, test each component, "
                "record failures and improve the design using measurable results."
            ),
        },
        {
            "name": "Ethics AI",
            "role": "Safety and responsibility",
            "analysis": (
                "Protect privacy, obtain consent where needed, evaluate risks, "
                "and make the system accessible and accountable."
            ),
        },
    ]

    return {
        "topic": "General Council",
        "question": question,
        "members": members,
        "summary": (
            "Define the goal, gather reliable evidence, build and test a small solution, "
            "then review its risks and impact before expanding. This is a demonstration "
            "response from the TESTIMONY prototype, not a live generative AI service."
        ),
        "mode": "prototype",
    }


# ============================================================
# 11. HEALTH, STATIC FRONTEND AND BACKGROUND AUDIO
# ============================================================

@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "app": APP_NAME,
        "version": APP_VERSION,
        "database": "sqlite",
    }


@app.get("/api/health/db")
async def database_health():
    with db_connection() as db:
        db.execute("SELECT 1").fetchone()
    return {"status": "ok", "database": "sqlite", "path_configured": True}


@app.get("/", include_in_schema=False)
async def home():
    path = BASE_DIR / "index.html"
    if not path.is_file():
        return JSONResponse(
            {"app": APP_NAME, "status": "online", "detail": "index.html is not present beside main.py"},
            status_code=200,
        )
    return FileResponse(path, media_type="text/html", headers={"Cache-Control": "no-cache"})


@app.get("/app.js", include_in_schema=False)
async def javascript_file():
    path = BASE_DIR / "app.js"
    if not path.is_file():
        raise HTTPException(status_code=404, detail="app.js not found")
    return FileResponse(path, media_type="application/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/style.css", include_in_schema=False)
@app.get("/styles.css", include_in_schema=False)
async def stylesheet_file():
    candidates = [BASE_DIR / "style.css", BASE_DIR / "styles.css"]
    path = next((candidate for candidate in candidates if candidate.is_file()), None)
    if path is None:
        raise HTTPException(status_code=404, detail="style.css not found")
    return FileResponse(path, media_type="text/css", headers={"Cache-Control": "no-cache"})


def find_ambient_audio() -> Path | None:
    candidates = [
        BASE_DIR / "testimony_connect_beyond_ambient.mp3",
        BASE_DIR / "testimony_connect_beyond_ambient (7).mp3",
        BASE_DIR / "assets" / "audio" / "testimony_connect_beyond_ambient.mp3",
        BASE_DIR / "assets" / "audio" / "testimony_connect_beyond_ambient (7).mp3",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    matches = sorted(BASE_DIR.glob("testimony_connect_beyond_ambient*.mp3"))
    return matches[0] if matches else None


@app.get("/audio/ambient.mp3", include_in_schema=False)
async def ambient_audio():
    path = find_ambient_audio()
    if path is None:
        raise HTTPException(status_code=404, detail="Background piano music file was not found.")
    return FileResponse(
        path,
        media_type="audio/mpeg",
        headers={"Cache-Control": "public, max-age=3600", "Accept-Ranges": "bytes"},
    )


# ============================================================
# 12. SAFE ERROR RESPONSE
# ============================================================

@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    # Keep implementation details in server logs; do not reveal secrets to clients.
    print(f"TESTIMONY INTERNAL ERROR [{request.method} {request.url.path}]: {type(exc).__name__}: {exc}")
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal TESTIMONY server error occurred. Check the Render logs."},
    )


# ============================================================
# 13. LOCAL DEVELOPMENT ENTRY POINT
# ============================================================

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", "8000")),
        reload=False,
    )

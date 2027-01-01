"""TESTIMONY — CONNECT BEYOND
FastAPI backend for frontend release 0.9.0.

Database: Neon PostgreSQL (psycopg 3)

Required Render environment variable:
    DATABASE_URL

Recommended environment variables:
    TESTIMONY_UPLOAD_DIR=/var/data/testimony_uploads   # use a Render Persistent Disk
    APP_BASE_URL=https://your-testimony-domain.onrender.com
    TESTIMONY_SESSION_DAYS=30
    TESTIMONY_RESET_SECRET=replace-with-a-long-random-secret

Optional email / password recovery:
    SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL

Optional AI Council:
    OPENAI_API_KEY, OPENAI_MODEL (default: gpt-4o-mini)
    OPENAI_BASE_URL (default: https://api.openai.com/v1)

This file uses additive CREATE TABLE / ALTER TABLE statements only. It never
 drops tables or deletes existing application data during startup.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import mimetypes
import os
import re
import secrets
import smtplib
import ssl
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import Any, Iterator
from urllib.error import HTTPError, URLError
from urllib.request import Request as URLRequest, urlopen

import psycopg
from psycopg import errors as pg_errors
from psycopg.rows import dict_row
from fastapi import (
    FastAPI,
    File,
    Form,
    HTTPException,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.encoders import jsonable_encoder
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

try:
    import bcrypt
except Exception:  # bcrypt remains optional for legacy password verification
    bcrypt = None

try:
    from argon2 import PasswordHasher
    from argon2.exceptions import VerificationError, VerifyMismatchError
except Exception:  # argon2 remains optional for legacy password verification
    PasswordHasher = None
    VerificationError = Exception
    VerifyMismatchError = Exception


# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

BASE_DIR = Path(__file__).resolve().parent
DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
APP_BASE_URL = os.getenv("APP_BASE_URL", "https://testimony-u7ss.onrender.com").rstrip("/")
SESSION_COOKIE_NAME = "testimony_session"
SESSION_DAYS = max(1, min(int(os.getenv("TESTIMONY_SESSION_DAYS", "30")), 365))
SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60
RESET_TOKEN_MINUTES = 30
RESET_SECRET = os.getenv("TESTIMONY_RESET_SECRET", "").strip()

UPLOAD_DIR = Path(
    os.getenv("TESTIMONY_UPLOAD_DIR", str(BASE_DIR / "uploads"))
).expanduser().resolve()
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_AVATAR_BYTES = 2 * 1024 * 1024
MAX_POST_MEDIA_BYTES = 50 * 1024 * 1024
MAX_MESSAGE_LENGTH = 5000
MAX_POST_LENGTH = 2000

AVATAR_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
POST_MEDIA_TYPES = {
    **AVATAR_TYPES,
    "image/gif": ".gif",
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/quicktime": ".mov",
}

MUSIC_FILE_ENV = os.getenv("TESTIMONY_MUSIC_FILE", "").strip()
MUSIC_CANDIDATES = [
    Path(MUSIC_FILE_ENV).expanduser() if MUSIC_FILE_ENV else None,
    BASE_DIR / "testimony_connect_beyond_ambient (7).mp3",
    BASE_DIR / "testimony_connect_beyond_ambient.mp3",
    BASE_DIR / "static" / "testimony_connect_beyond_ambient.mp3",
]

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("testimony")


# ---------------------------------------------------------------------------
# FastAPI application
# ---------------------------------------------------------------------------

app = FastAPI(
    title="TESTIMONY — CONNECT BEYOND API",
    version="0.9.0",
    description="Community, profiles, posts, messaging and call signaling API.",
)

allowed_origins = [
    item.strip()
    for item in os.getenv("TESTIMONY_ALLOWED_ORIGINS", "").split(",")
    if item.strip()
]
if allowed_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Accept"],
    )

# Uploads are stored separately from Postgres. On Render, attach a Persistent
# Disk and set TESTIMONY_UPLOAD_DIR to its mount path to keep media after deploys.
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")


# ---------------------------------------------------------------------------
# Database connection and additive schema setup
# ---------------------------------------------------------------------------

@contextmanager
def db_connection() -> Iterator[psycopg.Connection]:
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is missing. Add your Neon connection string in Render Environment.")

    conn = psycopg.connect(
        DATABASE_URL,
        row_factory=dict_row,
        connect_timeout=10,
        # Disable client-side automatic prepared statements for reliable use
        # with Neon pooled connection strings / PgBouncer transaction pooling.
        prepare_threshold=None,
    )
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_database() -> None:
    """Create missing tables/indexes and add missing columns without dropping data."""
    schema_statements = [
        """
        CREATE TABLE IF NOT EXISTS users (
            id BIGSERIAL PRIMARY KEY,
            display_name TEXT NOT NULL,
            email TEXT NOT NULL,
            username TEXT,
            bio TEXT NOT NULL DEFAULT '',
            avatar_url TEXT,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        "CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uq ON users (LOWER(email))",
        "CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_uq ON users (LOWER(username)) WHERE username IS NOT NULL AND username <> ''",
        "CREATE INDEX IF NOT EXISTS users_created_at_idx ON users (created_at DESC)",
        """
        CREATE TABLE IF NOT EXISTS sessions (
            id BIGSERIAL PRIMARY KEY,
            user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            token_hash TEXT NOT NULL UNIQUE,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        "CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id)",
        "CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions (expires_at)",
        """
        CREATE TABLE IF NOT EXISTS password_reset_tokens (
            id BIGSERIAL PRIMARY KEY,
            user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            token_hash TEXT NOT NULL UNIQUE,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS posts (
            id BIGSERIAL PRIMARY KEY,
            user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            content TEXT NOT NULL DEFAULT '',
            media_url TEXT,
            media_type TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        "ALTER TABLE posts ADD COLUMN IF NOT EXISTS content TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE posts ADD COLUMN IF NOT EXISTS media_url TEXT",
        "ALTER TABLE posts ADD COLUMN IF NOT EXISTS media_type TEXT",
        "ALTER TABLE posts ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()",
        "CREATE INDEX IF NOT EXISTS posts_created_at_idx ON posts (created_at DESC)",
        "CREATE INDEX IF NOT EXISTS posts_user_idx ON posts (user_id, created_at DESC)",
        """
        CREATE TABLE IF NOT EXISTS post_likes (
            id BIGSERIAL PRIMARY KEY,
            post_id BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
            user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (post_id, user_id)
        )
        """,
        "CREATE INDEX IF NOT EXISTS post_likes_user_idx ON post_likes (user_id)",
        """
        CREATE TABLE IF NOT EXISTS saved_items (
            id BIGSERIAL PRIMARY KEY,
            post_id BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
            user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (post_id, user_id)
        )
        """,
        "CREATE INDEX IF NOT EXISTS saved_items_user_idx ON saved_items (user_id, created_at DESC)",
        """
        CREATE TABLE IF NOT EXISTS messages (
            id BIGSERIAL PRIMARY KEY,
            sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            receiver_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            text TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            read_at TIMESTAMPTZ
        )
        """,
        "CREATE INDEX IF NOT EXISTS messages_pair_idx ON messages (sender_id, receiver_id, created_at)",
        "CREATE INDEX IF NOT EXISTS messages_receiver_unread_idx ON messages (receiver_id, sender_id) WHERE read_at IS NULL",
        """
        CREATE TABLE IF NOT EXISTS reports (
            id BIGSERIAL PRIMARY KEY,
            reporter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            target_type TEXT NOT NULL,
            target_id BIGINT,
            reason TEXT NOT NULL,
            details TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        "CREATE INDEX IF NOT EXISTS reports_created_at_idx ON reports (created_at DESC)",
    ]

    with db_connection() as conn:
        with conn.cursor() as cur:
            for statement in schema_statements:
                cur.execute(statement)
            # Remove expired session/reset rows only; application content is untouched.
            cur.execute("DELETE FROM sessions WHERE expires_at < NOW()")
            cur.execute("DELETE FROM password_reset_tokens WHERE expires_at < NOW()")

    logger.info("TESTIMONY database schema is ready.")


@app.on_event("startup")
def on_startup() -> None:
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is not configured. Add it to Render Environment before deployment.")
    init_database()


# ---------------------------------------------------------------------------
# General helpers
# ---------------------------------------------------------------------------

def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def normalize_email(value: str) -> str:
    return (value or "").strip().lower()


def validate_email(value: str) -> bool:
    return bool(re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", normalize_email(value)))


def public_user(user: dict[str, Any] | None) -> dict[str, Any] | None:
    if not user:
        return None
    return {
        "id": user.get("id"),
        "display_name": user.get("display_name") or "TESTIMONY Member",
        "name": user.get("display_name") or "TESTIMONY Member",
        "email": user.get("email"),
        "username": user.get("username"),
        "bio": user.get("bio") or "",
        "avatar_url": user.get("avatar_url"),
        "created_at": user.get("created_at"),
    }


def hash_password(password: str) -> str:
    """New passwords use Python's built-in scrypt; no extra package required."""
    if len(password) < 8:
        raise ValueError("Password must contain at least 8 characters.")
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=64,
    )
    return "scrypt${}${}${}${}".format(
        2**14,
        8,
        1,
        salt.hex() + "$" + derived.hex(),
    )


def verify_password(password: str, encoded: str | None) -> tuple[bool, bool]:
    """Return (valid, needs_rehash). Supports scrypt and legacy bcrypt/argon2."""
    if not encoded:
        return False, False

    try:
        if encoded.startswith("scrypt$"):
            parts = encoded.split("$")
            if len(parts) != 6:
                return False, False
            _, n_text, r_text, p_text, salt_hex, hash_hex = parts
            computed = hashlib.scrypt(
                password.encode("utf-8"),
                salt=bytes.fromhex(salt_hex),
                n=int(n_text),
                r=int(r_text),
                p=int(p_text),
                dklen=len(bytes.fromhex(hash_hex)),
            )
            return hmac.compare_digest(computed.hex(), hash_hex), False

        if encoded.startswith(("$2a$", "$2b$", "$2y$")) and bcrypt is not None:
            valid = bcrypt.checkpw(password.encode("utf-8"), encoded.encode("utf-8"))
            return bool(valid), bool(valid)

        if encoded.startswith("$argon2") and PasswordHasher is not None:
            try:
                valid = PasswordHasher().verify(encoded, password)
                return bool(valid), bool(valid)
            except (VerificationError, VerifyMismatchError):
                return False, False

    except Exception as exc:
        logger.warning("Password verification failed safely: %s", type(exc).__name__)
        return False, False

    return False, False


def session_token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def reset_token_hash(token: str) -> str:
    raw = token.encode("utf-8")
    if RESET_SECRET:
        return hmac.new(RESET_SECRET.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    return hashlib.sha256(raw).hexdigest()


def request_is_secure(request: Request) -> bool:
    forwarded = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    return request.url.scheme == "https" or forwarded == "https"


def create_session(user_id: int, request: Request, response: JSONResponse) -> None:
    token = secrets.token_urlsafe(48)
    expiry = utc_now() + timedelta(seconds=SESSION_SECONDS)
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (%s, %s, %s)",
                (user_id, session_token_hash(token), expiry),
            )
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=SESSION_SECONDS,
        expires=SESSION_SECONDS,
        httponly=True,
        secure=request_is_secure(request),
        samesite="lax",
        path="/",
    )


def delete_session(token: str | None) -> None:
    if not token:
        return
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM sessions WHERE token_hash = %s", (session_token_hash(token),))


def get_user_for_token(token: str | None) -> dict[str, Any] | None:
    if not token:
        return None
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT u.*
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = %s AND s.expires_at > NOW()
                LIMIT 1
                """,
                (session_token_hash(token),),
            )
            return cur.fetchone()


def current_user(request: Request) -> dict[str, Any]:
    user = get_user_for_token(request.cookies.get(SESSION_COOKIE_NAME))
    if not user:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    return user


def get_user_by_id(user_id: int) -> dict[str, Any] | None:
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM users WHERE id = %s", (user_id,))
            return cur.fetchone()


def clean_username(value: str | None) -> str | None:
    username = (value or "").strip().lstrip("@").lower()
    if not username:
        return None
    if not re.fullmatch(r"[a-z0-9_.]{3,24}", username):
        raise HTTPException(
            status_code=422,
            detail="Username must be 3–24 characters and use letters, numbers, dots or underscores.",
        )
    return username


def safe_local_upload_url(value: str | None) -> str | None:
    if not value:
        return None
    if value.startswith("/uploads/"):
        return value
    return None


def remove_local_upload(url: str | None) -> None:
    local_url = safe_local_upload_url(url)
    if not local_url:
        return
    filename = Path(local_url).name
    candidate = (UPLOAD_DIR / filename).resolve()
    try:
        candidate.relative_to(UPLOAD_DIR)
    except ValueError:
        return
    try:
        candidate.unlink(missing_ok=True)
    except OSError:
        logger.warning("Could not remove old upload file: %s", filename)


async def save_upload(file: UploadFile, *, avatar: bool = False) -> tuple[str, str]:
    allowed = AVATAR_TYPES if avatar else POST_MEDIA_TYPES
    max_bytes = MAX_AVATAR_BYTES if avatar else MAX_POST_MEDIA_BYTES
    content_type = (file.content_type or "").lower().split(";")[0].strip()
    extension = allowed.get(content_type)
    if not extension:
        label = "JPG, PNG or WebP" if avatar else "JPG, PNG, WebP, GIF, MP4, WebM or MOV"
        raise HTTPException(status_code=415, detail=f"Choose a supported file: {label}.")

    data = await file.read(max_bytes + 1)
    if not data:
        raise HTTPException(status_code=400, detail="The selected file is empty.")
    if len(data) > max_bytes:
        raise HTTPException(status_code=413, detail=f"File is larger than {max_bytes // (1024 * 1024)} MB.")

    filename = f"{uuid.uuid4().hex}{extension}"
    destination = (UPLOAD_DIR / filename).resolve()
    try:
        destination.relative_to(UPLOAD_DIR)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid upload path.")

    destination.write_bytes(data)
    return f"/uploads/{filename}", content_type


def post_is_reel(media_type: str | None, media_url: str | None) -> bool:
    if (media_type or "").lower().startswith("video/"):
        return True
    return bool(media_url and re.search(r"\.(mp4|webm|mov|m4v)(\?|$)", media_url, re.I))


def post_payload(post: dict[str, Any]) -> dict[str, Any]:
    media_url = post.get("media_url")
    media_type = post.get("media_type") or ""
    return {
        "id": post.get("id"),
        "user_id": post.get("user_id"),
        "author": post.get("author") or post.get("display_name") or "Community member",
        "user_name": post.get("author") or post.get("display_name") or "Community member",
        "user_avatar": post.get("user_avatar") or post.get("avatar_url"),
        "content": post.get("content") or "",
        "media_url": media_url,
        "video_url": media_url if post_is_reel(media_type, media_url) else None,
        "media_type": media_type,
        "likes": int(post.get("likes") or 0),
        "liked": bool(post.get("liked")),
        "saved": bool(post.get("saved")),
        "created_at": post.get("created_at"),
    }


def fetch_post(post_id: int, viewer_id: int | None = None) -> dict[str, Any] | None:
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT p.id, p.user_id, p.content, p.media_url, p.media_type, p.created_at,
                       u.display_name AS author, u.avatar_url AS user_avatar,
                       (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes,
                       CASE WHEN %s::bigint IS NULL THEN FALSE ELSE EXISTS (
                           SELECT 1 FROM post_likes mine WHERE mine.post_id = p.id AND mine.user_id = %s
                       ) END AS liked,
                       CASE WHEN %s::bigint IS NULL THEN FALSE ELSE EXISTS (
                           SELECT 1 FROM saved_items si WHERE si.post_id = p.id AND si.user_id = %s
                       ) END AS saved
                FROM posts p JOIN users u ON u.id = p.user_id
                WHERE p.id = %s
                """,
                (viewer_id, viewer_id, viewer_id, viewer_id, post_id),
            )
            return cur.fetchone()


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------

class RegisterBody(BaseModel):
    display_name: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=8, max_length=200)


class LoginBody(BaseModel):
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=1, max_length=200)


class ProfileBody(BaseModel):
    display_name: str = Field(default="", max_length=80)
    username: str | None = Field(default=None, max_length=24)
    bio: str = Field(default="", max_length=300)


class MessageBody(BaseModel):
    receiver_id: int
    text: str = Field(min_length=1, max_length=MAX_MESSAGE_LENGTH)


class ResetRequestBody(BaseModel):
    email: str = Field(min_length=5, max_length=254)


class ResetConfirmBody(BaseModel):
    token: str = Field(min_length=20, max_length=300)
    password: str = Field(min_length=8, max_length=200)


class ReportBody(BaseModel):
    target_type: str = Field(min_length=1, max_length=40)
    target_id: int | None = None
    reason: str = Field(min_length=2, max_length=120)
    details: str = Field(default="", max_length=2000)


class CouncilBody(BaseModel):
    question: str = Field(min_length=3, max_length=3000)


# ---------------------------------------------------------------------------
# Health and frontend delivery
# ---------------------------------------------------------------------------

@app.get("/health")
def health() -> dict[str, Any]:
    try:
        with db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 AS ok")
                cur.fetchone()
        return {"status": "ok", "service": "TESTIMONY", "version": "0.9.0", "database": "connected"}
    except Exception as exc:
        logger.exception("Health check database failure")
        raise HTTPException(status_code=503, detail=f"Database unavailable: {type(exc).__name__}")


@app.get("/", response_model=None)
def home() -> FileResponse | dict[str, str]:
    index_file = BASE_DIR / "index.html"
    if index_file.is_file():
        return FileResponse(index_file, media_type="text/html")
    return {"service": "TESTIMONY — CONNECT BEYOND", "version": "0.9.0", "status": "running"}


@app.get("/app.js")
def frontend_javascript() -> FileResponse:
    file_path = BASE_DIR / "app.js"
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="app.js was not found in the application directory.")
    return FileResponse(file_path, media_type="application/javascript")


@app.get("/style.css")
def frontend_stylesheet() -> FileResponse:
    file_path = BASE_DIR / "style.css"
    if not file_path.is_file():
        raise HTTPException(status_code=404, detail="style.css was not found in the application directory.")
    return FileResponse(file_path, media_type="text/css")


# ---------------------------------------------------------------------------
# Authentication
# ---------------------------------------------------------------------------

@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register_user(payload: RegisterBody) -> dict[str, Any]:
    display_name = payload.display_name.strip()
    email = normalize_email(payload.email)
    if len(display_name) < 2:
        raise HTTPException(status_code=422, detail="Display name must contain at least 2 characters.")
    if not validate_email(email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")

    password_hash = hash_password(payload.password)
    try:
        with db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users (display_name, email, password_hash)
                    VALUES (%s, %s, %s)
                    RETURNING id, display_name, email, username, bio, avatar_url, created_at
                    """,
                    (display_name, email, password_hash),
                )
                user = cur.fetchone()
    except pg_errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="An account with this email or username already exists.")
    return {"ok": True, "user": public_user(user), "message": "Account created successfully."}


@app.post("/api/auth/login")
def login_user(payload: LoginBody, request: Request) -> JSONResponse:
    email = normalize_email(payload.email)
    if not validate_email(email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")

    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM users WHERE LOWER(email) = %s LIMIT 1", (email,))
            user = cur.fetchone()

    if not user:
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")

    valid, needs_rehash = verify_password(payload.password, user.get("password_hash"))
    if not valid:
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")

    if needs_rehash:
        with db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE users SET password_hash = %s, updated_at = NOW() WHERE id = %s",
                    (hash_password(payload.password), user["id"]),
                )

    response = JSONResponse(jsonable_encoder({"ok": True, "user": public_user(user)}))
    create_session(int(user["id"]), request, response)
    return response


@app.get("/api/auth/me")
def auth_me(request: Request) -> dict[str, Any]:
    user = get_user_for_token(request.cookies.get(SESSION_COOKIE_NAME))
    if not user:
        raise HTTPException(status_code=401, detail="No active login session.")
    return {"user": public_user(user)}


@app.post("/api/auth/logout")
def logout_user(request: Request) -> JSONResponse:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    delete_session(token)
    response = JSONResponse({"ok": True, "message": "Signed out successfully."})
    response.delete_cookie(
        SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=request_is_secure(request),
        samesite="lax",
    )
    return response


# ---------------------------------------------------------------------------
# Password recovery by email
# ---------------------------------------------------------------------------

def send_password_reset_email(email: str, token: str) -> bool:
    host = os.getenv("SMTP_HOST", "").strip()
    username = os.getenv("SMTP_USERNAME", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    sender = os.getenv("SMTP_FROM_EMAIL", username).strip()
    port = int(os.getenv("SMTP_PORT", "587"))

    if not host or not sender:
        logger.warning("Password reset email not sent: SMTP_HOST / SMTP_FROM_EMAIL is not configured.")
        return False

    reset_url = f"{APP_BASE_URL}/reset-password?token={token}"
    message = EmailMessage()
    message["Subject"] = "Reset your TESTIMONY password"
    message["From"] = sender
    message["To"] = email
    message.set_content(
        "A password reset was requested for your TESTIMONY account.\n\n"
        f"Open this link within {RESET_TOKEN_MINUTES} minutes:\n{reset_url}\n\n"
        "If you did not request this, you can ignore this email."
    )

    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=20, context=ssl.create_default_context()) as server:
                if username:
                    server.login(username, password)
                server.send_message(message)
        else:
            with smtplib.SMTP(host, port, timeout=20) as server:
                server.ehlo()
                server.starttls(context=ssl.create_default_context())
                server.ehlo()
                if username:
                    server.login(username, password)
                server.send_message(message)
        return True
    except Exception:
        logger.exception("Could not send password reset email.")
        return False


@app.post("/api/auth/password-reset/request")
def request_password_reset(payload: ResetRequestBody) -> dict[str, Any]:
    email = normalize_email(payload.email)
    # Always return the same response so the endpoint does not reveal whether
    # an email address has a TESTIMONY account.
    if not validate_email(email):
        return {"ok": True, "message": "If the account exists, reset instructions will be sent."}

    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM users WHERE LOWER(email) = %s LIMIT 1", (email,))
            user = cur.fetchone()
            if user:
                token = secrets.token_urlsafe(40)
                expires = utc_now() + timedelta(minutes=RESET_TOKEN_MINUTES)
                cur.execute("DELETE FROM password_reset_tokens WHERE user_id = %s", (user["id"],))
                cur.execute(
                    "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (%s, %s, %s)",
                    (user["id"], reset_token_hash(token), expires),
                )
            else:
                token = None

    if user and token:
        send_password_reset_email(email, token)
    return {"ok": True, "message": "If the account exists, reset instructions will be sent."}


@app.post("/api/auth/password-reset/confirm")
def confirm_password_reset(payload: ResetConfirmBody) -> dict[str, Any]:
    token_hash = reset_token_hash(payload.token)
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT user_id FROM password_reset_tokens WHERE token_hash = %s AND expires_at > NOW() LIMIT 1",
                (token_hash,),
            )
            reset = cur.fetchone()
            if not reset:
                raise HTTPException(status_code=400, detail="This password reset link is invalid or has expired.")
            cur.execute(
                "UPDATE users SET password_hash = %s, updated_at = NOW() WHERE id = %s",
                (hash_password(payload.password), reset["user_id"]),
            )
            cur.execute("DELETE FROM password_reset_tokens WHERE user_id = %s", (reset["user_id"],))
            cur.execute("DELETE FROM sessions WHERE user_id = %s", (reset["user_id"],))
    return {"ok": True, "message": "Password updated. Please sign in again."}


# ---------------------------------------------------------------------------
# Profile
# ---------------------------------------------------------------------------

@app.get("/api/profile/me")
def profile_me(request: Request) -> dict[str, Any]:
    user = current_user(request)
    return {"user": public_user(user)}


@app.patch("/api/profile")
def update_profile(payload: ProfileBody, request: Request) -> dict[str, Any]:
    user = current_user(request)
    display_name = payload.display_name.strip()
    bio = payload.bio.strip()
    username = clean_username(payload.username)

    if len(display_name) < 2:
        raise HTTPException(status_code=422, detail="Display name must contain at least 2 characters.")

    try:
        with db_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE users
                    SET display_name = %s, username = %s, bio = %s, updated_at = NOW()
                    WHERE id = %s
                    RETURNING id, display_name, email, username, bio, avatar_url, created_at
                    """,
                    (display_name, username, bio, user["id"]),
                )
                updated = cur.fetchone()
    except pg_errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="That username is already in use.")

    return {"ok": True, "user": public_user(updated)}


@app.post("/api/profile/avatar")
async def upload_avatar(request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    user = current_user(request)
    avatar_url, _content_type = await save_upload(file, avatar=True)

    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT avatar_url FROM users WHERE id = %s", (user["id"],))
            old = cur.fetchone()
            cur.execute(
                "UPDATE users SET avatar_url = %s, updated_at = NOW() WHERE id = %s "
                "RETURNING id, display_name, email, username, bio, avatar_url, created_at",
                (avatar_url, user["id"]),
            )
            updated = cur.fetchone()

    if old:
        remove_local_upload(old.get("avatar_url"))
    return {"ok": True, "avatar_url": avatar_url, "user": public_user(updated)}


# ---------------------------------------------------------------------------
# Posts and community feed
# ---------------------------------------------------------------------------

@app.get("/api/posts")
def list_posts(request: Request, limit: int = 60) -> dict[str, Any]:
    viewer = get_user_for_token(request.cookies.get(SESSION_COOKIE_NAME))
    viewer_id = int(viewer["id"]) if viewer else None
    limit = max(1, min(int(limit), 100))

    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT p.id, p.user_id, p.content, p.media_url, p.media_type, p.created_at,
                       u.display_name AS author, u.avatar_url AS user_avatar,
                       (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes,
                       CASE WHEN %s::bigint IS NULL THEN FALSE ELSE EXISTS (
                           SELECT 1 FROM post_likes mine WHERE mine.post_id = p.id AND mine.user_id = %s
                       ) END AS liked,
                       CASE WHEN %s::bigint IS NULL THEN FALSE ELSE EXISTS (
                           SELECT 1 FROM saved_items si WHERE si.post_id = p.id AND si.user_id = %s
                       ) END AS saved
                FROM posts p
                JOIN users u ON u.id = p.user_id
                ORDER BY p.created_at DESC, p.id DESC
                LIMIT %s
                """,
                (viewer_id, viewer_id, viewer_id, viewer_id, limit),
            )
            rows = cur.fetchall()
    return {"posts": [post_payload(row) for row in rows]}


@app.post("/api/posts", status_code=status.HTTP_201_CREATED)
async def create_post(
    request: Request,
    content: str = Form(default=""),
    file: UploadFile | None = File(default=None),
) -> dict[str, Any]:
    user = current_user(request)
    content = (content or "").strip()
    if len(content) > MAX_POST_LENGTH:
        raise HTTPException(status_code=413, detail=f"Post text must be {MAX_POST_LENGTH} characters or fewer.")
    if not content and file is None:
        raise HTTPException(status_code=400, detail="Write something or attach an image/video.")

    media_url = None
    media_type = None
    if file is not None and file.filename:
        media_url, media_type = await save_upload(file, avatar=False)

    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO posts (user_id, content, media_url, media_type)
                VALUES (%s, %s, %s, %s)
                RETURNING id
                """,
                (user["id"], content, media_url, media_type),
            )
            post_id = int(cur.fetchone()["id"])

    post = fetch_post(post_id, int(user["id"]))
    return {"ok": True, "post": post_payload(post) if post else None}


@app.delete("/api/posts/{post_id}")
def delete_post(post_id: int, request: Request) -> dict[str, Any]:
    user = current_user(request)
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT user_id, media_url FROM posts WHERE id = %s", (post_id,))
            post = cur.fetchone()
            if not post:
                raise HTTPException(status_code=404, detail="Post not found.")
            if int(post["user_id"]) != int(user["id"]):
                raise HTTPException(status_code=403, detail="You can only delete your own posts.")
            cur.execute("DELETE FROM posts WHERE id = %s", (post_id,))
    remove_local_upload(post.get("media_url"))
    return {"ok": True}


@app.post("/api/posts/{post_id}/like")
def like_post(post_id: int, request: Request) -> dict[str, Any]:
    user = current_user(request)
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM posts WHERE id = %s", (post_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Post not found.")
            cur.execute(
                "INSERT INTO post_likes (post_id, user_id) VALUES (%s, %s) ON CONFLICT (post_id, user_id) DO NOTHING",
                (post_id, user["id"]),
            )
            cur.execute("SELECT COUNT(*) AS likes FROM post_likes WHERE post_id = %s", (post_id,))
            likes = int(cur.fetchone()["likes"])
    return {"ok": True, "likes": likes, "post": {"id": post_id, "likes": likes, "liked": True}}


# ---------------------------------------------------------------------------
# Saved posts and reels
# ---------------------------------------------------------------------------

@app.post("/api/posts/{post_id}/save")
def save_post(post_id: int, request: Request) -> dict[str, Any]:
    user = current_user(request)
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM posts WHERE id = %s", (post_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Post not found.")
            cur.execute(
                "INSERT INTO saved_items (post_id, user_id) VALUES (%s, %s) ON CONFLICT (post_id, user_id) DO NOTHING",
                (post_id, user["id"]),
            )
    return {"ok": True, "saved": True}


@app.delete("/api/posts/{post_id}/save")
def unsave_post(post_id: int, request: Request) -> dict[str, Any]:
    user = current_user(request)
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM saved_items WHERE post_id = %s AND user_id = %s", (post_id, user["id"]))
    return {"ok": True, "saved": False}


@app.get("/api/saved")
def list_saved(request: Request, kind: str = "all") -> dict[str, Any]:
    user = current_user(request)
    kind = (kind or "all").lower()
    if kind not in {"all", "post", "reel"}:
        kind = "all"

    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT p.id, p.user_id, p.content, p.media_url, p.media_type, p.created_at,
                       si.created_at AS saved_at,
                       u.display_name AS author, u.avatar_url AS user_avatar
                FROM saved_items si
                JOIN posts p ON p.id = si.post_id
                JOIN users u ON u.id = p.user_id
                WHERE si.user_id = %s
                  AND (
                    %s = 'all'
                    OR (%s = 'reel' AND (LOWER(COALESCE(p.media_type, '')) LIKE 'video/%%'))
                    OR (%s = 'post' AND LOWER(COALESCE(p.media_type, '')) NOT LIKE 'video/%%')
                  )
                ORDER BY si.created_at DESC
                LIMIT 200
                """,
                (user["id"], kind, kind, kind),
            )
            rows = cur.fetchall()

    items = []
    for row in rows:
        payload = post_payload(row)
        payload["type"] = "reel" if post_is_reel(row.get("media_type"), row.get("media_url")) else "post"
        payload["saved_at"] = row.get("saved_at")
        items.append(payload)
    return {"items": items, "count": len(items)}


# ---------------------------------------------------------------------------
# People discovery
# ---------------------------------------------------------------------------

@app.get("/api/discover/people")
def discover_people(request: Request, q: str = "") -> dict[str, Any]:
    viewer = current_user(request)
    term = (q or "").strip()
    if len(term) < 1:
        return {"users": []}
    pattern = f"%{term}%"
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, display_name, username, bio, avatar_url
                FROM users
                WHERE id <> %s
                  AND (display_name ILIKE %s OR username ILIKE %s OR email ILIKE %s)
                ORDER BY display_name ASC
                LIMIT 30
                """,
                (viewer["id"], pattern, pattern, pattern),
            )
            users = cur.fetchall()
    return {
        "users": [
            {
                "id": row["id"],
                "display_name": row["display_name"],
                "name": row["display_name"],
                "username": row["username"],
                "bio": row["bio"],
                "avatar_url": row["avatar_url"],
                "online": manager.is_online(int(row["id"])),
            }
            for row in users
        ]
    }


# ---------------------------------------------------------------------------
# Messaging and chat list
# ---------------------------------------------------------------------------

@app.get("/api/chats")
def list_chats(request: Request) -> dict[str, Any]:
    user = current_user(request)
    user_id = int(user["id"])

    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                WITH conversation_people AS (
                    SELECT receiver_id AS other_id, MAX(created_at) AS last_at
                    FROM messages WHERE sender_id = %s GROUP BY receiver_id
                    UNION ALL
                    SELECT sender_id AS other_id, MAX(created_at) AS last_at
                    FROM messages WHERE receiver_id = %s GROUP BY sender_id
                ), latest AS (
                    SELECT other_id, MAX(last_at) AS last_at
                    FROM conversation_people GROUP BY other_id
                )
                SELECT u.id, u.display_name, u.avatar_url,
                       last_message.text AS last_message,
                       last_message.created_at AS last_message_at,
                       (SELECT COUNT(*) FROM messages unread
                        WHERE unread.sender_id = u.id AND unread.receiver_id = %s AND unread.read_at IS NULL
                       ) AS unread_count
                FROM latest l
                JOIN users u ON u.id = l.other_id
                LEFT JOIN LATERAL (
                    SELECT m.text, m.created_at
                    FROM messages m
                    WHERE (m.sender_id = %s AND m.receiver_id = u.id)
                       OR (m.sender_id = u.id AND m.receiver_id = %s)
                    ORDER BY m.created_at DESC, m.id DESC
                    LIMIT 1
                ) last_message ON TRUE
                ORDER BY l.last_at DESC
                LIMIT 100
                """,
                (user_id, user_id, user_id, user_id, user_id),
            )
            rows = cur.fetchall()

    chats = []
    for row in rows:
        peer_id = int(row["id"])
        chats.append({
            "id": peer_id,
            "display_name": row["display_name"],
            "name": row["display_name"],
            "avatar_url": row["avatar_url"],
            "last_message": row["last_message"] or "Start a conversation",
            "last_message_at": row["last_message_at"],
            "unread_count": int(row["unread_count"] or 0),
            "online": manager.is_online(peer_id),
        })
    return {"chats": chats}


@app.get("/api/messages/{user_id}")
def get_messages(user_id: int, request: Request, limit: int = 100) -> dict[str, Any]:
    viewer = current_user(request)
    viewer_id = int(viewer["id"])
    if user_id == viewer_id:
        raise HTTPException(status_code=400, detail="You cannot open a conversation with yourself.")
    limit = max(1, min(int(limit), 200))

    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM users WHERE id = %s", (user_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Member not found.")
            cur.execute(
                """
                SELECT id, sender_id, receiver_id, text, created_at, read_at
                FROM messages
                WHERE (sender_id = %s AND receiver_id = %s)
                   OR (sender_id = %s AND receiver_id = %s)
                ORDER BY created_at ASC, id ASC
                LIMIT %s
                """,
                (viewer_id, user_id, user_id, viewer_id, limit),
            )
            rows = cur.fetchall()
            cur.execute(
                "UPDATE messages SET read_at = NOW() WHERE sender_id = %s AND receiver_id = %s AND read_at IS NULL",
                (user_id, viewer_id),
            )

    # Notify the sender that their messages have been read.
    import asyncio
    try:
        asyncio.get_running_loop().create_task(
            manager.send_to(user_id, {"type": "read_receipt", "reader_id": viewer_id})
        )
    except RuntimeError:
        pass

    return {
        "messages": [
            {
                "id": row["id"],
                "sender_id": row["sender_id"],
                "receiver_id": row["receiver_id"],
                "text": row["text"],
                "created_at": row["created_at"],
                "read_at": row["read_at"],
            }
            for row in rows
        ]
    }


@app.post("/api/messages", status_code=status.HTTP_201_CREATED)
async def create_message(payload: MessageBody, request: Request) -> dict[str, Any]:
    user = current_user(request)
    sender_id = int(user["id"])
    receiver_id = int(payload.receiver_id)
    text = payload.text.strip()
    if receiver_id == sender_id:
        raise HTTPException(status_code=400, detail="You cannot send a message to yourself.")
    if not text:
        raise HTTPException(status_code=422, detail="Message cannot be empty.")

    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM users WHERE id = %s", (receiver_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Recipient not found.")
            cur.execute(
                """
                INSERT INTO messages (sender_id, receiver_id, text)
                VALUES (%s, %s, %s)
                RETURNING id, sender_id, receiver_id, text, created_at, read_at
                """,
                (sender_id, receiver_id, text),
            )
            message = cur.fetchone()

    payload_message = dict(message)
    await manager.send_to(receiver_id, {"type": "message", "message": payload_message})
    await manager.send_to(sender_id, {"type": "message", "message": payload_message})
    return {"ok": True, "message": payload_message}


# ---------------------------------------------------------------------------
# WebSocket connection manager
# ---------------------------------------------------------------------------

class ConnectionManager:
    def __init__(self) -> None:
        self.connections: dict[int, set[WebSocket]] = {}

    def is_online(self, user_id: int) -> bool:
        return bool(self.connections.get(int(user_id)))

    async def connect(self, websocket: WebSocket, user_id: int) -> bool:
        await websocket.accept()
        user_id = int(user_id)
        first_connection = not self.connections.get(user_id)
        self.connections.setdefault(user_id, set()).add(websocket)
        if first_connection:
            await self.broadcast({"type": "presence", "user_id": user_id, "online": True}, exclude_user=user_id)
        return first_connection

    async def disconnect(self, websocket: WebSocket, user_id: int) -> None:
        user_id = int(user_id)
        sockets = self.connections.get(user_id)
        if sockets:
            sockets.discard(websocket)
            if not sockets:
                self.connections.pop(user_id, None)
                await self.broadcast({"type": "presence", "user_id": user_id, "online": False}, exclude_user=user_id)

    async def send_to(self, user_id: int, data: dict[str, Any]) -> None:
        sockets = list(self.connections.get(int(user_id), set()))
        for websocket in sockets:
            try:
                await websocket.send_json(jsonable_encoder(data))
            except Exception:
                # A failing socket will be removed by its disconnect handler.
                logger.debug("WebSocket send failed for user %s", user_id)

    async def broadcast(self, data: dict[str, Any], exclude_user: int | None = None) -> None:
        for user_id, sockets in list(self.connections.items()):
            if exclude_user is not None and int(user_id) == int(exclude_user):
                continue
            for websocket in list(sockets):
                try:
                    await websocket.send_json(jsonable_encoder(data))
                except Exception:
                    logger.debug("Presence broadcast failed for user %s", user_id)


manager = ConnectionManager()


async def websocket_user(websocket: WebSocket) -> dict[str, Any] | None:
    token = websocket.cookies.get(SESSION_COOKIE_NAME)
    try:
        return get_user_for_token(token)
    except Exception:
        logger.exception("Could not authenticate WebSocket session")
        return None


@app.websocket("/ws/chat")
async def chat_websocket(websocket: WebSocket) -> None:
    user = await websocket_user(websocket)
    if not user:
        await websocket.close(code=4401, reason="Authentication required")
        return

    user_id = int(user["id"])
    await manager.connect(websocket, user_id)

    try:
        while True:
            data = await websocket.receive_json()
            if not isinstance(data, dict):
                continue
            event_type = str(data.get("type") or "").strip()
            try:
                recipient_id = int(data.get("to", 0))
            except (TypeError, ValueError):
                continue
            if recipient_id <= 0 or recipient_id == user_id:
                continue

            if event_type == "message":
                message_text = str(data.get("text") or "").strip()
                if not message_text:
                    continue
                if len(message_text) > MAX_MESSAGE_LENGTH:
                    await websocket.send_json({"type": "error", "message": "Message is too long."})
                    continue
                with db_connection() as conn:
                    with conn.cursor() as cur:
                        cur.execute("SELECT id FROM users WHERE id = %s", (recipient_id,))
                        if not cur.fetchone():
                            await websocket.send_json({"type": "error", "message": "Recipient not found."})
                            continue
                        cur.execute(
                            """
                            INSERT INTO messages (sender_id, receiver_id, text)
                            VALUES (%s, %s, %s)
                            RETURNING id, sender_id, receiver_id, text, created_at, read_at
                            """,
                            (user_id, recipient_id, message_text),
                        )
                        message = cur.fetchone()
                outgoing = {"type": "message", "message": dict(message)}
                # Echo to sender as well; the 0.9.0 frontend uses this event to
                # place a sent WebSocket message in the active conversation.
                await manager.send_to(recipient_id, outgoing)
                await manager.send_to(user_id, outgoing)
                continue

            if event_type == "typing":
                await manager.send_to(
                    recipient_id,
                    {"type": "typing", "user_id": user_id, "typing": bool(data.get("typing"))},
                )
                continue

            if event_type in {"call_offer", "call_answer", "ice_candidate", "call_end", "call_decline"}:
                allowed_call_fields = {"description", "candidate", "mode"}
                relay = {
                    key: data[key]
                    for key in allowed_call_fields
                    if key in data
                }
                relay.update({
                    "type": event_type,
                    "from": user_id,
                    "from_name": user.get("display_name") or "TESTIMONY member",
                })
                await manager.send_to(recipient_id, relay)
                continue

            # Unknown event types are ignored rather than broadcast.

    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("WebSocket loop ended unexpectedly for user %s", user_id)
    finally:
        await manager.disconnect(websocket, user_id)


# ---------------------------------------------------------------------------
# AI Council — real provider only when configured
# ---------------------------------------------------------------------------

COUNCIL_SYSTEM_PROMPT = """
You are the TESTIMONY AI Council. Consider the user's question from several
helpful, clearly distinguished perspectives. Be accurate, practical, respectful,
and do not claim certainty when information is missing. Do not invent sources.
Return valid JSON only, with this exact shape:
{
  "topic": "short topic title",
  "members": [
    {"name": "Analyst", "role": "Practical analysis", "analysis": "..."},
    {"name": "Researcher", "role": "Evidence and context", "analysis": "..."},
    {"name": "Strategist", "role": "Options and next steps", "analysis": "..."}
  ],
  "summary": "A concise integrated conclusion."
}
""".strip()


def call_ai_council(question: str) -> dict[str, Any]:
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="AI Council is not configured yet. Add OPENAI_API_KEY in Render Environment to enable real AI responses.",
        )

    base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip()
    body = {
        "model": model,
        "temperature": 0.4,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": COUNCIL_SYSTEM_PROMPT},
            {"role": "user", "content": question},
        ],
    }
    request_obj = URLRequest(
        f"{base_url}/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urlopen(request_obj, timeout=60) as response:
            response_data = json.loads(response.read().decode("utf-8"))
        content = response_data["choices"][0]["message"]["content"]
        result = json.loads(content)
        members = result.get("members") if isinstance(result, dict) else None
        if not isinstance(members, list):
            raise ValueError("AI provider returned an unexpected response format.")
        return {
            "topic": str(result.get("topic") or "AI Council session"),
            "question": question,
            "members": [
                {
                    "name": str(item.get("name") or "Council member"),
                    "role": str(item.get("role") or "Perspective"),
                    "analysis": str(item.get("analysis") or "No response."),
                }
                for item in members[:6]
                if isinstance(item, dict)
            ],
            "summary": str(result.get("summary") or "No summary returned."),
        }
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:500]
        logger.error("AI provider returned HTTP %s: %s", exc.code, detail)
        raise HTTPException(status_code=502, detail=f"AI provider request failed (HTTP {exc.code}).")
    except (URLError, TimeoutError) as exc:
        logger.warning("AI provider connection failed: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Could not connect to the AI provider. Try again later.")
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        logger.error("AI provider response could not be parsed: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="The AI provider returned an invalid response.")


@app.post("/api/council")
def council(payload: CouncilBody, request: Request) -> dict[str, Any]:
    # The Council is available only to signed-in members.
    current_user(request)
    return call_ai_council(payload.question.strip())


# ---------------------------------------------------------------------------
# Reporting
# ---------------------------------------------------------------------------

@app.post("/api/reports", status_code=status.HTTP_201_CREATED)
def create_report(payload: ReportBody, request: Request) -> dict[str, Any]:
    user = current_user(request)
    target_type = payload.target_type.strip().lower()
    if target_type not in {"post", "user", "message", "other"}:
        raise HTTPException(status_code=422, detail="Unsupported report target type.")
    with db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO reports (reporter_id, target_type, target_id, reason, details)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING id, created_at
                """,
                (user["id"], target_type, payload.target_id, payload.reason.strip(), payload.details.strip()),
            )
            result = cur.fetchone()
    return {"ok": True, "report_id": result["id"], "created_at": result["created_at"]}


# ---------------------------------------------------------------------------
# Background music
# ---------------------------------------------------------------------------

def find_music_file() -> Path | None:
    for candidate in MUSIC_CANDIDATES:
        if candidate is not None and candidate.is_file():
            return candidate.resolve()
    return None


@app.get("/api/music")
@app.get("/music")
def background_music() -> FileResponse:
    music_file = find_music_file()
    if not music_file:
        raise HTTPException(status_code=404, detail="Background music file was not found. Set TESTIMONY_MUSIC_FILE or add the MP3 to the app directory.")
    return FileResponse(
        music_file,
        media_type="audio/mpeg",
        headers={"Cache-Control": "public, max-age=3600"},
    )


# ---------------------------------------------------------------------------
# Safe error handling
# ---------------------------------------------------------------------------

@app.exception_handler(pg_errors.ForeignKeyViolation)
async def foreign_key_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.warning("Foreign key constraint rejected request: %s", request.url.path)
    return JSONResponse(status_code=400, content={"detail": "The requested account or post no longer exists."})


@app.exception_handler(pg_errors.UniqueViolation)
async def unique_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.warning("Unique constraint rejected request: %s", request.url.path)
    return JSONResponse(status_code=409, content={"detail": "That email address or username is already in use."})


@app.exception_handler(Exception)
async def general_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled TESTIMONY API error at %s", request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "An unexpected server error occurred. Check the Render logs for details."},
    )


# ---------------------------------------------------------------------------
# End of TESTIMONY backend
# ---------------------------------------------------------------------------

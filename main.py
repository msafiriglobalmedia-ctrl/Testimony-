"""TESTIMONY — CONNECT BEYOND
FastAPI backend. SQLite data is preserved across additive schema migrations.

Required environment variables for password-reset email on Render:
  SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL
  TESTIMONY_RESET_SECRET

Optional persistent storage:
  TESTIMONY_DATA_DIR=/opt/render/project/src/database
  TESTIMONY_DB_PATH=/opt/render/project/src/database/testimony.db

New passwords use Python's built-in scrypt. Legacy bcrypt/Argon2 hashes are
verified when their optional packages are installed; successful legacy logins
are upgraded to scrypt automatically.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import smtplib
import sqlite3
import ssl

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from fastapi.responses import FileResponse

from fastapi import (
    FastAPI,
    File,
    HTTPException,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Optional password compatibility modules
# ---------------------------------------------------------------------------

try:
    import bcrypt as _bcrypt
except Exception:
    _bcrypt = None

try:
    from argon2 import PasswordHasher as _Argon2PasswordHasher
    _argon2_hasher = _Argon2PasswordHasher()
except Exception:
    _argon2_hasher = None


# ---------------------------------------------------------------------------
# Application configuration
# ---------------------------------------------------------------------------

APP_NAME = "TESTIMONY — CONNECT BEYOND"
APP_VERSION = "1.2.1"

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

for folder in (DATA_DIR, UPLOAD_DIR, AVATAR_DIR, POST_MEDIA_DIR):
    folder.mkdir(parents=True, exist_ok=True)


COOKIE_NAME = "testimony_session"
COOKIE_SECURE_ENV = os.getenv("TESTIMONY_COOKIE_SECURE", "auto").lower()

SESSION_DAYS = 7

MAX_AVATAR_BYTES = 2 * 1024 * 1024
MAX_POST_MEDIA_BYTES = 100 * 1024 * 1024
MAX_POST_LENGTH = 2000
MAX_MESSAGE_LENGTH = 4000


# ---------------------------------------------------------------------------
# Email configuration
# ---------------------------------------------------------------------------

SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USERNAME = os.getenv("SMTP_USERNAME", "").strip()
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM_EMAIL = os.getenv(
    "SMTP_FROM_EMAIL", SMTP_USERNAME
).strip()

SMTP_FROM_NAME = (
    os.getenv("SMTP_FROM_NAME", "TESTIMONY").strip()
    or "TESTIMONY"
)

RESET_SECRET = os.getenv("TESTIMONY_RESET_SECRET", "")

RESET_CODE_MINUTES = 10
RESET_CODE_COOLDOWN_SECONDS = 60
RESET_CODE_MAX_ATTEMPTS = 5


# ---------------------------------------------------------------------------
# Allowed upload types
# ---------------------------------------------------------------------------

ALLOWED_AVATAR_TYPES = {
    "image/jpeg": (
        ".jpg",
        lambda b: b.startswith(b"\xff\xd8\xff"),
    ),
    "image/png": (
        ".png",
        lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
    ),
    "image/webp": (
        ".webp",
        lambda b: (
            len(b) >= 12
            and b[:4] == b"RIFF"
            and b[8:12] == b"WEBP"
        ),
    ),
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


# ---------------------------------------------------------------------------
# FastAPI application
# ---------------------------------------------------------------------------

app = FastAPI(
    title=APP_NAME,
    version=APP_VERSION,
    description="TESTIMONY social platform backend.",
)

@app.get("/style.css", include_in_schema=False)
@app.get("/styles.css", include_in_schema=False)
async def serve_stylesheet():
    css_files = [
        BASE_DIR / "style.css",
        BASE_DIR / "styles.css",
        BASE_DIR / "static" / "style.css",
        BASE_DIR / "static" / "styles.css",
    ]

    for css_file in css_files:
        if css_file.is_file():
            return FileResponse(
                css_file,
                media_type="text/css"
            )

    raise HTTPException(
        status_code=404,
        detail="CSS file not found. Check that style.css exists."
    )


@app.get("/api/health")
async def health_check():
    return {
        "status": "ok",
        "service": "TESTIMONY",
        "version": APP_VERSION
    }

@app.get("/", include_in_schema=False)
async def homepage():
    index_file = BASE_DIR / "index.html"

    if not index_file.is_file():
        raise HTTPException(
            status_code=404,
            detail="Homepage file index.html was not found."
        )

    return FileResponse(index_file)

@app.get("/app.js", include_in_schema=False)
async def serve_app_js():
    js_file = BASE_DIR / "app.js"

    if not js_file.is_file():
        raise HTTPException(
            status_code=404,
            detail="app.js file not found."
        )

    return FileResponse(
        js_file,
        media_type="application/javascript"
    )
# ===========================================================================
# DATABASE HELPERS AND ADDITIVE MIGRATIONS
# ===========================================================================

@contextmanager
def db_connection():
    conn = sqlite3.connect(
        str(DB_PATH),
        timeout=30,
        check_same_thread=False,
    )

    conn.row_factory = sqlite3.Row

    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")

    try:
        yield conn
        conn.commit()

    except Exception:
        conn.rollback()
        raise

    finally:
        conn.close()


def table_exists(
    db: sqlite3.Connection,
    table: str,
) -> bool:

    return db.execute(
        """
        SELECT 1
        FROM sqlite_master
        WHERE type='table' AND name=?
        """,
        (table,),
    ).fetchone() is not None


def table_columns(
    db: sqlite3.Connection,
    table: str,
) -> set[str]:

    if not table_exists(db, table):
        return set()

    return {
        str(row["name"])
        for row in db.execute(
            f'PRAGMA table_info("{table}")'
        ).fetchall()
    }


def add_column_if_missing(
    db: sqlite3.Connection,
    table: str,
    column: str,
    definition: str,
) -> None:

    if column not in table_columns(db, table):
        db.execute(
            f'ALTER TABLE "{table}" ADD COLUMN "{column}" {definition}'
        )


def initialize_database() -> None:
    """
    Create missing database structures and add missing columns.
    Existing user data is preserved.
    """

    with db_connection() as db:

        # ---------------------------------------------------------------
        # USERS
        # ---------------------------------------------------------------

        if not table_exists(db, "users"):

            db.execute("""
                CREATE TABLE users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    display_name TEXT NOT NULL DEFAULT 'TESTIMONY Member',
                    name TEXT,
                    email TEXT NOT NULL,
                    password_hash TEXT NOT NULL DEFAULT '',
                    username TEXT NOT NULL DEFAULT '',
                    bio TEXT NOT NULL DEFAULT '',
                    avatar_url TEXT,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
            """)

        else:

            for column, definition in (
                ("display_name", "TEXT NOT NULL DEFAULT 'TESTIMONY Member'"),
                ("name", "TEXT"),
                ("email", "TEXT"),
                ("password_hash", "TEXT NOT NULL DEFAULT ''"),
                ("username", "TEXT NOT NULL DEFAULT ''"),
                ("bio", "TEXT NOT NULL DEFAULT ''"),
                ("avatar_url", "TEXT"),
                ("created_at", "TEXT"),
                ("updated_at", "TEXT"),
            ):

                add_column_if_missing(
                    db,
                    "users",
                    column,
                    definition,
                )

        user_cols = table_columns(db, "users")

        if "avatar" in user_cols:

            db.execute("""
                UPDATE users
                SET avatar_url=avatar
                WHERE (avatar_url IS NULL OR avatar_url='')
                AND avatar IS NOT NULL
            """)

        db.execute("""
            UPDATE users
            SET
                display_name=COALESCE(
                    NULLIF(display_name,''),
                    NULLIF(name,''),
                    'TESTIMONY Member'
                ),
                name=COALESCE(
                    NULLIF(name,''),
                    NULLIF(display_name,''),
                    'TESTIMONY Member'
                ),
                bio=COALESCE(bio,''),
                username=COALESCE(username,''),
                created_at=COALESCE(
                    NULLIF(created_at,''),
                    CURRENT_TIMESTAMP
                ),
                updated_at=COALESCE(
                    NULLIF(updated_at,''),
                    CURRENT_TIMESTAMP
                )
        """)

        db.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_testimony_users_email_lower
            ON users(lower(email))
        """)

        # ---------------------------------------------------------------
        # SESSIONS
        # ---------------------------------------------------------------

        db.execute("""
            CREATE TABLE IF NOT EXISTS testimony_sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                token_hash TEXT NOT NULL UNIQUE,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(user_id)
                    REFERENCES users(id)
                    ON DELETE CASCADE
            )
        """)

        db.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_testimony_sessions_user
            ON testimony_sessions(user_id)
        """)

        # ---------------------------------------------------------------
        # POSTS
        # ---------------------------------------------------------------

        if not table_exists(db, "posts"):

            db.execute("""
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
            """)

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

                add_column_if_missing(
                    db,
                    "posts",
                    column,
                    definition,
                )

            db.execute("""
                UPDATE posts
                SET content=COALESCE(NULLIF(content,''),caption,'')
            """)

            db.execute("""
                UPDATE posts
                SET created_at=COALESCE(
                    NULLIF(created_at,''),
                    CURRENT_TIMESTAMP
                )
            """)

            db.execute("""
                UPDATE posts
                SET likes=COALESCE(likes,0)
            """)

        db.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_testimony_posts_created
            ON posts(created_at DESC)
        """)

        db.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_testimony_posts_user
            ON posts(user_id)
        """)

        # ---------------------------------------------------------------
        # POST LIKES
        # ---------------------------------------------------------------

        db.execute("""
            CREATE TABLE IF NOT EXISTS testimony_post_likes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                post_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(post_id,user_id),
                FOREIGN KEY(post_id)
                    REFERENCES posts(id)
                    ON DELETE CASCADE,
                FOREIGN KEY(user_id)
                    REFERENCES users(id)
                    ON DELETE CASCADE
            )
        """)

        # ---------------------------------------------------------------
        # SAVED POSTS
        # ---------------------------------------------------------------

        db.execute("""
            CREATE TABLE IF NOT EXISTS saved_posts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                post_id INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(user_id,post_id),
                FOREIGN KEY(user_id)
                    REFERENCES users(id)
                    ON DELETE CASCADE,
                FOREIGN KEY(post_id)
                    REFERENCES posts(id)
                    ON DELETE CASCADE
            )
        """)

        for column, definition in (
            ("user_id", "INTEGER"),
            ("post_id", "INTEGER"),
            ("created_at", "TEXT"),
        ):

            add_column_if_missing(
                db,
                "saved_posts",
                column,
                definition,
            )

        db.execute("""
            UPDATE saved_posts
            SET created_at=COALESCE(
                NULLIF(created_at,''),
                CURRENT_TIMESTAMP
            )
        """)

        db.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_testimony_saved_user
            ON saved_posts(user_id,created_at DESC)
        """)

        # ---------------------------------------------------------------
        # PASSWORD RESETS
        # ---------------------------------------------------------------

        db.execute("""
            CREATE TABLE IF NOT EXISTS testimony_password_resets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                code_hash TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                used_at TEXT,
                FOREIGN KEY(user_id)
                    REFERENCES users(id)
                    ON DELETE CASCADE
            )
        """)

        db.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_testimony_reset_user
            ON testimony_password_resets(user_id,created_at)
        """)

        # ---------------------------------------------------------------
        # REPORTS
        # ---------------------------------------------------------------

        db.execute("""
            CREATE TABLE IF NOT EXISTS testimony_reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                reporter_id INTEGER NOT NULL,
                post_id INTEGER,
                reason TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)

        # ---------------------------------------------------------------
        # MESSAGES
        # ---------------------------------------------------------------

        db.execute("""
            CREATE TABLE IF NOT EXISTS testimony_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sender_id INTEGER NOT NULL,
                receiver_id INTEGER NOT NULL,
                text TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                read_at TEXT,
                FOREIGN KEY(sender_id)
                    REFERENCES users(id)
                    ON DELETE CASCADE,
                FOREIGN KEY(receiver_id)
                    REFERENCES users(id)
                    ON DELETE CASCADE
            )
        """)

        db.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_testimony_messages_pair
            ON testimony_messages(sender_id,receiver_id,id DESC)
        """)

        db.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_testimony_messages_receiver
            ON testimony_messages(receiver_id,read_at,id DESC)
        """)


@app.on_event("startup")
def on_startup() -> None:

    initialize_database()

    print(
        f"{APP_NAME} v{APP_VERSION} database ready: {DB_PATH}"
    )

    if not RESET_SECRET:
        print(
            "TESTIMONY NOTE: Password reset is disabled until "
            "TESTIMONY_RESET_SECRET is configured."
        )


# ===========================================================================
# PASSWORD HASHING AND SESSION MANAGEMENT
# ===========================================================================

def hash_password(password: str) -> str:

    salt = secrets.token_bytes(16)

    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=64,
        maxmem=64 * 1024 * 1024,
    )

    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:

    if not stored:
        return False

    # Argon2 legacy hashes
    if stored.startswith("$argon2"):

        if _argon2_hasher is None:
            return False

        try:
            return bool(
                _argon2_hasher.verify(stored, password)
            )
        except Exception:
            return False

    # bcrypt legacy hashes
    if stored.startswith(("$2a$", "$2b$", "$2y$")):

        if _bcrypt is None:
            return False

        try:

            normalized = (
                "$2b$" + stored[4:]
                if stored.startswith("$2y$")
                else stored
            )

            return bool(
                _bcrypt.checkpw(
                    password.encode("utf-8"),
                    normalized.encode("utf-8"),
                )
            )

        except Exception:
            return False

    # scrypt and older compatible hashes
    try:

        parts = stored.split("$")

        if len(parts) == 3 and parts[0].lower() == "scrypt":

            salt = bytes.fromhex(parts[1])
            expected = bytes.fromhex(parts[2])

        elif ":" in stored:

            salt_hex, digest_hex = stored.split(":", 1)

            if salt_hex.lower() == "scrypt":
                return False

            salt = bytes.fromhex(salt_hex)
            expected = bytes.fromhex(digest_hex)

        elif len(parts) == 2:

            salt = bytes.fromhex(parts[0])
            expected = bytes.fromhex(parts[1])

        else:
            return False

        if not expected or len(expected) > 128:
            return False

        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=2**14,
            r=8,
            p=1,
            dklen=len(expected),
            maxmem=64 * 1024 * 1024,
        )

        return secrets.compare_digest(actual, expected)

    except (ValueError, TypeError, MemoryError):
        return False


def token_digest(token: str) -> str:

    return hashlib.sha256(
        token.encode("utf-8")
    ).hexdigest()


def cookie_is_secure(request: Request) -> bool:

    if COOKIE_SECURE_ENV in {"true", "1", "yes"}:
        return True

    if COOKIE_SECURE_ENV in {"false", "0", "no"}:
        return False

    forwarded = request.headers.get(
        "x-forwarded-proto",
        "",
    ).lower()

    return (
        request.url.scheme == "https"
        or forwarded == "https"
    )


def create_session(
    response: Response,
    request: Request,
    user_id: int,
) -> None:

    token = secrets.token_urlsafe(48)

    expires = (
        datetime.now(timezone.utc)
        + timedelta(days=SESSION_DAYS)
    )

    with db_connection() as db:

        db.execute(
            """
            INSERT INTO testimony_sessions
            (user_id,token_hash,expires_at)
            VALUES(?,?,?)
            """,
            (
                user_id,
                token_digest(token),
                expires.isoformat(),
            ),
        )

    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        max_age=SESSION_DAYS * 86400,
        expires=expires,
        path="/",
        secure=cookie_is_secure(request),
        httponly=True,
        samesite="lax",
    )


def get_current_user(
    request: Request,
    required: bool = True,
) -> dict[str, Any] | None:

    token = request.cookies.get(COOKIE_NAME)

    if not token:

        if required:
            raise HTTPException(
                status_code=401,
                detail="Please sign in to continue.",
            )

        return None

    now = datetime.now(timezone.utc).isoformat()

    with db_connection() as db:

        row = db.execute(
            """
            SELECT u.*
            FROM testimony_sessions s
            JOIN users u ON u.id=s.user_id
            WHERE s.token_hash=?
            AND s.expires_at>?
            LIMIT 1
            """,
            (
                token_digest(token),
                now,
            ),
        ).fetchone()

    if row is None:

        if required:
            raise HTTPException(
                status_code=401,
                detail="Session expired. Please sign in again.",
            )

        return None

    return dict(row)


def public_user(
    user: dict[str, Any],
    include_email: bool = True,
) -> dict[str, Any]:

    display = (
        user.get("display_name")
        or user.get("name")
        or "TESTIMONY Member"
    )

    result = {
        "id": user.get("id"),
        "display_name": display,
        "name": display,
        "username": user.get("username") or "",
        "bio": user.get("bio") or "",
        "avatar_url": (
            user.get("avatar_url")
            or user.get("avatar")
        ),
        "created_at": user.get("created_at"),
    }

    if include_email:
        result["email"] = user.get("email") or ""

    return result


def find_user_by_email(
    db: sqlite3.Connection,
    email: str,
):

    return db.execute(
        """
        SELECT *
        FROM users
        WHERE lower(email)=lower(?)
        ORDER BY id ASC
        LIMIT 1
        """,
        (email,),
    ).fetchone()


def insert_user_compatibly(
    db: sqlite3.Connection,
    display_name: str,
    email: str,
    password_hash: str,
) -> int:

    columns = table_columns(db, "users")

    values = {
        "display_name": display_name,
        "name": display_name,
        "email": email,
        "password_hash": password_hash,
        "username": "",
        "bio": "",
        "avatar_url": None,
    }

    selected = [
        (key, value)
        for key, value in values.items()
        if key in columns
    ]

    names = ",".join(
        f'"{key}"'
        for key, _ in selected
    )

    marks = ",".join(
        "?"
        for _ in selected
    )

    cursor = db.execute(
        f"INSERT INTO users ({names}) VALUES ({marks})",
        tuple(value for _, value in selected),
    )

    return int(cursor.lastrowid)


# ===========================================================================
# API PAYLOAD MODELS
# ===========================================================================

class RegisterPayload(BaseModel):

    display_name: str = Field(
        min_length=2,
        max_length=60,
    )

    email: str = Field(
        min_length=5,
        max_length=254,
    )

    password: str = Field(
        min_length=8,
        max_length=256,
    )


class LoginPayload(BaseModel):

    email: str = Field(
        min_length=5,
        max_length=254,
    )

    password: str = Field(
        min_length=1,
        max_length=256,
    )


class ForgotPasswordPayload(BaseModel):

    email: str = Field(
        min_length=5,
        max_length=254,
    )


class ResetPasswordPayload(BaseModel):

    email: str = Field(
        min_length=5,
        max_length=254,
    )

    code: str = Field(
        min_length=6,
        max_length=6,
    )

    new_password: str = Field(
        min_length=8,
        max_length=256,
    )


class MessagePayload(BaseModel):

    receiver_id: int

    text: str = Field(
        min_length=1,
        max_length=MAX_MESSAGE_LENGTH,
    )


class CouncilPayload(BaseModel):

    question: str = Field(
        min_length=3,
        max_length=4000,
    )


class ReportPayload(BaseModel):

    reason: str = Field(
        min_length=3,
        max_length=500,
    )


# ===========================================================================
# AUTHENTICATION API
# ===========================================================================

@app.post("/api/auth/register")
async def register(
    payload: RegisterPayload,
    request: Request,
):

    display_name = payload.display_name.strip()
    email = payload.email.strip().lower()

    if len(display_name) < 2:

        raise HTTPException(
            400,
            "Enter a name with at least 2 characters.",
        )

    if not re.fullmatch(
        r"[^\s@]+@[^\s@]+\.[^\s@]+",
        email,
    ):

        raise HTTPException(
            400,
            "Enter a valid email address.",
        )

    with db_connection() as db:

        if find_user_by_email(db, email):

            raise HTTPException(
                409,
                "An account with this email already exists. Sign in instead.",
            )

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
        "message": "Account created successfully. Please sign in.",
        "user": public_user(dict(user_row)),
    }


@app.post("/api/auth/login")
async def login(
    payload: LoginPayload,
    request: Request,
):

    email = payload.email.strip().lower()

    print("TESTIMONY LOGIN: request received.")

    # Step 1: Find account
    try:

        with db_connection() as db:
            row = find_user_by_email(db, email)

    except Exception as exc:

        print(
            "TESTIMONY LOGIN ERROR: database lookup failed:",
            type(exc).__name__,
        )

        raise HTTPException(
            500,
            "Could not access the account database.",
        )

    if row is None:

        print("TESTIMONY LOGIN: USER_NOT_FOUND")

        raise HTTPException(
            401,
            "Invalid email or password.",
        )

    user = dict(row)

    # Step 2: Check stored password hash
    stored = str(
        user.get("password_hash") or ""
    )

    if not stored:

        print("TESTIMONY LOGIN: PASSWORD_HASH_MISSING")

        raise HTTPException(
            401,
            "This account needs password recovery.",
        )

    if stored.startswith("scrypt$"):
        hash_type = "scrypt"

    elif stored.startswith("$2"):
        hash_type = "bcrypt"

    elif stored.startswith("$argon2"):
        hash_type = "argon2"

    else:
        hash_type = "legacy-or-unknown"

    print(
        "TESTIMONY LOGIN: stored hash type:",
        hash_type,
    )

    # Step 3: Verify password
    try:

        password_valid = verify_password(
            payload.password,
            stored,
        )

    except Exception as exc:

        print(
            "TESTIMONY LOGIN ERROR: password verification exception:",
            type(exc).__name__,
        )

        raise HTTPException(
            500,
            "Password verification failed internally.",
        )

    if not password_valid:

        print(
            "TESTIMONY LOGIN: PASSWORD_VERIFICATION_FAILED"
        )

        raise HTTPException(
            401,
            "Invalid email or password.",
        )

    # Step 4: Upgrade legacy password hashes
    if not stored.startswith("scrypt$"):

        try:

            upgraded = hash_password(
                payload.password
            )

            with db_connection() as db:

                db.execute(
                    """
                    UPDATE users
                    SET password_hash=?,
                        updated_at=CURRENT_TIMESTAMP
                    WHERE id=?
                    """,
                    (
                        upgraded,
                        user["id"],
                    ),
                )

            user["password_hash"] = upgraded

            print(
                "TESTIMONY LOGIN: legacy password hash upgraded."
            )

        except Exception as exc:

            print(
                "TESTIMONY password-hash upgrade failed:",
                type(exc).__name__,
            )

    # Step 5: Create authenticated session
    try:

        response = JSONResponse(
            {
                "message": "Login successful.",
                "user": public_user(user),
            }
        )

        create_session(
            response,
            request,
            int(user["id"]),
        )

        print("TESTIMONY LOGIN: SUCCESS")

        return response

    except Exception as exc:

        print(
            "TESTIMONY LOGIN ERROR: session creation failed:",
            type(exc).__name__,
        )

        raise HTTPException(
            500,
            "Could not create your login session.",
        )


@app.get("/api/auth/me")
async def auth_me(request: Request):

    user = get_current_user(request)

    return {
        "user": public_user(user)
    }


@app.post("/api/auth/logout")
@app.post("/api/logout")
async def logout(request: Request):

    token = request.cookies.get(COOKIE_NAME)

    if token:

        with db_connection() as db:

            db.execute(
                """
                DELETE FROM testimony_sessions
                WHERE token_hash=?
                """,
                (token_digest(token),),
            )

    response = JSONResponse(
        {
            "message": "Signed out successfully."
        }
    )

    response.delete_cookie(
        COOKIE_NAME,
        path="/",
        secure=cookie_is_secure(request),
        httponly=True,
        samesite="lax",
    )

    return response


# ---------------------------------------------------------------------------
# Legacy endpoint aliases
# ---------------------------------------------------------------------------

@app.post("/api/register")
async def register_legacy(request: Request):

    data = await request.json()

    payload = RegisterPayload(
        display_name=(
            data.get("display_name")
            or data.get("name")
            or ""
        ),
        email=data.get("email") or "",
        password=data.get("password") or "",
    )

    return await register(
        payload,
        request,
    )


@app.post("/api/login")
async def login_legacy(request: Request):

    data = await request.json()

    payload = LoginPayload(
        email=data.get("email") or "",
        password=data.get("password") or "",
    )

    return await login(
        payload,
        request,
    )


@app.get("/api/me")
async def me_legacy(request: Request):

    return await auth_me(request)


# ===========================================================================
# FORGOT-PASSWORD EMAIL VERIFICATION
# ===========================================================================

def reset_code_digest(user_id: int, code: str) -> str:

    return hmac.new(
        RESET_SECRET.encode("utf-8"),
        f"{user_id}:{code}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def parse_utc_datetime(value: str) -> datetime:

    parsed = datetime.fromisoformat(
        str(value).replace("Z", "+00:00")
    )

    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)

    return parsed.astimezone(timezone.utc)


def send_reset_email(destination: str, code: str) -> None:

    message = EmailMessage()

    message["Subject"] = (
        "Your TESTIMONY verification code"
    )

    message["From"] = (
        f"{SMTP_FROM_NAME} <{SMTP_FROM_EMAIL}>"
    )

    message["To"] = destination

    message.set_content(
        "Hello,\n\n"
        "We received a request to reset your TESTIMONY password.\n\n"
        f"Your verification code is: {code}\n\n"
        f"This code expires in {RESET_CODE_MINUTES} minutes "
        "and can only be used once.\n\n"
        "If you did not request this, you can ignore this email.\n\n"
        "TESTIMONY — CONNECT BEYOND"
    )

    tls_context = ssl.create_default_context()

    if SMTP_PORT == 465:

        with smtplib.SMTP_SSL(
            SMTP_HOST,
            SMTP_PORT,
            timeout=20,
            context=tls_context,
        ) as server:

            server.login(
                SMTP_USERNAME,
                SMTP_PASSWORD,
            )

            server.send_message(message)

    else:

        with smtplib.SMTP(
            SMTP_HOST,
            SMTP_PORT,
            timeout=20,
        ) as server:

            server.ehlo()

            server.starttls(
                context=tls_context
            )

            server.ehlo()

            server.login(
                SMTP_USERNAME,
                SMTP_PASSWORD,
            )

            server.send_message(message)


@app.post("/api/auth/forgot-password")
async def forgot_password(
    payload: ForgotPasswordPayload,
):

    email = payload.email.strip().lower()

    if not re.fullmatch(
        r"[^\s@]+@[^\s@]+\.[^\s@]+",
        email,
    ):

        raise HTTPException(
            400,
            "Enter a valid email address.",
        )

    if not RESET_SECRET:

        raise HTTPException(
            503,
            "Password recovery is not configured on the server yet.",
        )

    if not all((
        SMTP_HOST,
        SMTP_USERNAME,
        SMTP_PASSWORD,
        SMTP_FROM_EMAIL,
    )):

        raise HTTPException(
            503,
            "Email delivery is not configured on the server yet.",
        )

    generic = {
        "message": (
            "If an account is registered with this email, "
            "a verification code will be sent."
        )
    }

    now = datetime.now(timezone.utc)

    with db_connection() as db:

        user = find_user_by_email(
            db,
            email,
        )

        if user is None:
            return generic

        latest = db.execute(
            """
            SELECT created_at
            FROM testimony_password_resets
            WHERE user_id=?
            ORDER BY id DESC
            LIMIT 1
            """,
            (user["id"],),
        ).fetchone()

    if latest:

        try:

            if (
                now - parse_utc_datetime(latest["created_at"])
                < timedelta(seconds=RESET_CODE_COOLDOWN_SECONDS)
            ):

                return generic

        except (TypeError, ValueError):
            pass

    code = f"{secrets.randbelow(1_000_000):06d}"

    try:

        send_reset_email(
            email,
            code,
        )

    except Exception as exc:

        print(
            "TESTIMONY reset-email delivery failed:",
            type(exc).__name__,
        )

        raise HTTPException(
            503,
            "We could not send the verification email. Please try again later.",
        )

    expires = (
        now + timedelta(minutes=RESET_CODE_MINUTES)
    )

    with db_connection() as db:

        db.execute(
            """
            UPDATE testimony_password_resets
            SET used_at=?
            WHERE user_id=?
            AND used_at IS NULL
            """,
            (
                now.isoformat(),
                user["id"],
            ),
        )

        db.execute(
            """
            INSERT INTO testimony_password_resets
            (
                user_id,
                code_hash,
                expires_at,
                attempts,
                created_at
            )
            VALUES(?,?,?,0,?)
            """,
            (
                user["id"],
                reset_code_digest(
                    int(user["id"]),
                    code,
                ),
                expires.isoformat(),
                now.isoformat(),
            ),
        )

    return generic


@app.post("/api/auth/reset-password")
async def reset_password(
    payload: ResetPasswordPayload,
):

    email = payload.email.strip().lower()
    code = payload.code.strip()

    if not re.fullmatch(r"\d{6}", code):

        raise HTTPException(
            400,
            "Invalid or expired verification code.",
        )

    if not RESET_SECRET:

        raise HTTPException(
            503,
            "Password recovery is not configured on the server yet.",
        )

    now = datetime.now(timezone.utc)

    error_message = (
        "Invalid or expired verification code."
    )

    success = False

    with db_connection() as db:

        user = find_user_by_email(
            db,
            email,
        )

        if user is not None:

            reset = db.execute(
                """
                SELECT *
                FROM testimony_password_resets
                WHERE user_id=?
                AND used_at IS NULL
                ORDER BY id DESC
                LIMIT 1
                """,
                (user["id"],),
            ).fetchone()

            if reset is not None:

                attempts = int(
                    reset["attempts"] or 0
                )

                try:

                    expired = (
                        parse_utc_datetime(reset["expires_at"])
                        <= now
                    )

                except (TypeError, ValueError):

                    expired = True

                if (
                    expired
                    or attempts >= RESET_CODE_MAX_ATTEMPTS
                ):

                    db.execute(
                        """
                        UPDATE testimony_password_resets
                        SET used_at=?
                        WHERE id=?
                        """,
                        (
                            now.isoformat(),
                            reset["id"],
                        ),
                    )

                else:

                    expected = reset_code_digest(
                        int(user["id"]),
                        code,
                    )

                    valid = secrets.compare_digest(
                        expected,
                        str(reset["code_hash"]),
                    )

                    if not valid:

                        attempts += 1

                        db.execute(
                            """
                            UPDATE testimony_password_resets
                            SET attempts=?,
                                used_at=?
                            WHERE id=?
                            """,
                            (
                                attempts,
                                (
                                    now.isoformat()
                                    if attempts >= RESET_CODE_MAX_ATTEMPTS
                                    else None
                                ),
                                reset["id"],
                            ),
                        )

                    else:

                        new_hash = hash_password(
                            payload.new_password
                        )

                        db.execute(
                            """
                            UPDATE users
                            SET password_hash=?,
                                updated_at=CURRENT_TIMESTAMP
                            WHERE id=?
                            """,
                            (
                                new_hash,
                                user["id"],
                            ),
                        )

                        db.execute(
                            """
                            UPDATE testimony_password_resets
                            SET used_at=?
                            WHERE user_id=?
                            AND used_at IS NULL
                            """,
                            (
                                now.isoformat(),
                                user["id"],
                            ),
                        )

                        # Revoke all existing sessions.
                        db.execute(
                            """
                            DELETE FROM testimony_sessions
                            WHERE user_id=?
                            """,
                            (user["id"],),
                        )

                        success = True

    if not success:

        raise HTTPException(
            400,
            error_message,
        )

    return {
        "message": (
            "Password reset successfully. "
            "Please sign in with your new password."
        )
    }


# ===========================================================================
# PROFILE AND AVATAR UPLOADS
# ===========================================================================

@app.get("/api/profile/me")
@app.get("/api/profile")
async def profile_me(request: Request):

    user = get_current_user(request)

    return {
        "user": public_user(user)
    }


@app.patch("/api/profile")
async def update_profile(request: Request):

    user = get_current_user(request)

    try:

        data = await request.json()

    except Exception:

        raise HTTPException(
            400,
            "Send profile details as JSON.",
        )

    if not isinstance(data, dict):

        raise HTTPException(
            400,
            "Invalid profile details.",
        )

    name = str(
        data.get(
            "display_name",
            data.get(
                "name",
                user.get("display_name")
                or user.get("name")
                or "",
            ),
        )
    ).strip()

    username = str(
        data.get(
            "username",
            user.get("username") or "",
        )
    ).strip().lstrip("@").lower()

    bio = str(
        data.get(
            "bio",
            user.get("bio") or "",
        )
    ).strip()

    if not 2 <= len(name) <= 60:

        raise HTTPException(
            400,
            "Display name must contain 2–60 characters.",
        )

    if username and not re.fullmatch(
        r"[a-z0-9_]{3,30}",
        username,
    ):

        raise HTTPException(
            400,
            "Username must contain 3–30 letters, numbers or underscores.",
        )

    if len(bio) > 180:

        raise HTTPException(
            400,
            "Bio must be 180 characters or fewer.",
        )

    with db_connection() as db:

        if username:

            duplicate = db.execute(
                """
                SELECT id
                FROM users
                WHERE lower(username)=?
                AND id<>?
                LIMIT 1
                """,
                (
                    username,
                    user["id"],
                ),
            ).fetchone()

            if duplicate:

                raise HTTPException(
                    409,
                    "That username is already taken.",
                )

        cols = table_columns(
            db,
            "users",
        )

        updates = []
        params = []

        for col, val in (
            ("display_name", name),
            ("name", name),
            ("username", username),
            ("bio", bio),
            (
                "updated_at",
                datetime.now(timezone.utc).isoformat(),
            ),
        ):

            if col in cols:

                updates.append(
                    f'"{col}"=?'
                )

                params.append(val)

        params.append(user["id"])

        db.execute(
            f"""
            UPDATE users
            SET {', '.join(updates)}
            WHERE id=?
            """,
            params,
        )

        updated = db.execute(
            "SELECT * FROM users WHERE id=?",
            (user["id"],),
        ).fetchone()

    return {
        "message": "Profile updated.",
        "user": public_user(dict(updated)),
    }


@app.post("/api/profile/avatar")
async def upload_avatar(
    request: Request,
    file: UploadFile = File(...),
):

    user = get_current_user(request)

    content_type = (
        file.content_type or ""
    ).lower()

    validator = ALLOWED_AVATAR_TYPES.get(
        content_type
    )

    if validator is None:

        raise HTTPException(
            400,
            "Choose a JPG, PNG or WebP image.",
        )

    content = await file.read(
        MAX_AVATAR_BYTES + 1
    )

    if not content or len(content) > MAX_AVATAR_BYTES:

        raise HTTPException(
            400,
            "Profile picture must be 2 MB or smaller.",
        )

    extension, check_signature = validator

    if not check_signature(content):

        raise HTTPException(
            400,
            "The selected file is not a valid image.",
        )

    filename = (
        secrets.token_hex(16) + extension
    )

    destination = AVATAR_DIR / filename

    destination.write_bytes(content)

    avatar_url = (
        f"/media/avatars/{filename}"
    )

    with db_connection() as db:

        cols = table_columns(
            db,
            "users",
        )

        updates = []
        params = []

        if "avatar_url" in cols:

            updates.append("avatar_url=?")
            params.append(avatar_url)

        if "avatar" in cols:

            updates.append("avatar=?")
            params.append(avatar_url)

        if "updated_at" in cols:

            updates.append("updated_at=?")

            params.append(
                datetime.now(timezone.utc).isoformat()
            )

        params.append(user["id"])

        db.execute(
            f"""
            UPDATE users
            SET {', '.join(updates)}
            WHERE id=?
            """,
            params,
        )

        updated = db.execute(
            "SELECT * FROM users WHERE id=?",
            (user["id"],),
        ).fetchone()

    return {
        "message": "Profile picture uploaded.",
        "avatar_url": avatar_url,
        "user": public_user(dict(updated)),
    }


@app.get("/media/avatars/{filename}")
async def serve_avatar(filename: str):

    if not re.fullmatch(
        r"[a-f0-9]{32}\.(jpg|png|webp)",
        filename,
    ):

        raise HTTPException(
            404,
            "Profile picture not found.",
        )

    path = (
        AVATAR_DIR / filename
    ).resolve()

    if (
        path.parent != AVATAR_DIR.resolve()
        or not path.is_file()
    ):

        raise HTTPException(
            404,
            "Profile picture not found.",
        )

    return FileResponse(
        path,
        media_type=(
            mimetypes.guess_type(str(path))[0]
            or "application/octet-stream"
        ),
        headers={
            "Cache-Control": "public, max-age=86400"
        },
    )


@app.get("/api/profile/{user_id}")
async def public_profile(user_id: int):

    with db_connection() as db:

        user = db.execute(
            """
            SELECT *
            FROM users
            WHERE id=?
            LIMIT 1
            """,
            (user_id,),
        ).fetchone()

    if user is None:

        raise HTTPException(
            404,
            "User not found.",
        )

    return {
        "user": public_user(
            dict(user),
            include_email=False,
        )
    }


# ===========================================================================
# POSTS, MEDIA, LIKES AND SAVED ITEMS
# ===========================================================================

async def save_post_upload(
    upload: UploadFile,
) -> tuple[str, str]:

    content_type = (
        upload.content_type or ""
    ).lower()

    extension = ALLOWED_POST_TYPES.get(
        content_type
    )

    if extension is None:

        raise HTTPException(
            400,
            "Unsupported media type. Use an image, video or audio file.",
        )

    content = await upload.read(
        MAX_POST_MEDIA_BYTES + 1
    )

    if not content or len(content) > MAX_POST_MEDIA_BYTES:

        raise HTTPException(
            400,
            "Media file must be 100 MB or smaller.",
        )

    filename = (
        secrets.token_hex(16) + extension
    )

    (
        POST_MEDIA_DIR / filename
    ).write_bytes(content)

    return (
        f"/media/posts/{filename}",
        content_type,
    )


def serialize_post(
    post: dict[str, Any],
    user_id: int | None = None,
) -> dict[str, Any]:

    media_url = (
        post.get("video_url")
        or post.get("media_url")
    )

    media_type = (
        post.get("media_type") or ""
    )

    author = (
        post.get("user_display_name")
        or post.get("author")
        or post.get("user_name")
        or "Community member"
    )

    return {
        "id": post.get("id"),
        "user_id": post.get("user_id"),
        "author": author,
        "user_name": author,
        "content": (
            post.get("content")
            or post.get("caption")
            or ""
        ),
        "caption": (
            post.get("content")
            or post.get("caption")
            or ""
        ),
        "created_at": post.get("created_at"),
        "likes": int(post.get("likes") or 0),
        "liked": bool(post.get("liked")),
        "saved": bool(post.get("saved")),
        "media_url": media_url,
        "media_type": media_type,
        "video_url": (
            post.get("video_url")
            or (
                media_url
                if str(media_type).startswith("video/")
                else None
            )
        ),
        "user_avatar": post.get("user_avatar"),
    }


@app.post("/api/posts")
async def create_post(request: Request):

    user = get_current_user(request)

    content = ""
    media_url = None
    media_type = None

    if (
        "multipart/form-data"
        in request.headers.get("content-type", "").lower()
    ):

        form = await request.form()

        content = str(
            form.get("content")
            or form.get("caption")
            or ""
        ).strip()

        upload = (
            form.get("file")
            or form.get("media")
        )

        if (
            upload is not None
            and getattr(upload, "filename", "")
        ):

            media_url, media_type = (
                await save_post_upload(upload)
            )

    else:

        try:

            data = await request.json()

        except Exception:

            data = {}

        content = (
            str(
                data.get("content")
                or data.get("caption")
                or ""
            ).strip()
            if isinstance(data, dict)
            else ""
        )

        supplied = (
            data.get("video_url")
            or data.get("media_url")
            if isinstance(data, dict)
            else None
        )

        if supplied:

            parsed = urlparse(
                str(supplied)
            )

            if parsed.scheme in {"http", "https"}:

                media_url = str(supplied)

                media_type = str(
                    data.get("media_type")
                    or "video/mp4"
                )

    if len(content) > MAX_POST_LENGTH:

        raise HTTPException(
            400,
            f"Post must be {MAX_POST_LENGTH} characters or fewer.",
        )

    if not content and not media_url:

        raise HTTPException(
            400,
            "Write a story or choose media before publishing.",
        )

    author = (
        user.get("display_name")
        or user.get("name")
        or "Community member"
    )

    now = datetime.now(timezone.utc).isoformat()

    with db_connection() as db:

        cols = table_columns(
            db,
            "posts",
        )

        fields = {
            "user_id": user["id"],
            "author": author,
            "content": content,
            "caption": content,
            "media_url": media_url,
            "media_type": media_type,
            "video_url": (
                media_url
                if media_type
                and media_type.startswith("video/")
                else None
            ),
            "created_at": now,
            "likes": 0,
        }

        selected = [
            (key, value)
            for key, value in fields.items()
            if key in cols
        ]

        names = ",".join(
            f'"{key}"'
            for key, _ in selected
        )

        marks = ",".join(
            "?"
            for _ in selected
        )

        cursor = db.execute(
            f"""
            INSERT INTO posts ({names})
            VALUES ({marks})
            """,
            tuple(
                value
                for _, value in selected
            ),
        )

        post_id = cursor.lastrowid

        row = db.execute(
            """
            SELECT
                p.*,
                u.display_name AS user_display_name,
                u.avatar_url AS user_avatar
            FROM posts p
            LEFT JOIN users u ON u.id=p.user_id
            WHERE p.id=?
            """,
            (post_id,),
        ).fetchone()

    return {
        "message": "Post published.",
        "post": serialize_post(
            dict(row),
            int(user["id"]),
        ),
    }


@app.get("/api/posts")
async def list_posts(
    request: Request,
    limit: int = 50,
    offset: int = 0,
):

    limit = max(
        1,
        min(int(limit), 100),
    )

    offset = max(
        0,
        int(offset),
    )

    user = get_current_user(
        request,
        required=False,
    )

    uid = (
        int(user["id"])
        if user
        else -1
    )

    with db_connection() as db:

        rows = db.execute(
            """
            SELECT
                p.*,
                u.display_name AS user_display_name,
                u.avatar_url AS user_avatar,

                CASE
                    WHEN sp.id IS NULL THEN 0
                    ELSE 1
                END AS saved,

                CASE
                    WHEN lk.id IS NULL THEN 0
                    ELSE 1
                END AS liked

            FROM posts p

            LEFT JOIN users u
                ON u.id=p.user_id

            LEFT JOIN saved_posts sp
                ON sp.post_id=p.id
                AND sp.user_id=?

            LEFT JOIN testimony_post_likes lk
                ON lk.post_id=p.id
                AND lk.user_id=?

            ORDER BY p.created_at DESC,p.id DESC

            LIMIT ? OFFSET ?
            """,
            (
                uid,
                uid,
                limit,
                offset,
            ),
        ).fetchall()

    return {
        "posts": [
            serialize_post(dict(row), uid)
            for row in rows
        ],
        "limit": limit,
        "offset": offset,
    }


@app.post("/api/posts/{post_id}/like")
async def like_post(
    post_id: int,
    request: Request,
):

    user = get_current_user(request)

    with db_connection() as db:

        if not db.execute(
            "SELECT id FROM posts WHERE id=?",
            (post_id,),
        ).fetchone():

            raise HTTPException(
                404,
                "Post not found.",
            )

        inserted = db.execute(
            """
            INSERT OR IGNORE INTO testimony_post_likes
            (post_id,user_id)
            VALUES(?,?)
            """,
            (
                post_id,
                user["id"],
            ),
        ).rowcount

        if inserted:

            db.execute(
                """
                UPDATE posts
                SET likes=COALESCE(likes,0)+1
                WHERE id=?
                """,
                (post_id,),
            )

        row = db.execute(
            """
            SELECT
                p.*,
                u.display_name AS user_display_name,
                u.avatar_url AS user_avatar,
                1 AS liked,

                CASE
                    WHEN sp.id IS NULL THEN 0
                    ELSE 1
                END AS saved

            FROM posts p

            LEFT JOIN users u
                ON u.id=p.user_id

            LEFT JOIN saved_posts sp
                ON sp.post_id=p.id
                AND sp.user_id=?

            WHERE p.id=?
            """,
            (
                user["id"],
                post_id,
            ),
        ).fetchone()

    return {
        "liked": True,
        "post": serialize_post(
            dict(row),
            int(user["id"]),
        ),
    }


@app.delete("/api/posts/{post_id}/like")
async def unlike_post(
    post_id: int,
    request: Request,
):

    user = get_current_user(request)

    with db_connection() as db:

        deleted = db.execute(
            """
            DELETE FROM testimony_post_likes
            WHERE post_id=?
            AND user_id=?
            """,
            (
                post_id,
                user["id"],
            ),
        ).rowcount

        if deleted:

            db.execute(
                """
                UPDATE posts
                SET likes=MAX(0,COALESCE(likes,0)-1)
                WHERE id=?
                """,
                (post_id,),
            )

        row = db.execute(
            """
            SELECT
                p.*,
                u.display_name AS user_display_name,
                u.avatar_url AS user_avatar,
                0 AS liked,

                CASE
                    WHEN sp.id IS NULL THEN 0
                    ELSE 1
                END AS saved

            FROM posts p

            LEFT JOIN users u
                ON u.id=p.user_id

            LEFT JOIN saved_posts sp
                ON sp.post_id=p.id
                AND sp.user_id=?

            WHERE p.id=?
            """,
            (
                user["id"],
                post_id,
            ),
        ).fetchone()

        if row is None:

            raise HTTPException(
                404,
                "Post not found.",
            )

    return {
        "liked": False,
        "post": serialize_post(
            dict(row),
            int(user["id"]),
        ),
    }


@app.delete("/api/posts/{post_id}")
async def delete_post(
    post_id: int,
    request: Request,
):

    user = get_current_user(request)

    with db_connection() as db:

        cursor = db.execute(
            """
            DELETE FROM posts
            WHERE id=?
            AND user_id=?
            """,
            (
                post_id,
                user["id"],
            ),
        )

        if cursor.rowcount == 0:

            raise HTTPException(
                404,
                "Post not found or you do not own it.",
            )

    return {
        "message": "Post deleted."
    }


@app.post("/api/posts/{post_id}/save")
async def save_post(
    post_id: int,
    request: Request,
):

    user = get_current_user(request)

    with db_connection() as db:

        if not db.execute(
            "SELECT id FROM posts WHERE id=?",
            (post_id,),
        ).fetchone():

            raise HTTPException(
                404,
                "Post not found.",
            )

        db.execute(
            """
            INSERT OR IGNORE INTO saved_posts
            (user_id,post_id)
            VALUES(?,?)
            """,
            (
                user["id"],
                post_id,
            ),
        )

    return {
        "saved": True,
        "post_id": post_id,
    }


@app.delete("/api/posts/{post_id}/save")
async def unsave_post(
    post_id: int,
    request: Request,
):

    user = get_current_user(request)

    with db_connection() as db:

        db.execute(
            """
            DELETE FROM saved_posts
            WHERE user_id=?
            AND post_id=?
            """,
            (
                user["id"],
                post_id,
            ),
        )

    return {
        "saved": False,
        "post_id": post_id,
    }


@app.get("/api/saved")
async def list_saved(
    request: Request,
    kind: str = "all",
):

    user = get_current_user(request)

    if kind not in {"all", "post", "reel"}:

        raise HTTPException(
            400,
            "kind must be all, post or reel.",
        )

    with db_connection() as db:

        rows = db.execute(
            """
            SELECT
                p.*,
                sp.created_at AS saved_at,
                u.display_name AS user_display_name,
                u.avatar_url AS user_avatar,
                1 AS saved

            FROM saved_posts sp

            JOIN posts p
                ON p.id=sp.post_id

            LEFT JOIN users u
                ON u.id=p.user_id

            WHERE sp.user_id=?

            ORDER BY sp.created_at DESC
            """,
            (user["id"],),
        ).fetchall()

    items = []

    for row in rows:

        item = serialize_post(
            dict(row),
            int(user["id"]),
        )

        item["saved_at"] = row["saved_at"]

        item["type"] = (
            "reel"
            if (
                str(item.get("media_type") or "").startswith("video/")
                or item.get("video_url")
            )
            else "post"
        )

        if kind == "all" or kind == item["type"]:
            items.append(item)

    return {
        "items": items,
        "count": len(items),
    }


@app.get("/media/posts/{filename}")
async def serve_post_media(filename: str):

    if not re.fullmatch(
        r"[a-f0-9]{32}\.(jpg|png|webp|gif|mp4|webm|mov|mp3|m4a|wav)",
        filename,
    ):

        raise HTTPException(
            404,
            "Media not found.",
        )

    path = (
        POST_MEDIA_DIR / filename
    ).resolve()

    if (
        path.parent != POST_MEDIA_DIR.resolve()
        or not path.is_file()
    ):

        raise HTTPException(
            404,
            "Media not found.",
        )

    return FileResponse(
        path,
        media_type=(
            mimetypes.guess_type(str(path))[0]
            or "application/octet-stream"
        ),
        headers={
            "Cache-Control": "public, max-age=86400"
        },
    )


@app.post("/api/auth/login")
async def login(payload: LoginPayload, request: Request):
    email = payload.email.strip().lower()

    with db_connection() as db:
        row = find_user_by_email(db, email)

    if row is None:
        print("TESTIMONY LOGIN DIAGNOSIS: USER_NOT_FOUND")
        raise HTTPException(401, "Invalid email or password.")

    user = dict(row)
    stored = str(user.get("password_hash") or "")

    if not stored:
        print("TESTIMONY LOGIN DIAGNOSIS: PASSWORD_HASH_MISSING")
        raise HTTPException(401, "Invalid email or password.")

    if stored.startswith("scrypt$"):
        hash_type = "SCRYPT"
    elif stored.startswith(("$2a$", "$2b$", "$2y$")):
        hash_type = "BCRYPT"
    elif stored.startswith("$argon2"):
        hash_type = "ARGON2"
    else:
        hash_type = "LEGACY_OR_UNKNOWN"

    print(f"TESTIMONY LOGIN DIAGNOSIS: HASH_TYPE={hash_type}")

    if not verify_password(payload.password, stored):
        print("TESTIMONY LOGIN DIAGNOSIS: PASSWORD_VERIFICATION_FAILED")
        raise HTTPException(401, "Invalid email or password.")

    if not stored.startswith("scrypt$"):
        try:
            upgraded = hash_password(payload.password)

            with db_connection() as db:
                db.execute(
                    """
                    UPDATE users
                    SET password_hash=?, updated_at=CURRENT_TIMESTAMP
                    WHERE id=?
                    """,
                    (upgraded, user["id"]),
                )

            user["password_hash"] = upgraded
            print("TESTIMONY LOGIN DIAGNOSIS: LEGACY_HASH_UPGRADED")

        except Exception as exc:
            print(
                "TESTIMONY LOGIN DIAGNOSIS: HASH_UPGRADE_FAILED:",
                type(exc).__name__,
            )

    response = JSONResponse({
        "message": "Login successful.",
        "user": public_user(user),
    })

    create_session(response, request, int(user["id"]))

    print("TESTIMONY LOGIN DIAGNOSIS: LOGIN_SUCCESS")
    return response

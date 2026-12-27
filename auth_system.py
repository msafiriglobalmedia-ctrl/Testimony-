
"""
====================================================
TESTIMONY — CONNECT BEYOND
USER AUTHENTICATION SYSTEM
Version: 0.6.0

Features:
- User Registration
- User Login
- Secure Password Hashing
- Session Management
- User Authentication
- User Logout
====================================================
"""

import sqlite3
import hashlib
import secrets
import re
import time

from pathlib import Path
from contextlib import contextmanager

from fastapi import (
    APIRouter,
    HTTPException,
    Request,
    Response
)

from pydantic import BaseModel, Field


# ==================================================
# 1. CONFIGURATION
# ==================================================

BASE_DIR = Path(__file__).resolve().parent

DATABASE_DIR = BASE_DIR / "database"

DATABASE_PATH = DATABASE_DIR / "testimony.db"

DATABASE_DIR.mkdir(parents=True, exist_ok=True)

COOKIE_NAME = "testimony_session"

SESSION_DURATION = 7 * 24 * 60 * 60

SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1

router = APIRouter(
    prefix="/api/auth",
    tags=["TESTIMONY Authentication"]
)


# ==================================================
# 2. DATABASE CONNECTION
# ==================================================

@contextmanager
def auth_database():

    connection = sqlite3.connect(
        DATABASE_PATH,
        timeout=10
    )

    connection.row_factory = sqlite3.Row

    connection.execute(
        "PRAGMA foreign_keys = ON"
    )

    try:

        yield connection

        connection.commit()

    except Exception:

        connection.rollback()

        raise

    finally:

        connection.close()


# ==================================================
# 3. DATABASE INITIALIZATION
# ==================================================

def initialize_auth_database():

    with auth_database() as connection:

        connection.execute("""

            CREATE TABLE IF NOT EXISTS users (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                display_name TEXT NOT NULL,

                username TEXT NOT NULL UNIQUE COLLATE NOCASE,

                email TEXT NOT NULL UNIQUE COLLATE NOCASE,

                password_hash TEXT NOT NULL,

                created_at TEXT NOT NULL,

                is_active INTEGER DEFAULT 1

            )

        """)

        connection.execute("""

            CREATE TABLE IF NOT EXISTS user_sessions (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                token_hash TEXT NOT NULL UNIQUE,

                user_id INTEGER NOT NULL,

                created_at REAL NOT NULL,

                expires_at REAL NOT NULL,

                FOREIGN KEY(user_id)
                REFERENCES users(id)
                ON DELETE CASCADE

            )

        """)

        connection.execute("""

            CREATE INDEX IF NOT EXISTS
            idx_sessions_token

            ON user_sessions(token_hash)

        """)

    print("TESTIMONY AUTH DATABASE READY")


# ==================================================
# 4. PASSWORD HASHING
# ==================================================

def hash_password(password: str) -> str:

    salt = secrets.token_bytes(16)

    password_hash = hashlib.scrypt(

        password.encode("utf-8"),

        salt=salt,

        n=SCRYPT_N,

        r=SCRYPT_R,

        p=SCRYPT_P,

        dklen=32,

        maxmem=64 * 1024 * 1024

    )

    return (
        f"scrypt${SCRYPT_N}${SCRYPT_R}"
        f"${SCRYPT_P}${salt.hex()}${password_hash.hex()}"
    )


def verify_password(
    password: str,
    stored_hash: str
) -> bool:

    try:

        algorithm, n, r, p, salt, expected = (
            stored_hash.split("$")
        )

        if algorithm != "scrypt":
            return False

        calculated = hashlib.scrypt(

            password.encode("utf-8"),

            salt=bytes.fromhex(salt),

            n=int(n),

            r=int(r),

            p=int(p),

            dklen=32,

            maxmem=64 * 1024 * 1024

        )

        return secrets.compare_digest(
            calculated.hex(),
            expected
        )

    except (ValueError, TypeError):

        return False


# ==================================================
# 5. USER DATA MODEL
# ==================================================

class RegisterRequest(BaseModel):

    display_name: str = Field(
        min_length=2,
        max_length=50
    )

    username: str = Field(
        min_length=3,
        max_length=24
    )

    email: str = Field(
        min_length=6,
        max_length=254
    )

    password: str = Field(
        min_length=10,
        max_length=128
    )


class LoginRequest(BaseModel):

    identifier: str = Field(
        min_length=3,
        max_length=254
    )

    password: str = Field(
        min_length=1,
        max_length=128
    )


# ==================================================
# 6. USER PROFILE FORMAT
# ==================================================

def public_user(user):

    return {

        "id": user["id"],

        "display_name": user["display_name"],

        "username": user["username"],

        "email": user["email"],

        "created_at": user["created_at"]

    }


# ==================================================
# 7. SESSION MANAGEMENT
# ==================================================

def create_session(
    connection,
    user_id,
    request: Request,
    response: Response
):

    session_token = secrets.token_urlsafe(32)

    token_hash = hashlib.sha256(
        session_token.encode("utf-8")
    ).hexdigest()

    now = time.time()

    expires = now + SESSION_DURATION


    connection.execute(

        """

        DELETE FROM user_sessions

        WHERE expires_at <= ?

        """,

        (now,)

    )


    connection.execute(

        """

        INSERT INTO user_sessions
        (token_hash, user_id, created_at, expires_at)

        VALUES (?, ?, ?, ?)

        """,

        (
            token_hash,
            user_id,
            now,
            expires
        )

    )


    response.set_cookie(

        key=COOKIE_NAME,

        value=session_token,

        max_age=SESSION_DURATION,

        httponly=True,

        secure=request.url.scheme == "https",

        samesite="lax",

        path="/"

    )


# ==================================================
# 8. USER REGISTRATION
# ==================================================

@router.post("/register", status_code=201)
def register_user(

    data: RegisterRequest,

    request: Request,

    response: Response

):

    display_name = data.display_name.strip()

    username = data.username.strip().lower()

    email = data.email.strip().lower()

    password = data.password


    if not display_name:

        raise HTTPException(
            status_code=400,
            detail="Display name is required."
        )


    if not re.fullmatch(
        r"[a-z0-9_]{3,24}",
        username
    ):

        raise HTTPException(
            status_code=400,
            detail=(
                "Username must contain 3-24 "
                "letters, numbers or underscores."
            )
        )


    if not re.fullmatch(
        r"[^@\s]+@[^@\s]+\.[^@\s]+",
        email
    ):

        raise HTTPException(
            status_code=400,
            detail="Enter a valid email address."
        )


    password_hash = hash_password(password)


    from datetime import datetime, timezone

    created_at = datetime.now(
        timezone.utc
    ).isoformat()


    try:

        with auth_database() as connection:

            cursor = connection.execute(

                """

                INSERT INTO users

                (
                    display_name,
                    username,
                    email,
                    password_hash,
                    created_at
                )

                VALUES (?, ?, ?, ?, ?)

                """,

                (

                    display_name,

                    username,

                    email,

                    password_hash,

                    created_at

                )

            )


            user_id = cursor.lastrowid


            user = connection.execute(

                "SELECT * FROM users WHERE id = ?",

                (user_id,)

            ).fetchone()


            create_session(

                connection,

                user_id,

                request,

                response

            )


    except sqlite3.IntegrityError:

        raise HTTPException(

            status_code=409,

            detail="Username or email already registered."

        )


    return {

        "message": "Account created successfully.",

        "user": public_user(user)

    }


# ==================================================
# 9. USER LOGIN
# ==================================================

@router.post("/login")
def login_user(

    data: LoginRequest,

    request: Request,

    response: Response

):

    identifier = data.identifier.strip()

    with auth_database() as connection:

        user = connection.execute(

            """

            SELECT * FROM users

            WHERE username = ?
            OR email = ?

            """,

            (
                identifier,
                identifier
            )

        ).fetchone()


        if not user:

            raise HTTPException(

                status_code=401,

                detail="Invalid username/email or password."

            )


        if not verify_password(
            data.password,
            user["password_hash"]
        ):

            raise HTTPException(

                status_code=401,

                detail="Invalid username/email or password."

            )


        if not user["is_active"]:

            raise HTTPException(

                status_code=403,

                detail="This account is currently inactive."

            )


        create_session(

            connection,

            user["id"],

            request,

            response

        )


    return {

        "message": "Login successful.",

        "user": public_user(user)

    }


# ==================================================
# 10. GET CURRENT USER
# ==================================================

@router.get("/me")
def get_current_user(request: Request):

    session_token = request.cookies.get(
        COOKIE_NAME
    )


    if not session_token:

        raise HTTPException(

            status_code=401,

            detail="Authentication required."

        )


    token_hash = hashlib.sha256(
        session_token.encode("utf-8")
    ).hexdigest()


    with auth_database() as connection:

        user = connection.execute(

            """

            SELECT users.*

            FROM users

            INNER JOIN user_sessions

            ON users.id = user_sessions.user_id

            WHERE user_sessions.token_hash = ?

            AND user_sessions.expires_at > ?

            """,

            (
                token_hash,
                time.time()
            )

        ).fetchone()


    if not user:

        raise HTTPException(

            status_code=401,

            detail="Session expired or invalid."

        )


    if not user["is_active"]:

        raise HTTPException(
            status_code=403,
            detail="Account is inactive."
        )


    return {

        "authenticated": True,

        "user": public_user(user)

    }


# ==================================================
# 11. USER LOGOUT
# ==================================================

@router.post("/logout")
def logout_user(

    request: Request,

    response: Response

):

    session_token = request.cookies.get(
        COOKIE_NAME
    )


    if session_token:

        token_hash = hashlib.sha256(
            session_token.encode("utf-8")
        ).hexdigest()


        with auth_database() as connection:

            connection.execute(

                """

                DELETE FROM user_sessions

                WHERE token_hash = ?

                """,

                (token_hash,)

            )


    response.delete_cookie(

        key=COOKIE_NAME,

        path="/",

        httponly=True,

        secure=request.url.scheme == "https",

        samesite="lax"

    )


    return {

        "message": "Logged out successfully."

    }


# ==================================================
# END OF TESTIMONY AUTHENTICATION SYSTEM
# ==================================================

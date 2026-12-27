
"""
=========================================================
TESTIMONY — CONNECT BEYOND
INTEGRATED BACKEND APPLICATION
Version: 0.6.0

Framework: FastAPI
Database: SQLite
Authentication: Secure Session Cookies
Password Security: Scrypt
Audio: Background Piano

=========================================================
"""

# =======================================================
# 1. IMPORT LIBRARIES
# =======================================================

import re
import sqlite3
import hashlib
import secrets
import time

from pathlib import Path
from contextlib import contextmanager, asynccontextmanager
from datetime import datetime, timezone

from fastapi import (
    FastAPI,
    HTTPException,
    Query,
    Request,
    Response
)

from fastapi.responses import FileResponse

from pydantic import BaseModel, Field


# =======================================================
# 2. APPLICATION CONFIGURATION
# =======================================================

APP_NAME = "TESTIMONY"

APP_VERSION = "0.6.0"

BASE_DIR = Path(__file__).resolve().parent

DATABASE_DIR = BASE_DIR / "database"

DATABASE_PATH = DATABASE_DIR / "testimony.db"

MAX_POST_LENGTH = 2000

SESSION_DURATION = 7 * 24 * 60 * 60

COOKIE_NAME = "testimony_session"


DATABASE_DIR.mkdir(
    parents=True,
    exist_ok=True
)


# =======================================================
# 3. AUDIO FILE CONFIGURATION
# =======================================================

# Support both the original filename and the
# GitHub-uploaded filename containing (7).

AUDIO_CANDIDATES = [

    BASE_DIR / "testimony_connect_beyond_ambient.mp3",

    BASE_DIR / "testimony_connect_beyond_ambient (7).mp3",

    BASE_DIR / "assets" / "audio" /
    "testimony_connect_beyond_ambient.mp3",

    BASE_DIR / "assets" / "audio" /
    "testimony_connect_beyond_ambient (7).mp3",

]


def find_audio_file():

    for audio_file in AUDIO_CANDIDATES:

        if audio_file.is_file():

            return audio_file


    # Find other numbered copies in the root directory

    matches = sorted(
        BASE_DIR.glob(
            "testimony_connect_beyond_ambient*.mp3"
        )
    )

    for audio_file in matches:

        if audio_file.is_file():

            return audio_file


    return None


# =======================================================
# 4. DATABASE CONNECTION
# =======================================================

@contextmanager
def database_connection():

    connection = sqlite3.connect(
        DATABASE_PATH,
        timeout=15
    )

    connection.row_factory = sqlite3.Row

    connection.execute(
        "PRAGMA foreign_keys = ON"
    )

    connection.execute(
        "PRAGMA busy_timeout = 15000"
    )

    try:

        yield connection

        connection.commit()

    except Exception:

        connection.rollback()

        raise

    finally:

        connection.close()


# =======================================================
# 5. DATABASE INITIALIZATION
# =======================================================

def initialize_database():

    with database_connection() as connection:

        # COMMUNITY POSTS
        # Existing records are preserved.

        connection.execute("""

            CREATE TABLE IF NOT EXISTS posts (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                author TEXT NOT NULL,

                content TEXT NOT NULL,

                created_at TEXT NOT NULL,

                likes INTEGER DEFAULT 0

            )

        """)


        connection.execute("""

            CREATE INDEX IF NOT EXISTS
            idx_posts_created_at

            ON posts(created_at)

        """)


        # USER ACCOUNTS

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


        # USER SESSIONS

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


    print("TESTIMONY DATABASE INITIALIZED")


# =======================================================
# 6. APPLICATION LIFESPAN
# =======================================================

@asynccontextmanager
async def lifespan(app: FastAPI):

    initialize_database()

    audio = find_audio_file()

    print("======================================")

    print("TESTIMONY BACKEND STARTED")

    print("VERSION:", APP_VERSION)

    print("DATABASE: SQLITE")

    print(
        "BACKGROUND MUSIC:",
        audio.name if audio else "NOT FOUND"
    )

    print("AUTHENTICATION: READY")

    print("AI COUNCIL: READY")

    print("======================================")


    yield


    print("TESTIMONY BACKEND STOPPED")


# =======================================================
# 7. FASTAPI APPLICATION
# =======================================================

app = FastAPI(

    title="TESTIMONY API",

    description=(
        "TESTIMONY — CONNECT BEYOND. "
        "Social platform and AI Council services."
    ),

    version=APP_VERSION,

    lifespan=lifespan

)


# =======================================================
# 8. DATA MODELS
# =======================================================

class PostCreate(BaseModel):

    author: str = Field(
        default="Community Member",
        min_length=1,
        max_length=40
    )

    content: str = Field(
        min_length=1,
        max_length=MAX_POST_LENGTH
    )


class CouncilRequest(BaseModel):

    question: str = Field(
        min_length=3,
        max_length=1000
    )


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


# =======================================================
# 9. GENERAL HELPER FUNCTIONS
# =======================================================

def current_timestamp():

    return datetime.now(
        timezone.utc
    ).isoformat(
        timespec="seconds"
    )


def public_user(user):

    return {

        "id": user["id"],

        "display_name": user["display_name"],

        "username": user["username"],

        "email": user["email"],

        "created_at": user["created_at"]

    }


def get_session_token_hash(request: Request):

    token = request.cookies.get(
        COOKIE_NAME
    )

    if not token:

        return None

    return hashlib.sha256(
        token.encode("utf-8")
    ).hexdigest()


# =======================================================
# 10. PASSWORD SECURITY
# =======================================================

def hash_password(password: str):

    salt = secrets.token_bytes(16)

    hashed = hashlib.scrypt(

        password.encode("utf-8"),

        salt=salt,

        n=2**14,

        r=8,

        p=1,

        dklen=32,

        maxmem=64 * 1024 * 1024

    )

    return (

        "scrypt$16384$8$1$"

        + salt.hex()

        + "$"

        + hashed.hex()

    )


def verify_password(password: str, stored_hash: str):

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


# =======================================================
# 11. SESSION MANAGEMENT
# =======================================================

def create_session(

    connection,

    user_id,

    request: Request,

    response: Response

):

    token = secrets.token_urlsafe(32)

    token_hash = hashlib.sha256(
        token.encode("utf-8")
    ).hexdigest()

    now = time.time()

    expiry = now + SESSION_DURATION


    # Remove expired sessions

    connection.execute(

        "DELETE FROM user_sessions WHERE expires_at <= ?",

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
            expiry
        )

    )


    response.set_cookie(

        key=COOKIE_NAME,

        value=token,

        max_age=SESSION_DURATION,

        httponly=True,

        secure=request.url.scheme == "https",

        samesite="lax",

        path="/"

    )


def get_authenticated_user(request: Request):

    token_hash = get_session_token_hash(
        request
    )

    if not token_hash:

        return None


    with database_connection() as connection:

        user = connection.execute(

            """

            SELECT users.*

            FROM users

            INNER JOIN user_sessions

            ON users.id = user_sessions.user_id

            WHERE user_sessions.token_hash = ?

            AND user_sessions.expires_at > ?

            AND users.is_active = 1

            """,

            (
                token_hash,
                time.time()
            )

        ).fetchone()


        if user:

            return dict(user)


    return None


# =======================================================
# 12. USER REGISTRATION
# =======================================================

@app.post(
    "/api/auth/register",
    status_code=201
)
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
                "Username must contain letters, "
                "numbers or underscores."
            )

        )


    if not re.fullmatch(
        r"[^@\s]+@[^@\s]+\.[^@\s]+",
        email
    ):

        raise HTTPException(
            status_code=400,
            detail="Invalid email address."
        )


    password_hash = hash_password(password)


    try:

        with database_connection() as connection:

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

                    current_timestamp()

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


# =======================================================
# 13. USER LOGIN
# =======================================================

@app.post("/api/auth/login")
def login_user(

    data: LoginRequest,

    request: Request,

    response: Response

):

    identifier = data.identifier.strip()


    with database_connection() as connection:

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

                detail="Account is inactive."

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


# =======================================================
# 14. CURRENT USER PROFILE
# =======================================================

@app.get("/api/auth/me")
def current_user(request: Request):

    user = get_authenticated_user(
        request
    )


    if not user:

        raise HTTPException(

            status_code=401,

            detail="Authentication required."

        )


    return {

        "authenticated": True,

        "user": {

            "id": user["id"],

            "display_name": user["display_name"],

            "username": user["username"],

            "email": user["email"],

            "created_at": user["created_at"]

        }

    }


# =======================================================
# 15. USER LOGOUT
# =======================================================

@app.post("/api/auth/logout")
def logout_user(

    request: Request,

    response: Response

):

    token_hash = get_session_token_hash(
        request
    )


    if token_hash:

        with database_connection() as connection:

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


# =======================================================
# 16. HOMEPAGE
# =======================================================

@app.get("/", include_in_schema=False)
def home():

    page = BASE_DIR / "index.html"

    if not page.is_file():

        raise HTTPException(

            status_code=404,

            detail="TESTIMONY homepage not found."

        )


    return FileResponse(
        page,
        headers={"Cache-Control": "no-cache"}
    )


# =======================================================
# 17. CSS SERVING
# =======================================================

@app.get("/style.css", include_in_schema=False)
def serve_css():

    css_file = BASE_DIR / "style.css"

    if not css_file.is_file():

        raise HTTPException(
            status_code=404,
            detail="CSS file not found."
        )


    return FileResponse(

        css_file,

        media_type="text/css",

        headers={"Cache-Control": "no-cache"}

    )


# =======================================================
# 18. JAVASCRIPT SERVING
# =======================================================

@app.get("/app.js", include_in_schema=False)
def serve_js():

    js_file = BASE_DIR / "app.js"

    if not js_file.is_file():

        raise HTTPException(
            status_code=404,
            detail="JavaScript file not found."
        )


    return FileResponse(

        js_file,

        media_type="application/javascript",

        headers={"Cache-Control": "no-cache"}

    )


# =======================================================
# 19. TESTIMONY BACKGROUND PIANO MUSIC
# =======================================================

@app.get(
    "/audio/ambient.mp3",
    include_in_schema=False
)
def background_music():

    audio_file = find_audio_file()


    if audio_file is None:

        raise HTTPException(

            status_code=404,

            detail={

                "message": "Background music not found.",

                "expected_filenames": [

                    "testimony_connect_beyond_ambient.mp3",

                    "testimony_connect_beyond_ambient (7).mp3"

                ],

                "expected_location": str(BASE_DIR)

            }

        )


    return FileResponse(

        path=audio_file,

        media_type="audio/mpeg",

        headers={

            "Accept-Ranges": "bytes",

            "Cache-Control": "public, max-age=3600"

        }

    )


# =======================================================
# 20. BACKEND HEALTH CHECK
# =======================================================

@app.get("/api/health")
def health_check():

    audio = find_audio_file()


    return {

        "application": APP_NAME,

        "version": APP_VERSION,

        "status": "operational",

        "backend": "FastAPI",

        "database": "SQLite",

        "authentication": "enabled",

        "background_audio": (

            "available" if audio else "missing"

        ),

        "audio_filename": (

            audio.name if audio else None

        ),

        "timestamp": current_timestamp()

    }


# =======================================================
# 21. COMMUNITY POSTS - CREATE
# =======================================================

@app.post("/api/posts", status_code=201)
def create_post(

    post: PostCreate,

    request: Request

):

    content = post.content.strip()

    if not content:

        raise HTTPException(

            status_code=400,

            detail="Post content is required."

        )


    # Use logged-in user's name when authenticated.
    # Preserve compatibility with existing frontend.

    user = get_authenticated_user(request)

    if user:

        author = user["display_name"]

    else:

        author = post.author.strip()


    if not author:

        author = "Community Member"


    with database_connection() as connection:

        cursor = connection.execute(

            """

            INSERT INTO posts

            (author, content, created_at, likes)

            VALUES (?, ?, ?, 0)

            """,

            (

                author,

                content,

                current_timestamp()

            )

        )


        post_id = cursor.lastrowid


        saved_post = connection.execute(

            "SELECT * FROM posts WHERE id = ?",

            (post_id,)

        ).fetchone()


    return {

        "message": "Story published successfully.",

        "post": dict(saved_post)

    }


# =======================================================
# 22. COMMUNITY POSTS - READ
# =======================================================

@app.get("/api/posts")
def get_posts(

    limit: int = Query(
        default=50,
        ge=1,
        le=100
    )

):

    with database_connection() as connection:

        posts = connection.execute(

            """

            SELECT * FROM posts

            ORDER BY id DESC

            LIMIT ?

            """,

            (limit,)

        ).fetchall()


    return {

        "total": len(posts),

        "posts": [

            dict(post)

            for post in posts

        ]

    }


# =======================================================
# 23. LIKE POSTS
# =======================================================

@app.post("/api/posts/{post_id}/like")
def like_post(post_id: int):

    with database_connection() as connection:

        cursor = connection.execute(

            """

            UPDATE posts

            SET likes = likes + 1

            WHERE id = ?

            """,

            (post_id,)

        )


        if cursor.rowcount == 0:

            raise HTTPException(

                status_code=404,

                detail="Post not found."

            )


        post = connection.execute(

            "SELECT * FROM posts WHERE id = ?",

            (post_id,)

        ).fetchone()


    return {

        "message": "Like saved successfully.",

        "post": dict(post)

    }


# =======================================================
# 24. AI COUNCIL TOPIC IDENTIFICATION
# =======================================================

def identify_topic(question: str):

    text = question.lower()


    categories = {

        "health": (

            r"\bhealth\b|\bmedical\b|"

            r"\bhospital\b|\bdisease\b|"

            r"\bpatient\b|\bmedicine\b|afya"

        ),

        "technology": (

            r"\btechnology\b|\bsoftware\b|"

            r"\bcomputer\b|\brobot\b|"

            r"\bprogramming\b|\bapp\b|"

            r"\bdigital\b|\bdevice\b"

        ),

        "education": (

            r"\bstudy\b|\beducation\b|"

            r"\bschool\b|\bstudent\b|"

            r"\blearning\b|\bexam\b|"

            r"\buniversity\b|masomo"

        ),

        "business": (

            r"\bbusiness\b|\bcompany\b|"

            r"\bmarket\b|\bstartup\b|"

            r"\bcustomer\b|biashara"

        )

    }


    for topic, pattern in categories.items():

        if re.search(pattern, text):

            return topic


    return "general"


# =======================================================
# 25. AI COUNCIL - STRATEGIST
# =======================================================

def strategist_ai(topic):

    responses = {

        "technology": (

            "Define the technological problem, "
            "identify your users and establish "
            "measurable development milestones."

        ),

        "health": (

            "Identify the healthcare challenge, "
            "study its impact and involve qualified "
            "healthcare professionals."

        ),

        "education": (

            "Establish learning objectives, organize "
            "resources and measure learning progress."

        ),

        "business": (

            "Understand customer needs, identify "
            "opportunities and develop a realistic strategy."

        ),

        "general": (

            "Clarify your objective, identify resources "
            "and divide the challenge into manageable steps."

        )

    }

    return responses[topic]


# =======================================================
# 26. AI COUNCIL - RESEARCHER
# =======================================================

def researcher_ai(topic):

    responses = {

        "technology": (

            "Investigate existing technologies, compare "
            "technical solutions and support decisions "
            "with reliable evidence."

        ),

        "health": (

            "Examine credible scientific literature and "
            "consult qualified healthcare specialists."

        ),

        "education": (

            "Use academic resources, textbooks and "
            "practical exercises to identify knowledge gaps."

        ),

        "business": (

            "Research customers, competitors, market "
            "conditions and available opportunities."

        ),

        "general": (

            "Collect reliable information, compare "
            "different perspectives and verify important claims."

        )

    }

    return responses[topic]


# =======================================================
# 27. AI COUNCIL - ENGINEER
# =======================================================

def engineer_ai(topic):

    responses = {

        "technology": (

            "Develop a practical prototype, define "
            "system architecture and test each component."

        ),

        "health": (

            "Document technical requirements, consider "
            "reliability and validate solutions with "
            "qualified professionals."

        ),

        "education": (

            "Build a practical learning system with "
            "exercises, feedback and progress tracking."

        ),

        "business": (

            "Develop a functional prototype and "
            "test its features with potential users."

        ),

        "general": (

            "Create a practical solution, identify "
            "required resources and test the results."

        )

    }

    return responses[topic]


# =======================================================
# 28. AI COUNCIL - ETHICS
# =======================================================

def ethics_ai(topic):

    responses = {

        "technology": (

            "Prioritize privacy, accessibility, cybersecurity "
            "and responsible technology use."

        ),

        "health": (

            "Protect patient confidentiality, obtain "
            "appropriate consent and prioritize safety."

        ),

        "education": (

            "Promote fairness, academic integrity and "
            "protection of student information."

        ),

        "business": (

            "Promote transparency, customer privacy and "
            "responsible business practices."

        ),

        "general": (

            "Respect affected individuals, protect "
            "confidential information and evaluate "
            "possible consequences."

        )

    }

    return responses[topic]


# =======================================================
# 29. AI COUNCIL - FINAL SUMMARY
# =======================================================

def council_summary(topic):

    summaries = {

        "technology": (

            "Develop a defined technical solution supported "
            "by research, prototyping and security practices."

        ),

        "health": (

            "Combine scientific evidence, professional "
            "healthcare involvement and technical validation."

        ),

        "education": (

            "Use structured learning objectives, reliable "
            "resources and practical assessment."

        ),

        "business": (

            "Combine customer research, a tested business "
            "model and responsible practices."

        ),

        "general": (

            "Use evidence, practical planning, systematic "
            "testing and responsible decisions."

        )

    }

    return summaries[topic]


# =======================================================
# 30. AI COUNCIL API
# =======================================================

@app.post("/api/council")
def consult_council(request: CouncilRequest):

    question = request.question.strip()


    if not question:

        raise HTTPException(

            status_code=400,

            detail="Please provide a question."

        )


    topic = identify_topic(question)


    members = [

        {

            "name": "Strategist AI",

            "role": "Planning and Direction",

            "analysis": strategist_ai(topic)

        },

        {

            "name": "Researcher AI",

            "role": "Research and Evidence",

            "analysis": researcher_ai(topic)

        },

        {

            "name": "Engineer AI",

            "role": "Technical Solutions",

            "analysis": engineer_ai(topic)

        },

        {

            "name": "Ethics AI",

            "role": "Safety and Responsibility",

            "analysis": ethics_ai(topic)

        }

    ]


    return {

        "session": "TESTIMONY AI COUNCIL",

        "question": question,

        "topic": topic,

        "mode": "demonstration",

        "members": members,

        "summary": council_summary(topic)

    }


# =======================================================
# 31. APPLICATION INFORMATION
# =======================================================

@app.get("/api")
def application_information():

    audio = find_audio_file()


    return {

        "name": APP_NAME,

        "version": APP_VERSION,

        "slogan": "CONNECT BEYOND",

        "backend": "FastAPI",

        "database": "SQLite",

        "authentication": "enabled",

        "background_audio": (

            "available" if audio else "missing"

        ),

        "audio_filename": (

            audio.name if audio else None

        ),

        "services": [

            "/api/health",

            "/api/auth/register",

            "/api/auth/login",

            "/api/auth/me",

            "/api/auth/logout",

            "/api/posts",

            "/api/council",

            "/audio/ambient.mp3",

            "/docs"

        ],

        "documentation": "/docs"

    }


# =======================================================
# END OF TESTIMONY BACKEND
# CONNECT BEYOND
# =======================================================

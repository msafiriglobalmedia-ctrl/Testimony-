
"""
========================================================
TESTIMONY — CONNECT BEYOND
Full Stack Application Backend
Version: 0.5.0

Framework: FastAPI
Database: SQLite
Frontend: HTML, CSS, JavaScript
Audio: Background Piano
========================================================
"""

# ======================================================
# 1. IMPORT LIBRARIES
# ======================================================

import re
import sqlite3

from pathlib import Path
from contextlib import contextmanager, asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from auth_system import (
    router as auth_router,
    initialize_auth_database
)


# ======================================================
# 2. APPLICATION CONFIGURATION
# ======================================================

APP_NAME = "TESTIMONY"

APP_VERSION = "0.5.0"

BASE_DIR = Path(__file__).resolve().parent

DATABASE_DIR = BASE_DIR / "database"

DATABASE_PATH = DATABASE_DIR / "testimony.db"

# EXACT GITHUB AUDIO FILENAME

AUDIO_FILENAME = "testimony_connect_beyond_ambient (7).mp3"

AUDIO_PATH = BASE_DIR / AUDIO_FILENAME

MAXIMUM_POST_LENGTH = 2000


# Create database directory

DATABASE_DIR.mkdir(
    parents=True,
    exist_ok=True
)


# ======================================================
# 3. DATABASE CONNECTION
# ======================================================

@contextmanager
def database_connection():

    connection = sqlite3.connect(
        DATABASE_PATH,
        timeout=10
    )

    connection.row_factory = sqlite3.Row

    try:

        connection.execute(
            "PRAGMA foreign_keys = ON"
        )

        connection.execute(
            "PRAGMA busy_timeout = 10000"
        )

        yield connection

        connection.commit()

    except Exception:

        connection.rollback()

        raise

    finally:

        connection.close()


# ======================================================
# 4. DATABASE INITIALIZATION
# ======================================================

def initialize_database():

    with database_connection() as connection:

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

    print("TESTIMONY DATABASE INITIALIZED")


# ======================================================
# 5. APPLICATION LIFESPAN
# ======================================================

@asynccontextmanager
async def lifespan(app: FastAPI):

    initialize_database()

    print("================================")

    print("TESTIMONY BACKEND STARTED")

    print("VERSION:", APP_VERSION)

    print("DATABASE: SQLITE")

    print(
        "BACKGROUND AUDIO:",
        "AVAILABLE" if AUDIO_PATH.is_file()
        else "MISSING"
    )

    print("================================")

    yield

    print("TESTIMONY BACKEND STOPPED")


# ======================================================
# 6. CREATE FASTAPI APPLICATION
# ======================================================

app = FastAPI(

    title="TESTIMONY API",

    description=(
        "TESTIMONY Connect Beyond "
        "Social Platform Backend"
    ),

    version=APP_VERSION,

    lifespan=lifespan

)


# ======================================================
# 7. DATA MODELS
# ======================================================

class PostCreate(BaseModel):

    author: str = Field(
        default="Community Member",
        min_length=1,
        max_length=40
    )

    content: str = Field(
        min_length=1,
        max_length=MAXIMUM_POST_LENGTH
    )


class CouncilRequest(BaseModel):

    question: str = Field(
        min_length=3,
        max_length=1000
    )


# ======================================================
# 8. HELPER FUNCTIONS
# ======================================================

def current_timestamp():

    return datetime.now(
        timezone.utc
    ).isoformat(
        timespec="seconds"
    )


def identify_topic(question: str) -> str:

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

    for category, pattern in categories.items():

        if re.search(pattern, text):

            return category

    return "general"


# ======================================================
# 9. SERVE MAIN APPLICATION
# ======================================================

@app.get("/", include_in_schema=False)
def home():

    page = BASE_DIR / "index.html"

    if not page.is_file():

        raise HTTPException(
            status_code=404,
            detail="Homepage not found."
        )

    return FileResponse(page)


# ======================================================
# 10. SERVE CSS
# ======================================================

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
        media_type="text/css"
    )


# ======================================================
# 11. SERVE JAVASCRIPT
# ======================================================

@app.get("/app.js", include_in_schema=False)
def serve_javascript():

    js_file = BASE_DIR / "app.js"

    if not js_file.is_file():

        raise HTTPException(
            status_code=404,
            detail="JavaScript file not found."
        )

    return FileResponse(
        js_file,
        media_type="application/javascript"
    )


# ======================================================
# 12. BACKGROUND PIANO AUDIO
# CONNECT BEYOND
# ======================================================

@app.get(
    "/audio/ambient.mp3",
    include_in_schema=False
)
def testimony_background_music():

    # Check the exact MP3 filename in project root

    if not AUDIO_PATH.is_file():

        raise HTTPException(

            status_code=404,

            detail={
                "message": "Background music not found.",

                "expected_file": AUDIO_FILENAME,

                "expected_location": str(BASE_DIR),

                "suggestion": (
                    "Upload the MP3 into the same "
                    "root directory as main.py."
                )

            }

        )


    return FileResponse(

        path=AUDIO_PATH,

        media_type="audio/mpeg",

        headers={

            "Accept-Ranges": "bytes",

            "Cache-Control": "public, max-age=3600"

        }

    )


# ======================================================
# 13. BACKEND HEALTH CHECK
# ======================================================

@app.get("/api/health")
def health_check():

    return {

        "application": APP_NAME,

        "version": APP_VERSION,

        "status": "operational",

        "backend": "FastAPI",

        "database": "SQLite",

        "background_audio": (
            "available"
            if AUDIO_PATH.is_file()
            else "missing"
        ),

        "audio_filename": AUDIO_FILENAME,

        "timestamp": current_timestamp()

    }


# ======================================================
# 14. CREATE COMMUNITY POST
# ======================================================

@app.post("/api/posts", status_code=201)
def create_post(post: PostCreate):

    author = post.author.strip()

    content = post.content.strip()

    if not author or not content:

        raise HTTPException(

            status_code=400,

            detail="Author and content are required."

        )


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


# ======================================================
# 15. GET COMMUNITY POSTS
# ======================================================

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


# ======================================================
# 16. LIKE COMMUNITY POST
# ======================================================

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

        "message": "Like registered successfully.",

        "post": dict(post)

    }


# ======================================================
# 17. AI COUNCIL - STRATEGIST
# ======================================================

def strategist_ai(topic):

    responses = {

        "technology": (

            "Define the technological problem, "
            "identify target users and establish "
            "realistic development milestones."
        ),

        "health": (

            "Identify the healthcare challenge, "
            "study its impact and involve qualified "
            "healthcare professionals."
        ),

        "education": (

            "Establish learning objectives, organize "
            "your resources and measure progress."
        ),

        "business": (

            "Understand customer needs, identify "
            "opportunities and develop a realistic "
            "business strategy."
        ),

        "general": (

            "Clarify your main objective, identify "
            "available resources and divide the "
            "challenge into manageable steps."
        )

    }

    return responses[topic]


# ======================================================
# 18. AI COUNCIL - RESEARCHER
# ======================================================

def researcher_ai(topic):

    responses = {

        "technology": (

            "Investigate existing technologies, "
            "compare technical solutions and "
            "support decisions with reliable evidence."
        ),

        "health": (

            "Examine credible medical literature "
            "and consult qualified healthcare specialists."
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
            "perspectives and verify important claims."
        )

    }

    return responses[topic]


# ======================================================
# 19. AI COUNCIL - ENGINEER
# ======================================================

def engineer_ai(topic):

    responses = {

        "technology": (

            "Develop a working prototype, define "
            "the system architecture and test "
            "each technical component."
        ),

        "health": (

            "Document technical requirements, "
            "consider equipment reliability and "
            "validate solutions with qualified specialists."
        ),

        "education": (

            "Build a practical learning system "
            "with exercises, feedback and progress tracking."
        ),

        "business": (

            "Develop a functional prototype and "
            "test its features with potential users."
        ),

        "general": (

            "Create a practical model, identify "
            "required resources and test the results."
        )

    }

    return responses[topic]


# ======================================================
# 20. AI COUNCIL - ETHICS
# ======================================================

def ethics_ai(topic):

    responses = {

        "technology": (

            "Prioritize user privacy, accessibility, "
            "cybersecurity and responsible technology use."
        ),

        "health": (

            "Protect patient confidentiality, obtain "
            "appropriate consent and prioritize patient safety."
        ),

        "education": (

            "Promote fairness, academic integrity "
            "and protection of student information."
        ),

        "business": (

            "Promote transparency, customer privacy "
            "and responsible business practices."
        ),

        "general": (

            "Respect affected individuals, protect "
            "confidential information and evaluate "
            "possible negative consequences."
        )

    }

    return responses[topic]


# ======================================================
# 21. AI COUNCIL SUMMARY
# ======================================================

def council_summary(topic):

    summaries = {

        "technology": (

            "Develop a defined technical solution "
            "supported by research, prototyping "
            "and security considerations."
        ),

        "health": (

            "Combine scientific evidence, healthcare "
            "expertise and technical validation."
        ),

        "education": (

            "Use structured learning objectives, "
            "reliable resources and practical assessment."
        ),

        "business": (

            "Combine customer research, a tested "
            "business model and responsible practices."
        ),

        "general": (

            "Use evidence, practical planning, "
            "systematic testing and responsible decisions."
        )

    }

    return summaries[topic]


# ======================================================
# 22. AI COUNCIL API
# ======================================================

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


# ======================================================
# 23. APPLICATION INFORMATION
# ======================================================

@app.get("/api")
def application_information():

    return {

        "name": APP_NAME,

        "version": APP_VERSION,

        "description": (
            "TESTIMONY Connect Beyond "
            "Social Platform"
        ),

        "backend": "FastAPI",

        "database": "SQLite",

        "background_audio": (
            "available"
            if AUDIO_PATH.is_file()
            else "missing"
        ),

        "services": [

            "/api/health",

            "/api/posts",

            "/api/council",

            "/audio/ambient.mp3"

        ],

        "documentation": "/docs"

    }


# ======================================================
# END OF TESTIMONY BACKEND
# CONNECT BEYOND
# ======================================================

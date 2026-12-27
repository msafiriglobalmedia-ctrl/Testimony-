"""
====================================================
TESTIMONY SOCIAL PLATFORM
Backend Application
Version: 0.1
Framework: FastAPI
Database: SQLite
====================================================
"""

# ================================================
# 1. IMPORT REQUIRED LIBRARIES
# ================================================

import re
import sqlite3

from pathlib import Path
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timezone

from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field


# ================================================
# 2. APPLICATION CONFIGURATION
# ================================================

APP_NAME = "TESTIMONY"

APP_VERSION = "0.1.0"

BASE_DIR = Path(__file__).resolve().parent

DATABASE_DIR = BASE_DIR / "database"

DATABASE_PATH = DATABASE_DIR / "testimony.db"

MAXIMUM_POST_LENGTH = 2000


# Create database folder automatically

DATABASE_DIR.mkdir(parents=True, exist_ok=True)


# ================================================
# 3. DATABASE CONNECTION
# ================================================

@contextmanager
def database_connection():

    connection = sqlite3.connect(
        DATABASE_PATH,
        timeout=10
    )

    connection.row_factory = sqlite3.Row

    try:

        connection.execute("PRAGMA foreign_keys = ON")

        connection.execute("PRAGMA busy_timeout = 10000")

        yield connection

        connection.commit()

    except Exception:

        connection.rollback()

        raise

    finally:

        connection.close()


# ================================================
# 4. DATABASE INITIALIZATION
# ================================================

def initialize_database():

    with database_connection() as connection:

        connection.executescript("""

            CREATE TABLE IF NOT EXISTS posts (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                author TEXT NOT NULL,

                content TEXT NOT NULL,

                created_at TEXT NOT NULL,

                likes INTEGER DEFAULT 0

            );

            CREATE INDEX IF NOT EXISTS
            idx_posts_created_at

            ON posts(created_at);

        """)

    print("TESTIMONY DATABASE INITIALIZED")


# ================================================
# 5. APPLICATION LIFESPAN
# ================================================

@asynccontextmanager
async def lifespan(app: FastAPI):

    initialize_database()

    print("TESTIMONY BACKEND STARTED")

    yield

    print("TESTIMONY BACKEND STOPPED")


# ================================================
# 6. CREATE FASTAPI APPLICATION
# ================================================

app = FastAPI(

    title="TESTIMONY API",

    description=(
        "Backend services for the "
        "TESTIMONY Social Platform"
    ),

    version=APP_VERSION,

    lifespan=lifespan

)


# ================================================
# 7. DATA MODELS
# ================================================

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


# ================================================
# 8. HELPER FUNCTIONS
# ================================================

def current_timestamp():

    return datetime.now(timezone.utc).isoformat(
        timespec="seconds"
    )


def identify_topic(question: str) -> str:

    text = question.lower()

    categories = {

        "health": (
            r"\bhealth\b|\bmedical\b|\bhospital\b|"
            r"\bdisease\b|\bpatient\b|\bmedicine\b|afya"
        ),

        "technology": (
            r"\btechnology\b|\bsoftware\b|\bcomputer\b|"
            r"\brobot\b|\bprogramming\b|\bapp\b|"
            r"\bdigital\b|\bdevice\b"
        ),

        "education": (
            r"\bstudy\b|\beducation\b|\bschool\b|"
            r"\bstudent\b|\blearning\b|\bexam\b|"
            r"\buniversity\b|\bmasomo\b"
        ),

        "business": (
            r"\bbusiness\b|\bcompany\b|\bmarket\b|"
            r"\bstartup\b|\bcustomer\b|\bbiashara\b"
        )

    }

    for category, pattern in categories.items():

        if re.search(pattern, text):

            return category

    return "general"


# ================================================
# 9. HOME PAGE
# ================================================

@app.get("/", include_in_schema=False)
def home():

    page = BASE_DIR / "index.html"

    if not page.is_file():

        raise HTTPException(
            status_code=404,
            detail="Application homepage not found."
        )

    return FileResponse(page)


# ================================================
# 10. SERVE FRONTEND FILES
# ================================================

@app.get("/style.css", include_in_schema=False)
def serve_css():

    file_path = BASE_DIR / "style.css"

    if not file_path.is_file():

        raise HTTPException(
            status_code=404,
            detail="CSS file not found."
        )

    return FileResponse(
        file_path,
        media_type="text/css"
    )


@app.get("/app.js", include_in_schema=False)
def serve_javascript():

    file_path = BASE_DIR / "app.js"

    if not file_path.is_file():

        raise HTTPException(
            status_code=404,
            detail="JavaScript file not found."
        )

    return FileResponse(
        file_path,
        media_type="application/javascript"
    )


# ================================================
# 11. API HEALTH CHECK
# ================================================

@app.get("/api/health")
def health_check():

    return {

        "application": APP_NAME,

        "version": APP_VERSION,

        "status": "operational",

        "backend": "FastAPI",

        "database": "SQLite",

        "timestamp": current_timestamp()

    }


# ================================================
# 12. CREATE COMMUNITY POST
# ================================================

@app.post("/api/posts", status_code=201)
def create_post(post: PostCreate):

    author = post.author.strip()

    content = post.content.strip()

    if not author or not content:

        raise HTTPException(

            status_code=400,

            detail="Author and post content are required."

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


# ================================================
# 13. GET COMMUNITY POSTS
# ================================================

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


# ================================================
# 14. LIKE A POST
# ================================================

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

        "message": "Like added successfully.",

        "post": dict(post)

    }


# ================================================
# 15. AI COUNCIL - STRATEGIST
# ================================================

def strategist_ai(topic):

    responses = {

        "technology": (
            "Define the problem your technology "
            "should solve. Identify the target users, "
            "establish a realistic MVP and create "
            "measurable development milestones."
        ),

        "health": (
            "Identify the healthcare challenge, "
            "consider the people affected and involve "
            "qualified healthcare professionals."
        ),

        "education": (
            "Establish learning objectives, organize "
            "your resources and divide the learning "
            "process into measurable stages."
        ),

        "business": (
            "Identify your target customers, understand "
            "their needs and develop a realistic "
            "business strategy."
        ),

        "general": (
            "Clarify your objective, identify available "
            "resources and divide the challenge "
            "into manageable steps."
        )

    }

    return responses[topic]


# ================================================
# 16. AI COUNCIL - RESEARCHER
# ================================================

def researcher_ai(topic):

    responses = {

        "technology": (
            "Study existing solutions, compare available "
            "technologies and identify technical gaps. "
            "Support major decisions with reliable evidence."
        ),

        "health": (
            "Examine credible medical literature, "
            "distinguish scientific evidence from "
            "assumptions and consult qualified specialists."
        ),

        "education": (
            "Use academic resources, textbooks and "
            "practical exercises to identify "
            "knowledge gaps."
        ),

        "business": (
            "Research customer requirements, competitors, "
            "market conditions and available opportunities."
        ),

        "general": (
            "Collect reliable information, compare "
            "different perspectives and verify "
            "important claims."
        )

    }

    return responses[topic]


# ================================================
# 17. AI COUNCIL - ENGINEER
# ================================================

def engineer_ai(topic):

    responses = {

        "technology": (
            "Develop a small working prototype. "
            "Separate frontend, backend and database "
            "responsibilities, then test each component."
        ),

        "health": (
            "Document technical requirements, consider "
            "equipment reliability and validate the "
            "proposed system with qualified professionals."
        ),

        "education": (
            "Build a practical learning system with "
            "exercises, feedback and progress tracking."
        ),

        "business": (
            "Convert the idea into a functional prototype "
            "and test the main features with potential users."
        ),

        "general": (
            "Create a practical model of the solution, "
            "identify required resources and test "
            "the results systematically."
        )

    }

    return responses[topic]


# ================================================
# 18. AI COUNCIL - ETHICS
# ================================================

def ethics_ai(topic):

    responses = {

        "technology": (
            "Prioritize user privacy, accessibility, "
            "cybersecurity and responsible use of technology."
        ),

        "health": (
            "Protect patient confidentiality, obtain "
            "appropriate consent and prioritize patient safety."
        ),

        "education": (
            "Promote fairness, academic integrity, "
            "accessibility and protection of student information."
        ),

        "business": (
            "Promote transparency, fairness, customer "
            "privacy and responsible business practices."
        ),

        "general": (
            "Respect affected individuals, protect "
            "confidential information and evaluate "
            "possible negative consequences."
        )

    }

    return responses[topic]


# ================================================
# 19. AI COUNCIL - MAIN DECISION
# ================================================

def council_summary(topic):

    summaries = {

        "technology": (
            "Develop a clearly defined technical solution "
            "supported by research, a working prototype "
            "and strong security practices."
        ),

        "health": (
            "Combine scientific evidence, professional "
            "healthcare involvement and technical validation."
        ),

        "education": (
            "Use structured learning objectives, reliable "
            "resources and continuous practical assessment."
        ),

        "business": (
            "Combine customer research, a tested business "
            "model and responsible business practices."
        ),

        "general": (
            "Use evidence, practical planning, testing "
            "and responsible decision-making."
        )

    }

    return summaries[topic]


# ================================================
# 20. AI COUNCIL API ENDPOINT
# ================================================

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


# ================================================
# 21. APPLICATION INFORMATION
# ================================================

@app.get("/api")
def application_information():

    return {

        "name": APP_NAME,

        "version": APP_VERSION,

        "description": (
            "Social platform with AI Council services."
        ),

        "available_services": [

            "/api/health",

            "/api/posts",

            "/api/council"

        ],

        "documentation": "/docs"

    }


# ================================================
# END OF TESTIMONY BACKEND
# ================================================
# ==========================================
# TESTIMONY BACKGROUND MUSIC
# ==========================================

@app.get("/audio/ambient.mp3", include_in_schema=False)
def testimony_background_music():

    audio_path = (
        BASE_DIR /
        "testimony_connect_beyond_ambient.mp3"
    )

    if not audio_path.is_file():

        raise HTTPException(
            status_code=404,
            detail="Background music not found."
        )

    return FileResponse(
        audio_path,
        media_type="audio/mpeg",
        headers={
            "Cache-Control": "public, max-age=3600"
        }
    )


/* =====================================================
   TESTIMONY — CONNECT BEYOND
   Frontend Application Controller
   Version: 0.3.0
   Backend: Python FastAPI
   Database: SQLite
===================================================== */

"use strict";


// =====================================================
// 1. APPLICATION CONFIGURATION
// =====================================================

const CONFIG = {
    apiBase: "",
    postAuthor: "Community Member",
    maximumPostLength: 2000
};


// =====================================================
// 2. APPLICATION INITIALIZATION
// =====================================================

document.addEventListener("DOMContentLoaded", () => {

    console.log("TESTIMONY INITIALIZING...");

    initializeTheme();

    initializeSplashScreen();

    initializePosts();

    initializeLikes();

    initializeSearch();

    initializeNavigation();

    initializeAICouncil();

    checkBackendConnection();

});


// =====================================================
// 3. LIGHT AND DARK THEME SYSTEM
// =====================================================

function initializeTheme() {

    const toggle = document.getElementById("themeToggle");

    if (!toggle) return;

    const savedTheme = safeGetTheme();

    applyTheme(
        savedTheme ||
        document.documentElement.dataset.theme ||
        "light"
    );

    toggle.addEventListener("click", () => {

        const current =
            document.documentElement.dataset.theme;

        const next =
            current === "dark" ? "light" : "dark";

        applyTheme(next);

        try {

            localStorage.setItem(
                "testimony-theme",
                next
            );

        } catch (error) {

            console.warn(
                "Theme preference could not be saved.",
                error
            );

        }

    });

}


function safeGetTheme() {

    try {

        const value =
            localStorage.getItem("testimony-theme");

        return value === "dark" || value === "light"
            ? value
            : null;

    } catch (error) {

        return null;

    }

}


function applyTheme(theme) {

    const normalized =
        theme === "dark" ? "dark" : "light";

    document.documentElement.dataset.theme =
        normalized;

    const toggle =
        document.getElementById("themeToggle");

    const icon =
        document.getElementById("themeIcon");

    const label =
        document.getElementById("themeLabel");


    if (icon) {

        icon.textContent =
            normalized === "dark" ? "☀" : "☾";

    }

    if (label) {

        label.textContent =
            normalized === "dark"
                ? "Light mode"
                : "Dark mode";

    }

    if (toggle) {

        toggle.setAttribute(
            "aria-pressed",
            String(normalized === "dark")
        );

        toggle.setAttribute(
            "aria-label",
            normalized === "dark"
                ? "Switch to light mode"
                : "Switch to dark mode"
        );

    }


    const themeColor =
        document.querySelector(
            'meta[name="theme-color"]'
        );

    if (themeColor) {

        themeColor.setAttribute(
            "content",
            normalized === "dark"
                ? "#0b1220"
                : "#f3f6fb"
        );

    }

}


// =====================================================
// 4. ANIMATED SPLASH SCREEN
// =====================================================

function initializeSplashScreen() {

    const splash =
        document.getElementById("splashScreen");

    if (!splash) return;

    window.setTimeout(() => {

        splash.classList.add("splash-hidden");

        window.setTimeout(() => {

            splash.remove();

        }, 800);

    }, 1900);

}


// =====================================================
// 5. GENERAL HELPER FUNCTIONS
// =====================================================

function createElement(
    tag,
    className = "",
    text = ""
) {

    const element =
        document.createElement(tag);

    if (className) {

        element.className = className;

    }

    if (text !== undefined && text !== null) {

        element.textContent = text;

    }

    return element;

}


function showMessage(
    container,
    message,
    color = "var(--success)"
) {

    if (!container) return;

    let notice =
        container.querySelector(
            ":scope > .app-feedback"
        );

    if (!notice) {

        notice = createElement(
            "p",
            "app-feedback"
        );

        notice.setAttribute(
            "aria-live",
            "polite"
        );

        container.appendChild(notice);

    }

    notice.style.color = color;

    notice.textContent = message;

}


// =====================================================
// 6. BACKEND API COMMUNICATION
// =====================================================

async function apiRequest(
    endpoint,
    options = {}
) {

    const response = await fetch(
        CONFIG.apiBase + endpoint,
        {

            ...options,

            headers: {

                Accept: "application/json",

                ...(options.body
                    ? {
                        "Content-Type":
                            "application/json"
                    }
                    : {}),

                ...(options.headers || {})

            }

        }
    );


    const contentType =
        response.headers.get("content-type") || "";


    const data =
        contentType.includes("application/json")
            ? await response.json()
            : await response.text();


    if (!response.ok) {

        const message =
            typeof data === "object"
                ? data.detail ||
                    "The server could not complete the request."
                : data ||
                    "The server could not complete the request.";

        throw new Error(message);

    }

    return data;

}


// =====================================================
// 7. BUTTON LOADING CONTROLLER
// =====================================================

function setButtonLoading(
    button,
    loading,
    normalText
) {

    if (!button) return;

    button.disabled = loading;

    button.textContent =
        loading
            ? "Please wait..."
            : normalText;

}


// =====================================================
// 8. DATE FORMATTER
// =====================================================

function formatPostDate(value) {

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {

        return "Recently shared";

    }

    return "Posted " + date.toLocaleString();

}


// =====================================================
// 9. CREATE COMMUNITY POST CARD
// =====================================================

function createPostCard(post) {

    const article =
        createElement("article", "post-card");

    article.dataset.postId =
        String(post.id);


    // Author section

    const header =
        createElement("div", "post-header");

    const avatar =
        createElement(
            "div",
            "avatar",
            "C"
        );

    avatar.setAttribute(
        "aria-hidden",
        "true"
    );


    const authorInfo =
        createElement("div", "author-info");

    const author =
        createElement(
            "h3",
            "",
            post.author || CONFIG.postAuthor
        );

    const date =
        createElement(
            "span",
            "",
            formatPostDate(post.created_at)
        );


    authorInfo.append(author, date);

    header.append(avatar, authorInfo);


    // Story content

    const contentArea =
        createElement("div", "post-content");

    contentArea.appendChild(

        createElement(
            "p",
            "",
            post.content || ""
        )

    );


    // Like section

    const actions =
        createElement("div", "post-actions");

    const likeButton =
        createElement("button", "like-button");

    likeButton.type = "button";

    likeButton.dataset.liked = "false";


    likeButton.append(

        createElement(
            "span",
            "like-icon",
            "♡"
        ),

        createElement(
            "span",
            "like-count",
            String(post.likes || 0)
        ),

        createElement(
            "span",
            "",
            "Likes"
        )

    );


    actions.append(

        likeButton,

        createElement(
            "span",
            "",
            "Community story"
        )

    );


    article.append(
        header,
        contentArea,
        actions
    );

    return article;

}


// =====================================================
// 10. EMPTY COMMUNITY FEED
// =====================================================

function showEmptyFeed(container) {

    container.replaceChildren();


    const empty =
        createElement("div", "empty-feed");


    const symbol =
        createElement(
            "div",
            "empty-feed-icon",
            "✧"
        );


    const heading =
        createElement(
            "h3",
            "",
            "Your feed starts here"
        );


    const message =
        createElement(
            "p",
            "",
            "There are no stories to show yet. Share the first story and start a conversation."
        );


    empty.append(
        symbol,
        heading,
        message
    );


    container.appendChild(empty);

}


// =====================================================
// 11. LOAD POSTS FROM PYTHON BACKEND
// =====================================================

async function loadPosts(container) {

    container.replaceChildren();


    container.appendChild(

        createElement(
            "div",
            "empty-feed",
            "Loading community stories..."
        )

    );


    try {

        const result =
            await apiRequest(
                "/api/posts?limit=50"
            );


        const posts =
            Array.isArray(result.posts)
                ? result.posts
                : [];


        if (posts.length === 0) {

            showEmptyFeed(container);

            return;

        }


        container.replaceChildren();


        posts.forEach(post => {

            container.appendChild(
                createPostCard(post)
            );

        });


    } catch (error) {

        console.error(
            "Could not load community posts:",
            error
        );


        container.replaceChildren();


        const errorBox =
            createElement(
                "div",
                "empty-feed"
            );


        errorBox.append(

            createElement(
                "div",
                "empty-feed-icon",
                "!"
            ),

            createElement(
                "h3",
                "",
                "Feed is temporarily unavailable"
            ),

            createElement(
                "p",
                "",
                error.message
            )

        );


        container.appendChild(errorBox);

    }

}


// =====================================================
// 12. PUBLISH POSTS TO PYTHON BACKEND
// =====================================================

function initializePosts() {

    const form =
        document.getElementById("postForm");

    const input =
        document.getElementById("postText");

    const container =
        document.getElementById("postsContainer");


    if (!form || !input || !container) return;


    // Load existing posts from SQLite

    loadPosts(container);


    form.addEventListener(
        "submit",
        async event => {

            event.preventDefault();


            const content =
                input.value.trim();


            if (!content) {

                showMessage(
                    form,
                    "Write a story before publishing.",
                    "#d65b63"
                );

                return;

            }


            if (
                content.length >
                CONFIG.maximumPostLength
            ) {

                showMessage(
                    form,
                    "Your story is longer than the allowed limit.",
                    "#d65b63"
                );

                return;

            }


            const button =
                form.querySelector(
                    'button[type="submit"]'
                );


            setButtonLoading(
                button,
                true,
                "Publish story →"
            );


            try {

                const result =
                    await apiRequest(
                        "/api/posts",
                        {

                            method: "POST",

                            body: JSON.stringify({

                                author:
                                    CONFIG.postAuthor,

                                content: content

                            })

                        }
                    );


                const empty =
                    container.querySelector(
                        ".empty-feed"
                    );


                if (empty) {

                    empty.remove();

                }


                // Display newly published story

                container.prepend(

                    createPostCard(result.post)

                );


                input.value = "";


                showMessage(
                    form,
                    "Your story has been published."
                );


                console.log(
                    "POST CREATED:",
                    result.post
                );


            } catch (error) {

                console.error(
                    "Publishing failed:",
                    error
                );


                showMessage(
                    form,
                    "Could not publish: " +
                    error.message,
                    "#d65b63"
                );


            } finally {

                setButtonLoading(
                    button,
                    false,
                    "Publish story →"
                );

            }

        }
    );

}


// =====================================================
// 13. LIKE POSTS THROUGH BACKEND
// =====================================================

function initializeLikes() {

    const container =
        document.getElementById(
            "postsContainer"
        );


    if (!container) return;


    container.addEventListener(
        "click",
        async event => {

            const button =
                event.target.closest(
                    ".like-button"
                );


            if (
                !button ||
                button.disabled ||
                button.dataset.liked === "true"
            ) {

                return;

            }


            const post =
                button.closest(".post-card");


            const postId =
                post?.dataset.postId;


            if (!postId) return;


            button.disabled = true;


            try {

                const result =
                    await apiRequest(

                        `/api/posts/${encodeURIComponent(postId)}/like`,

                        {
                            method: "POST"
                        }

                    );


                button.querySelector(
                    ".like-count"
                ).textContent = String(
                    result.post.likes
                );


                button.querySelector(
                    ".like-icon"
                ).textContent = "♥";


                button.dataset.liked = "true";

                button.classList.add("liked");


            } catch (error) {

                button.disabled = false;


                showMessage(
                    container,
                    "Could not save your like: " +
                    error.message,
                    "#d65b63"
                );

            }

        }
    );

}


// =====================================================
// 14. COMMUNITY SEARCH ENGINE
// =====================================================

function initializeSearch() {

    const input =
        document.getElementById(
            "feedSearch"
        );


    const container =
        document.getElementById(
            "postsContainer"
        );


    if (!input || !container) return;


    input.addEventListener(
        "input",
        () => {

            const term =
                input.value.toLowerCase().trim();


            container
                .querySelectorAll(".post-card")
                .forEach(card => {

                    card.hidden =
                        !card.textContent
                            .toLowerCase()
                            .includes(term);

                });

        }
    );

}


// =====================================================
// 15. NAVIGATION CONTROLLER
// =====================================================

function initializeNavigation() {

    const links =
        document.querySelectorAll(
            ".nav-link"
        );


    links.forEach(link => {

        link.addEventListener(
            "click",
            () => {

                links.forEach(item => {

                    item.classList.remove(
                        "active"
                    );

                });


                link.classList.add("active");

            }
        );

    });

}


// =====================================================
// 16. RENDER AI COUNCIL RESULTS
// =====================================================

function renderCouncilResults(
    data,
    output
) {

    output.replaceChildren();


    // Session heading

    output.appendChild(

        createElement(
            "p",
            "eyebrow",
            "COUNCIL SESSION · " +
            String(
                data.topic || "GENERAL"
            ).toUpperCase()
        )

    );


    // Submitted question

    const question =
        createElement(
            "p",
            "",
            data.question || ""
        );


    question.style.fontSize = "11px";

    question.style.lineHeight = "1.7";

    question.style.marginBottom = "14px";


    output.appendChild(question);


    // Council members

    const responses =
        createElement(
            "div",
            "council-response"
        );


    (
        Array.isArray(data.members)
            ? data.members
            : []
    ).forEach(member => {


        const card =
            createElement(
                "div",
                "council-member-response"
            );


        card.append(

            createElement(
                "h4",
                "",
                member.name || "Council member"
            ),

            createElement(
                "p",
                "",
                member.role || "Perspective"
            ),

            createElement(
                "p",
                "",
                member.analysis || "No analysis returned."
            )

        );


        responses.appendChild(card);

    });


    // Council summary

    const summary =
        createElement(
            "div",
            "council-member-response"
        );


    summary.style.marginTop = "10px";

    summary.style.background =
        "var(--accent-soft)";


    summary.append(

        createElement(
            "h4",
            "",
            "COUNCIL SUMMARY"
        ),

        createElement(
            "p",
            "",
            data.summary || "No summary returned."
        )

    );


    output.append(
        responses,
        summary
    );


    // Prototype notice

    output.appendChild(

        createElement(
            "p",
            "demo-notice",
            "PROTOTYPE RESPONSES · REVIEW IMPORTANT DECISIONS"
        )

    );

}


// =====================================================
// 17. AI COUNCIL - BACKEND CONNECTION
// =====================================================

function initializeAICouncil() {

    const form =
        document.getElementById(
            "councilForm"
        );


    const input =
        document.getElementById(
            "councilQuestion"
        );


    const output =
        document.getElementById(
            "councilOutput"
        );


    if (!form || !input || !output) return;


    const button =
        form.querySelector(
            'button[type="submit"]'
        );


    form.addEventListener(
        "submit",
        async event => {

            event.preventDefault();


            const question =
                input.value.trim();


            if (question.length < 3) {

                showMessage(
                    form,
                    "Enter a question of at least 3 characters.",
                    "#d65b63"
                );

                return;

            }


            setButtonLoading(
                button,
                true,
                "Ask AI Council ✧"
            );


            // Loading screen

            output.replaceChildren();


            const loading =
                createElement(
                    "div",
                    "empty-council"
                );


            loading.append(

                createElement(
                    "span",
                    "",
                    "✧"
                ),

                createElement(
                    "p",
                    "",
                    "The Council is reviewing your question..."
                )

            );


            output.appendChild(loading);


            try {

                const result =
                    await apiRequest(
                        "/api/council",
                        {

                            method: "POST",

                            body: JSON.stringify({

                                question: question

                            })

                        }
                    );


                // Display Council response

                renderCouncilResults(
                    result,
                    output
                );


                input.value = "";


            } catch (error) {

                console.error(
                    "Council request failed:",
                    error
                );


                output.replaceChildren();


                const errorBox =
                    createElement(
                        "div",
                        "empty-council"
                    );


                errorBox.append(

                    createElement(
                        "span",
                        "",
                        "!"
                    ),

                    createElement(
                        "p",
                        "",
                        "Council connection failed: " +
                        error.message
                    )

                );


                output.appendChild(errorBox);


            } finally {

                setButtonLoading(
                    button,
                    false,
                    "Ask AI Council ✧"
                );

            }

        }
    );

}


// =====================================================
// 18. BACKEND CONNECTION CHECK
// =====================================================

async function checkBackendConnection() {

    try {

        const result =
            await apiRequest(
                "/api/health"
            );


        console.info(
            "TESTIMONY backend connected:",
            result.status
        );


        return true;


    } catch (error) {

        console.warn(
            "TESTIMONY backend is not reachable:",
            error.message
        );


        return false;

    }

}


// =====================================================
// 19. APPLICATION STATUS
// =====================================================

console.info(
    "------------------------------------"
);

console.info(
    "TESTIMONY VERSION 0.3.0"
);

console.info(
    "BRAND: CONNECT BEYOND"
);

console.info(
    "FRONTEND: READY"
);

console.info(
    "BACKEND: FASTAPI"
);

console.info(
    "DATABASE: SQLITE"
);

console.info(
    "THEME: LIGHT / DARK"
);

console.info(
    "COMMUNICATION: FETCH API"
);

console.info(
    "AI COUNCIL: PROTOTYPE MODE"
);

console.info(
    "------------------------------------"
);

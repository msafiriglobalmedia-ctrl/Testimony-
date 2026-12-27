
/* ==========================================================
   TESTIMONY — CONNECT BEYOND
   COMPLETE APPLICATION ENGINE
   Version: 0.4.0

   FRONTEND: JavaScript
   BACKEND: Python FastAPI
   DATABASE: SQLite
   AUDIO: Original Ambient Piano
   ========================================================== */

"use strict";


// ==========================================================
// 1. APPLICATION CONFIGURATION
// ==========================================================

const CONFIG = {

    name: "TESTIMONY",

    version: "0.4.0",

    apiBase: "",

    postAuthor: "Community Member",

    maxPostLength: 2000,

    musicVolume: 0.30,

    splashDuration: 1900,

    themeStorageKey: "testimony-theme"

};


// ==========================================================
// 2. APPLICATION INITIALIZATION
// ==========================================================

document.addEventListener("DOMContentLoaded", () => {

    console.log("================================");

    console.log("TESTIMONY INITIALIZING...");

    console.log("CONNECT BEYOND");

    console.log("================================");


    // Initialize application systems

    initializeTheme();

    initializeBackgroundMusic();

    initializeSplashScreen();

    initializePosts();

    initializeLikes();

    initializeSearch();

    initializeNavigation();

    initializeAICouncil();

    checkBackendConnection();


    console.log("TESTIMONY APPLICATION READY.");

});


// ==========================================================
// 3. THEME MANAGEMENT SYSTEM
// LIGHT MODE / DARK MODE
// ==========================================================

function initializeTheme() {

    const toggle = document.getElementById(
        "themeToggle"
    );

    let savedTheme = "light";

    try {

        const storedTheme = localStorage.getItem(
            CONFIG.themeStorageKey
        );

        if (
            storedTheme === "light" ||
            storedTheme === "dark"
        ) {

            savedTheme = storedTheme;

        }

    } catch (error) {

        console.warn("Theme storage unavailable.");

    }


    applyTheme(savedTheme);


    if (!toggle) {

        console.warn("Theme switch not found.");

        return;

    }


    toggle.addEventListener("click", () => {

        const currentTheme =
            document.documentElement.dataset.theme;

        const newTheme =
            currentTheme === "dark"
                ? "light"
                : "dark";


        applyTheme(newTheme);


        try {

            localStorage.setItem(
                CONFIG.themeStorageKey,
                newTheme
            );

        } catch (error) {

            console.warn(
                "Unable to save theme preference."
            );

        }

    });

}


function applyTheme(theme) {

    const selectedTheme =
        theme === "dark" ? "dark" : "light";


    document.documentElement.dataset.theme =
        selectedTheme;


    const icon = document.getElementById(
        "themeIcon"
    );

    const label = document.getElementById(
        "themeLabel"
    );

    const toggle = document.getElementById(
        "themeToggle"
    );


    if (icon) {

        icon.textContent =
            selectedTheme === "dark"
                ? "☀"
                : "☾";

    }


    if (label) {

        label.textContent =
            selectedTheme === "dark"
                ? "Light mode"
                : "Dark mode";

    }


    if (toggle) {

        toggle.setAttribute(
            "aria-pressed",
            String(selectedTheme === "dark")
        );

    }


    const themeColor = document.querySelector(
        'meta[name="theme-color"]'
    );


    if (themeColor) {

        themeColor.content =
            selectedTheme === "dark"
                ? "#0b1220"
                : "#f3f6fb";

    }

}


// ==========================================================
// 4. ANIMATED SPLASH SCREEN
// ==========================================================

function initializeSplashScreen() {

    const splash = document.getElementById(
        "splashScreen"
    );


    if (!splash) return;


    console.log("TESTIMONY LOGO ANIMATION STARTED.");


    window.setTimeout(() => {

        splash.classList.add("splash-hidden");


        window.setTimeout(() => {

            if (splash.isConnected) {

                splash.remove();

            }

            console.log(
                "TESTIMONY DASHBOARD INITIALIZED."
            );

        }, 850);


    }, CONFIG.splashDuration);

}


// ==========================================================
// 5. BACKGROUND PIANO MUSIC ENGINE
// CONNECT BEYOND
// ==========================================================

function initializeBackgroundMusic() {

    const audio = document.getElementById(
        "backgroundMusic"
    );

    const button = document.getElementById(
        "musicToggle"
    );


    if (!audio || !button) {

        console.warn(
            "TESTIMONY audio elements not found."
        );

        return;

    }


    // AUDIO CONFIGURATION

    audio.volume = CONFIG.musicVolume;

    audio.loop = true;

    audio.preload = "auto";


    // UPDATE MUSIC BUTTON

    function updateMusicButton(playing) {

        button.textContent = playing
            ? "♫ Music ON · 30%"
            : "♫ Enable Music · 30%";


        button.setAttribute(
            "aria-pressed",
            String(playing)
        );

    }


    // PLAY MUSIC

    async function playMusic() {

        try {

            audio.volume = CONFIG.musicVolume;

            await audio.play();

            updateMusicButton(true);


            console.log(
                "CONNECT BEYOND PIANO PLAYING."
            );

            return true;

        }

        catch (error) {

            updateMusicButton(false);


            console.info(
                "Browser requires user interaction for audio playback."
            );

            return false;

        }

    }


    // PAUSE MUSIC

    function pauseMusic() {

        audio.pause();

        updateMusicButton(false);


        console.log(
            "BACKGROUND MUSIC PAUSED."
        );

    }


    // MUSIC SWITCH

    button.addEventListener("click", async () => {

        if (audio.paused) {

            await playMusic();

        } else {

            pauseMusic();

        }

    });


    // AUDIO ERROR HANDLING

    audio.addEventListener("error", () => {

        updateMusicButton(false);

        console.error(
            "TESTIMONY AUDIO COULD NOT BE LOADED."
        );

        button.textContent = "Music unavailable";

    });


    // MUSIC PLAYBACK STATUS

    audio.addEventListener("play", () => {

        updateMusicButton(true);

    });


    audio.addEventListener("pause", () => {

        updateMusicButton(false);

    });


    // INITIAL MUSIC STATE

    updateMusicButton(false);


    // START MUSIC WHEN SPLASH SCREEN STARTS

    playMusic();


    // NOTE:
    // audio.loop = true automatically restarts
    // playback when the track reaches its end.

}


// ==========================================================
// 6. GENERAL APPLICATION HELPERS
// ==========================================================

function createElement(
    tag,
    className = "",
    text = ""
) {

    const element = document.createElement(tag);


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


    let notice = container.querySelector(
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


    notice.textContent = message;

    notice.style.color = color;

}


// ==========================================================
// 7. BACKEND API COMMUNICATION ENGINE
// ==========================================================

async function apiRequest(
    endpoint,
    options = {}
) {

    const response = await fetch(
        CONFIG.apiBase + endpoint,
        {

            ...options,

            headers: {

                "Accept": "application/json",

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

        const errorMessage =
            typeof data === "object"
                ? data.detail ||
                    "Server request failed."
                : data ||
                    "Server request failed.";


        throw new Error(errorMessage);

    }


    return data;

}


// ==========================================================
// 8. BUTTON LOADING MANAGEMENT
// ==========================================================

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


// ==========================================================
// 9. DATE FORMATTER
// ==========================================================

function formatPostDate(value) {

    const date = new Date(value);


    if (Number.isNaN(date.getTime())) {

        return "Recently shared";

    }


    return "Posted " + date.toLocaleString();

}


// ==========================================================
// 10. COMMUNITY POST CARD GENERATOR
// ==========================================================

function createPostCard(post) {

    const article = createElement(
        "article",
        "post-card"
    );


    article.dataset.postId = String(
        post.id
    );


    // AUTHOR INFORMATION

    const header = createElement(
        "div",
        "post-header"
    );


    const avatar = createElement(
        "div",
        "avatar",
        "C"
    );


    const authorInfo = createElement(
        "div",
        "author-info"
    );


    const author = createElement(
        "h3",
        "",
        post.author || CONFIG.postAuthor
    );


    const date = createElement(
        "span",
        "",
        formatPostDate(post.created_at)
    );


    authorInfo.append(author, date);

    header.append(avatar, authorInfo);


    // STORY CONTENT

    const contentArea = createElement(
        "div",
        "post-content"
    );


    const paragraph = createElement(
        "p",
        "",
        post.content || ""
    );


    contentArea.appendChild(paragraph);


    // POST ACTIONS

    const actions = createElement(
        "div",
        "post-actions"
    );


    const likeButton = createElement(
        "button",
        "like-button"
    );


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


    const category = createElement(
        "span",
        "",
        "Community Story"
    );


    actions.append(likeButton, category);


    article.append(
        header,
        contentArea,
        actions
    );


    return article;

}


// ==========================================================
// 11. EMPTY FEED DISPLAY
// ==========================================================

function showEmptyFeed(container) {

    container.replaceChildren();


    const empty = createElement(
        "div",
        "empty-feed"
    );


    empty.append(

        createElement(
            "div",
            "empty-feed-icon",
            "✧"
        ),

        createElement(
            "h3",
            "",
            "Your community starts here."
        ),

        createElement(
            "p",
            "",
            "No stories have been shared yet. Be the first to connect beyond."
        )

    );


    container.appendChild(empty);

}


// ==========================================================
// 12. LOAD COMMUNITY POSTS FROM SQLITE
// ==========================================================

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

        const result = await apiRequest(
            "/api/posts?limit=50"
        );


        const posts = Array.isArray(result.posts)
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


        console.log(
            "COMMUNITY POSTS LOADED:",
            posts.length
        );


    }

    catch (error) {

        console.error(
            "POST LOADING FAILED:",
            error
        );


        container.replaceChildren();


        const errorBox = createElement(
            "div",
            "empty-feed"
        );


        errorBox.append(

            createElement(
                "h3",
                "",
                "Community feed unavailable"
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


// ==========================================================
// 13. POST MANAGEMENT SYSTEM
// ==========================================================

function initializePosts() {

    const form = document.getElementById(
        "postForm"
    );

    const input = document.getElementById(
        "postText"
    );

    const container = document.getElementById(
        "postsContainer"
    );


    if (!form || !input || !container) {

        console.warn(
            "Post elements not found."
        );

        return;

    }


    // Load posts from Python backend

    loadPosts(container);


    // SUBMIT NEW POST

    form.addEventListener(
        "submit",
        async event => {

            event.preventDefault();


            const content = input.value.trim();


            if (!content) {

                showMessage(
                    form,
                    "Please write your story first.",
                    "#dc5b63"
                );

                return;

            }


            if (
                content.length >
                CONFIG.maxPostLength
            ) {

                showMessage(
                    form,
                    "Your story exceeds the allowed length.",
                    "#dc5b63"
                );

                return;

            }


            const button = form.querySelector(
                'button[type="submit"]'
            );


            setButtonLoading(
                button,
                true,
                "Publish Story →"
            );


            try {

                // SEND POST TO FASTAPI

                const result = await apiRequest(
                    "/api/posts",
                    {

                        method: "POST",

                        body: JSON.stringify({

                            author: CONFIG.postAuthor,

                            content: content

                        })

                    }
                );


                const empty = container.querySelector(
                    ".empty-feed"
                );


                if (empty) {

                    empty.remove();

                }


                // DISPLAY NEW POST

                container.prepend(
                    createPostCard(result.post)
                );


                input.value = "";


                showMessage(
                    form,
                    "Your story has been published successfully."
                );


                console.log(
                    "POST SAVED:",
                    result.post
                );


            }

            catch (error) {

                console.error(
                    "POST ERROR:",
                    error
                );


                showMessage(
                    form,
                    "Publishing failed: " + error.message,
                    "#dc5b63"
                );

            }

            finally {

                setButtonLoading(
                    button,
                    false,
                    "Publish Story →"
                );

            }

        }
    );

}


// ==========================================================
// 14. LIKE MANAGEMENT SYSTEM
// ==========================================================

function initializeLikes() {

    const container = document.getElementById(
        "postsContainer"
    );


    if (!container) return;


    container.addEventListener(
        "click",
        async event => {

            const button = event.target.closest(
                ".like-button"
            );


            if (
                !button ||
                button.disabled ||
                button.dataset.liked === "true"
            ) {

                return;

            }


            const post = button.closest(
                ".post-card"
            );


            const postId = post?.dataset.postId;


            if (!postId) return;


            button.disabled = true;


            try {

                const result = await apiRequest(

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


                console.log("LIKE SAVED.");


            }

            catch (error) {

                button.disabled = false;


                showMessage(
                    container,
                    "Unable to save like: " + error.message,
                    "#dc5b63"
                );

            }

        }
    );

}


// ==========================================================
// 15. COMMUNITY SEARCH ENGINE
// ==========================================================

function initializeSearch() {

    const input = document.getElementById(
        "feedSearch"
    );

    const container = document.getElementById(
        "postsContainer"
    );


    if (!input || !container) return;


    input.addEventListener(
        "input",
        () => {

            const searchTerm =
                input.value.toLowerCase().trim();


            const posts =
                container.querySelectorAll(
                    ".post-card"
                );


            posts.forEach(post => {

                const content =
                    post.textContent.toLowerCase();


                post.hidden =
                    !content.includes(searchTerm);

            });

        }
    );

}


// ==========================================================
// 16. NAVIGATION SYSTEM
// ==========================================================

function initializeNavigation() {

    const links = document.querySelectorAll(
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


// ==========================================================
// 17. AI COUNCIL RESULT RENDERING
// ==========================================================

function renderCouncilResults(
    data,
    output
) {

    output.replaceChildren();


    // SESSION TITLE

    const heading = createElement(
        "p",
        "eyebrow",
        "AI COUNCIL SESSION"
    );


    const topic = createElement(
        "p",
        "",
        "SUBJECT: " +
        String(
            data.topic || "general"
        ).toUpperCase()
    );


    const question = createElement(
        "p",
        "",
        data.question || ""
    );


    question.style.fontSize = "12px";

    question.style.lineHeight = "1.7";

    question.style.marginBottom = "15px";


    output.append(
        heading,
        topic,
        question
    );


    // COUNCIL MEMBERS

    const responseContainer = createElement(
        "div",
        "council-response"
    );


    const members = Array.isArray(data.members)
        ? data.members
        : [];


    members.forEach(member => {

        const card = createElement(
            "div",
            "council-member-response"
        );


        card.append(

            createElement(
                "h4",
                "",
                member.name || "Council Member"
            ),

            createElement(
                "p",
                "",
                member.role || "Member Perspective"
            ),

            createElement(
                "p",
                "",
                member.analysis || "No analysis available."
            )

        );


        responseContainer.appendChild(card);

    });


    // FINAL COUNCIL SUMMARY

    const summary = createElement(
        "div",
        "council-member-response"
    );


    summary.style.marginTop = "12px";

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
            data.summary || "No summary available."
        )

    );


    const notice = createElement(
        "p",
        "demo-notice",
        "DEMONSTRATION COUNCIL · REVIEW IMPORTANT DECISIONS"
    );


    output.append(
        responseContainer,
        summary,
        notice
    );

}


// ==========================================================
// 18. AI COUNCIL ENGINE
// ==========================================================

function initializeAICouncil() {

    const form = document.getElementById(
        "councilForm"
    );

    const input = document.getElementById(
        "councilQuestion"
    );

    const output = document.getElementById(
        "councilOutput"
    );


    if (!form || !input || !output) {

        console.warn(
            "AI Council elements not found."
        );

        return;

    }


    const button = form.querySelector(
        'button[type="submit"]'
    );


    form.addEventListener(
        "submit",
        async event => {

            event.preventDefault();


            const question = input.value.trim();


            if (question.length < 3) {

                showMessage(
                    form,
                    "Please enter a valid question.",
                    "#dc5b63"
                );

                return;

            }


            setButtonLoading(
                button,
                true,
                "Ask AI Council ✧"
            );


            // LOADING STATE

            output.replaceChildren();


            const loading = createElement(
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
                    "The Council is examining your question..."
                )

            );


            output.appendChild(loading);


            try {

                // SEND QUESTION TO PYTHON

                const result = await apiRequest(
                    "/api/council",
                    {

                        method: "POST",

                        body: JSON.stringify({

                            question: question

                        })

                    }
                );


                // DISPLAY COUNCIL RESULTS

                renderCouncilResults(
                    result,
                    output
                );


                input.value = "";


                console.log(
                    "AI COUNCIL RESPONSE RECEIVED."
                );


            }

            catch (error) {

                console.error(
                    "AI COUNCIL ERROR:",
                    error
                );


                output.replaceChildren();


                const errorBox = createElement(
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

            }

            finally {

                setButtonLoading(
                    button,
                    false,
                    "Ask AI Council ✧"
                );

            }

        }
    );

}


// ==========================================================
// 19. BACKEND CONNECTION MONITOR
// ==========================================================

async function checkBackendConnection() {

    try {

        const result = await apiRequest(
            "/api/health"
        );


        console.info(
            "BACKEND CONNECTION:",
            result.status
        );


        return true;

    }

    catch (error) {

        console.warn(
            "BACKEND CONNECTION UNAVAILABLE:",
            error.message
        );


        return false;

    }

}


// ==========================================================
// 20. FINAL APPLICATION STATUS
// ==========================================================

console.log("------------------------------------");

console.log("TESTIMONY VERSION 0.4.0");

console.log("BRAND: CONNECT BEYOND");

console.log("SPLASH SCREEN: INITIALIZED");

console.log("BACKGROUND PIANO: 30%");

console.log("AUTOMATIC AUDIO LOOP: ENABLED");

console.log("THEME: LIGHT / DARK");

console.log("COMMUNITY FEED: FASTAPI");

console.log("POST DATABASE: SQLITE");

console.log("AI COUNCIL: CONNECTED TO API");

console.log("------------------------------------");
// =====================================
// TESTIMONY AUTHENTICATION SYSTEM
// =====================================

(() => {
    const section = document.getElementById("authSection");

    if (!section) return;

    const loginForm = document.getElementById("loginForm");
    const registerForm = document.getElementById("registerForm");
    const accountPanel = document.getElementById("accountPanel");
    const authStatus = document.getElementById("authStatus");

    const showLogin = document.getElementById("showLogin");
    const showRegister = document.getElementById("showRegister");
    const logoutButton = document.getElementById("logoutButton");

    function showMessage(message) {
        authStatus.textContent = message;
    }

    async function authRequest(endpoint, method = "GET", body = null) {
        const options = {
            method,
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json"
            }
        };

        if (body !== null) {
            options.body = JSON.stringify(body);
        }

        const response = await fetch(endpoint, options);

        let data = {};
        try {
            data = await response.json();
        } catch {
            data = {};
        }

        if (!response.ok) {
            const message =
                typeof data.detail === "string"
                    ? data.detail
                    : "Request failed. Please check your information.";

            throw new Error(message);
        }

        return data;
    }

    function displayAccount(data) {
        const user = data.user || data.account || data;

        loginForm.hidden = true;
        registerForm.hidden = true;
        accountPanel.hidden = false;

        document.getElementById("accountName").textContent =
            user.display_name || user.name || user.email || "TESTIMONY User";

        showMessage("Welcome to TESTIMONY.");
    }

    function displayAuthenticationForms() {
        accountPanel.hidden = true;
        loginForm.hidden = false;
        registerForm.hidden = true;
    }

    showLogin.addEventListener("click", () => {
        loginForm.hidden = false;
        registerForm.hidden = true;
        accountPanel.hidden = true;
        showMessage("");
    });

    showRegister.addEventListener("click", () => {
        loginForm.hidden = true;
        registerForm.hidden = false;
        accountPanel.hidden = true;
        showMessage("");
    });

    // REGISTER
    registerForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const display_name =
            document.getElementById("registerName").value.trim();

        const email =
            document.getElementById("registerEmail").value.trim();

        const password =
            document.getElementById("registerPassword").value;

        try {
            showMessage("Creating your account...");

            await authRequest(
                "/api/auth/register",
                "POST",
                { display_name, email, password }
            );

            registerForm.reset();

            displayAuthenticationForms();

            showMessage("Account created. You can now login.");

        } catch (error) {
            showMessage(error.message);
        }
    });

    // LOGIN
    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const email =
            document.getElementById("loginEmail").value.trim();

        const password =
            document.getElementById("loginPassword").value;

        try {
            showMessage("Logging in...");

            const data = await authRequest(
                "/api/auth/login",
                "POST",
                { email, password }
            );

            loginForm.reset();
            displayAccount(data);

        } catch (error) {
            showMessage(error.message);
        }
    });

    // CHECK EXISTING SESSION
    async function checkCurrentSession() {
        try {
            const data = await authRequest("/api/auth/me");
            displayAccount(data);
        } catch {
            displayAuthenticationForms();
        }
    }

    // LOGOUT
    logoutButton.addEventListener("click", async () => {
        try {
            await authRequest("/api/auth/logout", "POST");

            displayAuthenticationForms();
            showMessage("You have logged out successfully.");

        } catch (error) {
            showMessage(error.message);
        }
    });

    checkCurrentSession();
})();

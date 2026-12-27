/* ==========================================================
   TESTIMONY — CONNECT BEYOND
   COMPLETE APPLICATION ENGINE
   Version: 0.6.0
   ========================================================== */

"use strict";

// ==========================================================
// 1. CONFIGURATION AND STATE
// ==========================================================

const CONFIG = {
    name: "TESTIMONY",
    version: "0.6.0",
    apiBase: "",
    postAuthor: "Community Member",
    maxPostLength: 2000,
    musicVolume: 0.30,
    splashDuration: 1900,
    themeStorageKey: "testimony-theme",
    profileStorageKey: "testimony-profile-v1",
    savedStorageKey: "testimony-saved-v1",
    maxAvatarFileBytes: 2 * 1024 * 1024,
    avatarMaxDimension: 320
};

let testimonyState = {
    currentUser: null,
    profile: {
        displayName: "",
        username: "",
        bio: "",
        avatarDataUrl: ""
    },
    posts: [],
    savedItems: [],
    authReady: false
};


// ==========================================================
// 2. APPLICATION STARTUP
// ==========================================================

function startTestimony() {
    if (window.__testimonyStarted) return;

    window.__testimonyStarted = true;

    console.log("================================");
    console.log("TESTIMONY INITIALIZING...");
    console.log("CONNECT BEYOND");
    console.log("================================");

    injectFeatureStyles();

    loadLocalProfile();
    loadLocalSavedItems();

    initializeTheme();
    initializeBackgroundMusic();
    initializeSplashScreen();
    initializeProfileAndSavedUI();
    initializeAuthentication();
    initializePosts();
    initializeLikes();
    initializeSaveActions();
    initializeSearch();
    initializeNavigation();
    initializeAICouncil();

    checkBackendConnection();

    console.log(`TESTIMONY ${CONFIG.version} READY.`);
}

if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        startTestimony,
        { once: true }
    );
} else {
    startTestimony();
}


// ==========================================================
// 3. THEME MANAGEMENT
// ==========================================================

function initializeTheme() {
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
        console.warn("Theme storage unavailable:", error);
    }

    applyTheme(savedTheme);

    const toggle = document.getElementById("themeToggle");

    if (!toggle || toggle.dataset.bound === "true") return;

    toggle.dataset.bound = "true";

    toggle.addEventListener("click", () => {
        const current =
            document.documentElement.dataset.theme;

        const next =
            current === "dark" ? "light" : "dark";

        applyTheme(next);

        try {
            localStorage.setItem(
                CONFIG.themeStorageKey,
                next
            );
        } catch (error) {
            console.warn(
                "Unable to save theme preference:",
                error
            );
        }
    });
}

function applyTheme(theme) {
    const selected =
        theme === "dark" ? "dark" : "light";

    document.documentElement.dataset.theme = selected;

    const icon = document.getElementById("themeIcon");
    const label = document.getElementById("themeLabel");
    const toggle = document.getElementById("themeToggle");

    const themeColor = document.querySelector(
        'meta[name="theme-color"]'
    );

    if (icon) {
        icon.textContent =
            selected === "dark" ? "☀" : "☾";
    }

    if (label) {
        label.textContent =
            selected === "dark" ? "Light mode" : "Dark mode";
    }

    if (toggle) {
        toggle.setAttribute(
            "aria-pressed",
            String(selected === "dark")
        );
    }

    if (themeColor) {
        themeColor.content =
            selected === "dark" ? "#0b1220" : "#f3f6fb";
    }
}


// ==========================================================
// 4. SPLASH SCREEN
// ==========================================================

function initializeSplashScreen() {
    const splash = document.getElementById("splashScreen");

    if (!splash) return;

    window.setTimeout(() => {

        splash.classList.add("splash-hidden");

        window.setTimeout(() => {

            if (splash.isConnected) {
                splash.remove();
            }

        }, 850);

    }, CONFIG.splashDuration);
}


// ==========================================================
// 5. BACKGROUND PIANO MUSIC
// ==========================================================

function initializeBackgroundMusic() {
    const audio = document.getElementById(
        "backgroundMusic"
    );

    const button = document.getElementById(
        "musicToggle"
    );

    if (
        !audio ||
        !button ||
        button.dataset.bound === "true"
    ) {
        return;
    }

    button.dataset.bound = "true";

    audio.volume = CONFIG.musicVolume;
    audio.loop = true;
    audio.preload = "auto";

    const updateButton = (playing) => {

        button.textContent = playing
            ? "♫ Music ON · 30%"
            : "♫ Enable Music · 30%";

        button.setAttribute(
            "aria-pressed",
            String(playing)
        );
    };

    async function playMusic() {
        try {
            audio.volume = CONFIG.musicVolume;

            await audio.play();

            updateButton(true);

            return true;

        } catch (error) {

            updateButton(false);

            console.info(
                "Music awaits user interaction:",
                error.message
            );

            return false;
        }
    }

    function pauseMusic() {
        audio.pause();
        updateButton(false);
    }

    button.addEventListener("click", async () => {

        if (audio.paused) {
            await playMusic();
        } else {
            pauseMusic();
        }

    });

    audio.addEventListener("play", () => {
        updateButton(true);
    });

    audio.addEventListener("pause", () => {
        updateButton(false);
    });

    audio.addEventListener("error", () => {

        updateButton(false);

        button.textContent = "Music unavailable";

        console.error(
            "TESTIMONY audio could not be loaded."
        );
    });

    updateButton(false);

    // Browser may block autoplay until interaction.
    playMusic();
}


// ==========================================================
// 6. GENERAL HELPERS AND API CLIENT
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
        element.textContent = String(text);
    }

    return element;
}

function showMessage(
    container,
    message,
    color = "var(--success, #16845b)"
) {
    if (!container) return;

    let notice = container.querySelector(
        ":scope > .app-feedback"
    );

    if (!notice) {
        notice = createElement("p", "app-feedback");

        notice.setAttribute("aria-live", "polite");

        container.appendChild(notice);
    }

    notice.textContent = String(message);
    notice.style.color = color;
}

function setButtonLoading(
    button,
    loading,
    normalText
) {
    if (!button) return;

    button.disabled = loading;

    button.textContent = loading
        ? "Please wait..."
        : normalText;
}

function formatPostDate(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Recently shared";
    }

    return "Posted " + date.toLocaleString();
}

async function apiRequest(endpoint, options = {}) {

    const headers = {
        Accept: "application/json",

        ...(options.body
            ? { "Content-Type": "application/json" }
            : {}),

        ...(options.headers || {})
    };

    let response;

    try {

        response = await fetch(
            CONFIG.apiBase + endpoint,
            {
                ...options,
                headers,
                credentials: "same-origin"
            }
        );

    } catch (error) {

        throw new Error(
            "Cannot reach TESTIMONY server. Check your internet connection or server status."
        );
    }

    const contentType =
        response.headers.get("content-type") || "";

    let data;

    if (contentType.includes("application/json")) {
        try {
            data = await response.json();
        } catch {
            data = {};
        }
    } else {
        data = await response.text();
    }

    if (!response.ok) {

        let message = "Server request failed.";

        if (
            typeof data === "string" &&
            data.trim()
        ) {
            message = data.trim().slice(0, 300);

        } else if (
            data &&
            typeof data === "object"
        ) {

            const detail =
                data.detail ||
                data.message ||
                data.error;

            if (typeof detail === "string") {
                message = detail;

            } else if (Array.isArray(detail)) {
                message = detail
                    .map(item => item.msg || JSON.stringify(item))
                    .join("; ");
            }
        }

        throw new Error(
            `HTTP ${response.status}: ${message}`
        );
    }

    return data;
}

function safeText(value, fallback = "") {
    return (
        typeof value === "string" &&
        value.trim()
    )
        ? value.trim()
        : fallback;
}

function safeMediaUrl(value) {
    if (
        typeof value !== "string" ||
        !value.trim()
    ) {
        return "";
    }

    try {
        const url = new URL(
            value,
            window.location.origin
        );

        if (
            url.protocol !== "https:" &&
            url.protocol !== "http:"
        ) {
            return "";
        }

        return url.href;

    } catch {
        return "";
    }
}


// ==========================================================
// 7. AUTHENTICATION SYSTEM
// REGISTER / LOGIN / SESSION / LOGOUT
// ==========================================================

function initializeAuthentication() {

    const section = document.getElementById(
        "authSection"
    );

    if (!section) {
        console.info(
            "Authentication form not present in this index.html."
        );

        testimonyState.authReady = true;

        return;
    }

    const loginForm = document.getElementById("loginForm");
    const registerForm = document.getElementById("registerForm");
    const accountPanel = document.getElementById("accountPanel");

    const status = document.getElementById("authStatus");

    const showLogin = document.getElementById("showLogin");
    const showRegister = document.getElementById("showRegister");

    const logoutButton = document.getElementById("logoutButton");

    if (
        !loginForm ||
        !registerForm ||
        !accountPanel ||
        !status
    ) {
        console.warn(
            "Authentication section exists, but some expected form IDs are missing."
        );

        return;
    }

    const setStatus = (message, isError = false) => {

        status.textContent = message;

        status.style.color = isError
            ? "#c43d4b"
            : "var(--success, #16845b)";
    };

    function showForms(mode = "login") {

        accountPanel.hidden = true;

        loginForm.hidden = mode !== "login";

        registerForm.hidden = mode !== "register";
    }

    function displayAccount(data) {

        const user =
            data?.user ||
            data?.account ||
            data ||
            {};

        testimonyState.currentUser = user;

        testimonyState.profile.displayName =
            safeText(
                user.display_name || user.name,
                testimonyState.profile.displayName
            );

        testimonyState.profile.username =
            safeText(
                user.username,
                testimonyState.profile.username
            );

        if (user.bio) {
            testimonyState.profile.bio = user.bio;
        }

        saveLocalProfile();

        loginForm.hidden = true;
        registerForm.hidden = true;
        accountPanel.hidden = false;

        const accountName = document.getElementById(
            "accountName"
        );

        if (accountName) {
            accountName.textContent =
                testimonyState.profile.displayName ||
                user.email ||
                "TESTIMONY User";
        }

        setStatus("Welcome to TESTIMONY.");

        refreshProfileUI();
    }

    if (
        showLogin &&
        showLogin.dataset.bound !== "true"
    ) {
        showLogin.dataset.bound = "true";

        showLogin.addEventListener("click", () => {
            showForms("login");
            setStatus("");
        });
    }

    if (
        showRegister &&
        showRegister.dataset.bound !== "true"
    ) {
        showRegister.dataset.bound = "true";

        showRegister.addEventListener("click", () => {
            showForms("register");
            setStatus("");
        });
    }

    // REGISTER

    if (registerForm.dataset.bound !== "true") {

        registerForm.dataset.bound = "true";

        registerForm.addEventListener(
            "submit",
            async event => {

                event.preventDefault();

                const display_name =
                    document.getElementById(
                        "registerName"
                    )?.value.trim() || "";

                const email =
                    document.getElementById(
                        "registerEmail"
                    )?.value.trim() || "";

                const password =
                    document.getElementById(
                        "registerPassword"
                    )?.value || "";

                if (
                    !display_name ||
                    !email ||
                    password.length < 8
                ) {
                    setStatus(
                        "Enter your name, a valid email and a password of at least 8 characters.",
                        true
                    );

                    return;
                }

                const button = registerForm.querySelector(
                    'button[type="submit"]'
                );

                setButtonLoading(
                    button,
                    true,
                    "Create Account"
                );

                try {

                    await apiRequest(
                        "/api/auth/register",
                        {
                            method: "POST",
                            body: JSON.stringify({
                                display_name,
                                email,
                                password
                            })
                        }
                    );

                    registerForm.reset();

                    showForms("login");

                    setStatus(
                        "Account created. Please login."
                    );

                } catch (error) {

                    setStatus(error.message, true);

                    console.error(
                        "Registration failed:",
                        error
                    );

                } finally {

                    setButtonLoading(
                        button,
                        false,
                        "Create Account"
                    );
                }
            }
        );
    }

    // LOGIN

    if (loginForm.dataset.bound !== "true") {

        loginForm.dataset.bound = "true";

        loginForm.addEventListener(
            "submit",
            async event => {

                event.preventDefault();

                const email =
                    document.getElementById(
                        "loginEmail"
                    )?.value.trim() || "";

                const password =
                    document.getElementById(
                        "loginPassword"
                    )?.value || "";

                const button = loginForm.querySelector(
                    'button[type="submit"]'
                );

                setButtonLoading(
                    button,
                    true,
                    "Login"
                );

                setStatus("Logging in...");

                try {

                    const data = await apiRequest(
                        "/api/auth/login",
                        {
                            method: "POST",
                            body: JSON.stringify({
                                email,
                                password
                            })
                        }
                    );

                    loginForm.reset();

                    displayAccount(data);

                } catch (error) {

                    setStatus(error.message, true);

                    console.error(
                        "Login failed:",
                        error
                    );

                } finally {

                    setButtonLoading(
                        button,
                        false,
                        "Login"
                    );
                }
            }
        );
    }

    // LOGOUT

    if (
        logoutButton &&
        logoutButton.dataset.bound !== "true"
    ) {

        logoutButton.dataset.bound = "true";

        logoutButton.addEventListener(
            "click",
            async () => {

                logoutButton.disabled = true;

                try {

                    await apiRequest(
                        "/api/auth/logout",
                        {
                            method: "POST"
                        }
                    );

                    testimonyState.currentUser = null;

                    showForms("login");

                    setStatus(
                        "You have logged out successfully."
                    );

                } catch (error) {

                    setStatus(error.message, true);

                } finally {

                    logoutButton.disabled = false;
                }
            }
        );
    }

    // CHECK EXISTING SESSION

    async function checkCurrentSession() {

        try {

            const data = await apiRequest(
                "/api/auth/me"
            );

            displayAccount(data);

        } catch (error) {

            testimonyState.currentUser = null;

            showForms("login");

            if (
                !String(error.message).includes("HTTP 401") &&
                !String(error.message).includes("HTTP 403")
            ) {
                setStatus(error.message, true);

                console.warn(
                    "Session check failed:",
                    error
                );
            }

        } finally {

            testimonyState.authReady = true;

            refreshProfileUI();
        }
    }

    checkCurrentSession();
}


// ==========================================================
// 8. LOCAL PROFILE AND SAVED ITEM STORAGE
// ==========================================================

function loadLocalProfile() {

    try {

        const saved = JSON.parse(
            localStorage.getItem(
                CONFIG.profileStorageKey
            ) || "{}"
        );

        if (
            saved &&
            typeof saved === "object"
        ) {

            testimonyState.profile = {

                displayName: safeText(
                    saved.displayName,
                    ""
                ),

                username: safeText(
                    saved.username,
                    ""
                ),

                bio: safeText(
                    saved.bio,
                    ""
                ),

                avatarDataUrl: safeText(
                    saved.avatarDataUrl,
                    ""
                )
            };
        }

    } catch (error) {

        console.warn(
            "Could not read local profile:",
            error
        );
    }
}

function saveLocalProfile() {

    try {

        localStorage.setItem(
            CONFIG.profileStorageKey,
            JSON.stringify(testimonyState.profile)
        );

        return true;

    } catch (error) {

        console.warn(
            "Could not save profile in this browser:",
            error
        );

        return false;
    }
}

function loadLocalSavedItems() {

    try {

        const saved = JSON.parse(
            localStorage.getItem(
                CONFIG.savedStorageKey
            ) || "[]"
        );

        testimonyState.savedItems =
            Array.isArray(saved) ? saved : [];

    } catch (error) {

        testimonyState.savedItems = [];

        console.warn(
            "Could not read saved posts:",
            error
        );
    }
}

function persistSavedItems() {

    try {

        localStorage.setItem(
            CONFIG.savedStorageKey,
            JSON.stringify(testimonyState.savedItems)
        );

        return true;

    } catch (error) {

        console.warn(
            "Could not save saved-items list:",
            error
        );

        return false;
    }
}

function updateProfileFromForm(form) {

    const displayName =
        form.querySelector(
            "#profileDisplayName"
        )?.value.trim() || "";

    const username =
        form.querySelector(
            "#profileUsername"
        )?.value.trim().replace(/^@/, "") || "";

    const bio =
        form.querySelector(
            "#profileBio"
        )?.value.trim() || "";

    if (!displayName) {
        throw new Error(
            "Display name cannot be empty."
        );
    }

    if (bio.length > 180) {
        throw new Error(
            "Bio must be 180 characters or fewer."
        );
    }

    testimonyState.profile.displayName = displayName;
    testimonyState.profile.username = username;
    testimonyState.profile.bio = bio;

    if (!saveLocalProfile()) {
        throw new Error(
            "Browser storage is full. Try a smaller profile picture."
        );
    }

    return true;
}


// ==========================================================
// 9. PROFILE AND SAVED CONTENT INTERFACE
// ==========================================================

function injectFeatureStyles() {

    if (
        document.getElementById(
            "testimonyFeatureStyles"
        )
    ) {
        return;
    }

    const style = createElement("style");

    style.id = "testimonyFeatureStyles";

    style.textContent = `

      .tb-account-tools{
        display:flex;
        gap:9px;
        flex-wrap:wrap;
        margin:14px 0
      }

      .tb-tool-btn,
      .tb-action-btn{
        border:1px solid var(--border,#dbe2ec);
        border-radius:10px;
        padding:9px 13px;
        background:var(--card-bg,#fff);
        color:var(--text-color,inherit);
        cursor:pointer;
        font:inherit
      }

      .tb-tool-btn[aria-pressed="true"],
      .tb-action-btn.is-saved{
        background:var(--accent-soft,#eaf1ff);
        border-color:var(--accent,#3975d7)
      }

      .tb-feature-panel{
        background:var(--card-bg,#fff);
        color:var(--text-color,inherit);
        border:1px solid var(--border,#dbe2ec);
        border-radius:16px;
        padding:18px;
        margin:12px 0 20px;
        box-shadow:0 8px 24px rgba(20,35,60,.06)
      }

      .tb-feature-panel[hidden]{
        display:none!important
      }

      .tb-panel-head{
        display:flex;
        align-items:center;
        justify-content:space-between;
        gap:12px;
        margin-bottom:14px
      }

      .tb-profile-top{
        display:flex;
        align-items:center;
        gap:16px;
        flex-wrap:wrap
      }

      .tb-avatar{
        width:86px;
        height:86px;
        border-radius:50%;
        object-fit:cover;
        background:var(--accent-soft,#eaf1ff);
        border:2px solid var(--border,#dbe2ec);
        display:grid;
        place-items:center;
        color:var(--accent,#3975d7);
        font-size:30px;
        font-weight:700;
        overflow:hidden
      }

      .tb-avatar img{
        width:100%;
        height:100%;
        object-fit:cover
      }

      .tb-profile-form{
        display:grid;
        gap:11px;
        margin-top:16px
      }

      .tb-profile-form input,
      .tb-profile-form textarea{
        width:100%;
        box-sizing:border-box;
        border:1px solid var(--border,#dbe2ec);
        border-radius:9px;
        padding:11px;
        background:var(--input-bg,transparent);
        color:inherit;
        font:inherit
      }

      .tb-profile-form textarea{
        min-height:86px;
        resize:vertical
      }

      .tb-profile-form button,
      .tb-primary-btn{
        border:0;
        border-radius:9px;
        padding:11px 15px;
        background:var(--accent,#2469ce);
        color:white;
        cursor:pointer;
        font:inherit;
        font-weight:600
      }

      .tb-muted{
        color:var(--muted,#748096);
        font-size:.9rem
      }

      .tb-saved-tabs{
        display:flex;
        gap:8px;
        flex-wrap:wrap;
        margin:10px 0 14px
      }

      .tb-saved-list{
        display:grid;
        gap:10px
      }

      .tb-saved-item{
        border:1px solid var(--border,#dbe2ec);
        border-radius:11px;
        padding:12px;
        display:flex;
        justify-content:space-between;
        gap:12px;
        align-items:center
      }

      .tb-saved-item p{
        margin:5px 0 0;
        white-space:pre-wrap;
        overflow-wrap:anywhere
      }

      .tb-empty{
        padding:22px;
        text-align:center;
        color:var(--muted,#748096);
        border:1px dashed var(--border,#dbe2ec);
        border-radius:12px
      }

      .post-actions{
        display:flex;
        gap:8px;
        align-items:center;
        flex-wrap:wrap
      }

      .tb-action-btn{
        font-size:.9rem
      }

      .tb-feature-feedback{
        margin:8px 0;
        color:var(--success,#16845b)
      }

      @media(max-width:600px){
        .tb-feature-panel{padding:14px}
        .tb-saved-item{
          align-items:flex-start;
          flex-direction:column
        }
      }
    `;

    document.head.appendChild(style);
}


// ==========================================================
// 10. PROFILE AND SAVED POSTS / REELS
// ==========================================================

function initializeProfileAndSavedUI() {

    const postsContainer = document.getElementById(
        "postsContainer"
    );

    if (
        !postsContainer ||
        document.getElementById(
            "testimonyAccountTools"
        )
    ) {
        return;
    }

    const tools = createElement(
        "div",
        "tb-account-tools"
    );

    tools.id = "testimonyAccountTools";

    const profileButton = createElement(
        "button",
        "tb-tool-btn",
        "👤 My Profile"
    );

    profileButton.type = "button";

    profileButton.setAttribute(
        "aria-pressed",
        "false"
    );

    const savedButton = createElement(
        "button",
        "tb-tool-btn",
        "🔖 Saved Posts & Reels"
    );

    savedButton.type = "button";

    savedButton.setAttribute(
        "aria-pressed",
        "false"
    );

    tools.append(profileButton, savedButton);

    const profilePanel = createElement(
        "section",
        "tb-feature-panel"
    );

    profilePanel.id = "testimonyProfilePanel";

    profilePanel.hidden = true;

    const savedPanel = createElement(
        "section",
        "tb-feature-panel"
    );

    savedPanel.id = "testimonySavedPanel";

    savedPanel.hidden = true;

    postsContainer.parentElement.insertBefore(
        tools,
        postsContainer
    );

    postsContainer.parentElement.insertBefore(
        profilePanel,
        postsContainer
    );

    postsContainer.parentElement.insertBefore(
        savedPanel,
        postsContainer
    );

    renderProfilePanel(profilePanel);

    renderSavedPanel(savedPanel, "all");

    profileButton.addEventListener("click", () => {

        const opening = profilePanel.hidden;

        profilePanel.hidden = !opening;

        savedPanel.hidden = true;

        profileButton.setAttribute(
            "aria-pressed",
            String(opening)
        );

        savedButton.setAttribute(
            "aria-pressed",
            "false"
        );

        if (opening) {
            profilePanel.scrollIntoView({
                behavior: "smooth",
                block: "nearest"
            });
        }
    });

    savedButton.addEventListener("click", () => {

        const opening = savedPanel.hidden;

        savedPanel.hidden = !opening;

        profilePanel.hidden = true;

        savedButton.setAttribute(
            "aria-pressed",
            String(opening)
        );

        profileButton.setAttribute(
            "aria-pressed",
            "false"
        );

        if (opening) {
            savedPanel.scrollIntoView({
                behavior: "smooth",
                block: "nearest"
            });
        }
    });
}


// ==========================================================
// 11. PROFILE EDITOR
// ==========================================================

function renderProfilePanel(panel) {

    if (!panel) return;

    panel.replaceChildren();

    const head = createElement(
        "div",
        "tb-panel-head"
    );

    head.append(
        createElement(
            "h3",
            "",
            "Your TESTIMONY Profile"
        )
    );

    const status = createElement(
        "span",
        "tb-muted",
        testimonyState.currentUser
            ? "Signed in"
            : "Local profile"
    );

    head.appendChild(status);

    const top = createElement(
        "div",
        "tb-profile-top"
    );

    const avatar = createElement(
        "div",
        "tb-avatar"
    );

    renderAvatar(avatar);

    const identity = createElement("div");

    identity.append(

        createElement(
            "h3",
            "",
            testimonyState.profile.displayName ||
            "Your display name"
        ),

        createElement(
            "p",
            "tb-muted",
            testimonyState.profile.username
                ? `@${testimonyState.profile.username}`
                : "Add a username"
        ),

        createElement(
            "p",
            "",
            testimonyState.profile.bio ||
            "Your bio will appear here."
        )

    );

    top.append(avatar, identity);

    const form = createElement(
        "form",
        "tb-profile-form"
    );

    form.innerHTML = `
      <label>
        Profile picture
        <input
          id="profilePictureInput"
          type="file"
          accept="image/png,image/jpeg,image/webp"
        >
      </label>

      <span class="tb-muted">
        Choose a JPG, PNG or WebP image (maximum 2 MB).
        The image is resized before being saved in this browser.
      </span>

      <label>
        Display name
        <input
          id="profileDisplayName"
          type="text"
          maxlength="60"
          required
        >
      </label>

      <label>
        Username
        <input
          id="profileUsername"
          type="text"
          maxlength="30"
          placeholder="yourusername"
        >
      </label>

      <label>
        Bio
        <textarea
          id="profileBio"
          maxlength="180"
          placeholder="Tell the community a little about yourself (180 characters maximum)."
        ></textarea>
      </label>

      <button class="tb-primary-btn" type="submit">
        Save Profile
      </button>

      <p class="tb-muted">
        Profile details and picture are currently saved on this browser.
        They are not yet synced to other devices.
      </p>
    `;

    form.querySelector(
        "#profileDisplayName"
    ).value = testimonyState.profile.displayName;

    form.querySelector(
        "#profileUsername"
    ).value = testimonyState.profile.username;

    form.querySelector(
        "#profileBio"
    ).value = testimonyState.profile.bio;

    const feedback = createElement(
        "p",
        "tb-feature-feedback"
    );

    feedback.setAttribute("aria-live", "polite");

    const pictureInput = form.querySelector(
        "#profilePictureInput"
    );

    pictureInput.addEventListener("change", async () => {

        const file = pictureInput.files?.[0];

        if (!file) return;

        if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {

            feedback.textContent =
                "Please choose a JPG, PNG or WebP image.";

            pictureInput.value = "";

            return;
        }

        if (file.size > CONFIG.maxAvatarFileBytes) {

            feedback.textContent =
                "That image is larger than 2 MB. Choose a smaller image.";

            pictureInput.value = "";

            return;
        }

        try {

            testimonyState.profile.avatarDataUrl =
                await resizeImageFile(file);

            saveLocalProfile();

            renderAvatar(avatar);

            feedback.textContent =
                "Profile picture preview updated. Press Save Profile to save your details.";

        } catch (error) {

            feedback.textContent = error.message;
        }
    });

    form.addEventListener("submit", event => {

        event.preventDefault();

        try {

            updateProfileFromForm(form);

            renderProfilePanel(panel);

            const savedNotice = panel.querySelector(
                ".tb-feature-feedback"
            );

            if (savedNotice) {
                savedNotice.textContent =
                    "Profile saved in this browser.";
            }

            const accountName = document.getElementById(
                "accountName"
            );

            if (accountName) {
                accountName.textContent =
                    testimonyState.profile.displayName;
            }

        } catch (error) {

            feedback.textContent = error.message;
        }
    });

    panel.append(
        head,
        top,
        form,
        feedback
    );
}


// ==========================================================
// 12. PROFILE AVATAR
// ==========================================================

function renderAvatar(container) {

    container.replaceChildren();

    if (testimonyState.profile.avatarDataUrl) {

        const img = document.createElement("img");

        img.src = testimonyState.profile.avatarDataUrl;

        img.alt = "Profile picture";

        container.appendChild(img);

    } else {

        const initial = (
            testimonyState.profile.displayName || "T"
        ).charAt(0).toUpperCase();

        container.textContent = initial;
    }
}

function refreshProfileUI() {

    const panel = document.getElementById(
        "testimonyProfilePanel"
    );

    if (panel) {
        renderProfilePanel(panel);
    }

    const accountName = document.getElementById(
        "accountName"
    );

    if (
        accountName &&
        testimonyState.profile.displayName
    ) {
        accountName.textContent =
            testimonyState.profile.displayName;
    }
}

function resizeImageFile(file) {

    return new Promise((resolve, reject) => {

        const reader = new FileReader();

        reader.onerror = () => {
            reject(
                new Error("Could not read the selected image.")
            );
        };

        reader.onload = () => {

            const image = new Image();

            image.onerror = () => {
                reject(
                    new Error("The selected image could not be opened.")
                );
            };

            image.onload = () => {

                const scale = Math.min(
                    1,
                    CONFIG.avatarMaxDimension /
                    Math.max(image.width, image.height)
                );

                const canvas = document.createElement("canvas");

                canvas.width = Math.max(
                    1,
                    Math.round(image.width * scale)
                );

                canvas.height = Math.max(
                    1,
                    Math.round(image.height * scale)
                );

                const context = canvas.getContext("2d");

                if (!context) {
                    return reject(
                        new Error(
                            "Image processing is unavailable in this browser."
                        )
                    );
                }

                context.drawImage(
                    image,
                    0,
                    0,
                    canvas.width,
                    canvas.height
                );

                resolve(
                    canvas.toDataURL("image/jpeg", 0.78)
                );
            };

            image.src = String(reader.result);
        };

        reader.readAsDataURL(file);
    });
}


// ==========================================================
// 13. SAVED POSTS AND REELS
// ==========================================================

function isReelItem(item) {

    const type = String(
        item?.type ||
        item?.media_type ||
        item?.content_type ||
        ""
    ).toLowerCase();

    return (
        type === "reel" ||
        type === "video" ||
        Boolean(item?.video_url || item?.media_url)
    );
}

function renderSavedPanel(panel, filter = "all") {

    if (!panel) return;

    panel.replaceChildren();

    const head = createElement(
        "div",
        "tb-panel-head"
    );

    head.append(
        createElement(
            "h3",
            "",
            "Saved for Later"
        )
    );

    const close = createElement(
        "button",
        "tb-tool-btn",
        "Close"
    );

    close.type = "button";

    close.addEventListener("click", () => {

        panel.hidden = true;

        document.querySelector(
            '#testimonyAccountTools button:nth-child(2)'
        )?.setAttribute(
            "aria-pressed",
            "false"
        );
    });

    head.appendChild(close);

    const tabs = createElement(
        "div",
        "tb-saved-tabs"
    );

    const filters = [
        ["all", "All Saved"],
        ["post", "Saved Posts"],
        ["reel", "Saved Reels"]
    ];

    filters.forEach(([key, label]) => {

        const button = createElement(
            "button",
            "tb-tool-btn",
            label
        );

        button.type = "button";

        button.setAttribute(
            "aria-pressed",
            String(filter === key)
        );

        button.addEventListener("click", () => {
            renderSavedPanel(panel, key);
        });

        tabs.appendChild(button);
    });

    const list = createElement(
        "div",
        "tb-saved-list"
    );

    const items = testimonyState.savedItems.filter(
        item => {

            if (filter === "post") {
                return !isReelItem(item);
            }

            if (filter === "reel") {
                return isReelItem(item);
            }

            return true;
        }
    );

    if (!items.length) {

        const message =
            filter === "reel"
                ? "No saved reels yet. Reels or video posts you save will appear here."
                : filter === "post"
                    ? "No saved posts yet. Use the Save button on a community post."
                    : "Nothing saved yet. Save posts and reels to find them here.";

        list.appendChild(
            createElement(
                "div",
                "tb-empty",
                message
            )
        );

    } else {

        items.forEach(item => {

            const row = createElement(
                "article",
                "tb-saved-item"
            );

            const details = createElement("div");

            const title = isReelItem(item)
                ? "Saved Reel"
                : "Saved Post";

            details.append(

                createElement(
                    "strong",
                    "",
                    title
                ),

                createElement(
                    "p",
                    "",
                    safeText(item.content, "Media content")
                ),

                createElement(
                    "span",
                    "tb-muted",
                    item.savedAt
                        ? `Saved ${formatPostDate(item.savedAt)}`
                        : "Saved"
                )

            );

            const remove = createElement(
                "button",
                "tb-tool-btn",
                "Remove"
            );

            remove.type = "button";

            remove.addEventListener("click", () => {

                testimonyState.savedItems =
                    testimonyState.savedItems.filter(
                        saved =>
                            String(saved.id) !== String(item.id)
                    );

                persistSavedItems();

                renderSavedPanel(panel, filter);

                updateSaveButtons(item.id, false);
            });

            row.append(details, remove);

            list.appendChild(row);
        });
    }

    panel.append(head, tabs, list);
}

function savePostLocally(post) {

    const id = String(post.id);

    const exists = testimonyState.savedItems.some(
        item => String(item.id) === id
    );

    if (exists) return false;

    testimonyState.savedItems.unshift({

        id,

        author: safeText(
            post.author,
            CONFIG.postAuthor
        ),

        content: safeText(post.content, ""),

        type:
            post.type ||
            post.media_type ||
            (
                post.video_url || post.media_url
                    ? "reel"
                    : "post"
            ),

        video_url:
            post.video_url ||
            post.media_url ||
            "",

        savedAt: new Date().toISOString()
    });

    persistSavedItems();

    return true;
}

function removeSavedPost(id) {

    testimonyState.savedItems =
        testimonyState.savedItems.filter(
            item => String(item.id) !== String(id)
        );

    persistSavedItems();
}

function updateSaveButtons(postId, saved) {

    document.querySelectorAll(
        ".save-post-button"
    ).forEach(button => {

        if (
            String(button.dataset.postId) !== String(postId)
        ) {
            return;
        }

        button.classList.toggle(
            "is-saved",
            saved
        );

        button.textContent = saved
            ? "🔖 Saved"
            : "🔖 Save";

        button.setAttribute(
            "aria-pressed",
            String(saved)
        );
    });
}

function initializeSaveActions() {

    const container = document.getElementById(
        "postsContainer"
    );

    if (
        !container ||
        container.dataset.saveBound === "true"
    ) {
        return;
    }

    container.dataset.saveBound = "true";

    container.addEventListener("click", event => {

        const button = event.target.closest(
            ".save-post-button"
        );

        if (!button) return;

        const postId = button.dataset.postId;

        const post = testimonyState.posts.find(
            item => String(item.id) === String(postId)
        );

        if (!post) return;

        const existing = testimonyState.savedItems.some(
            item => String(item.id) === String(postId)
        );

        if (existing) {

            removeSavedPost(postId);

            updateSaveButtons(postId, false);

        } else {

            savePostLocally(post);

            updateSaveButtons(postId, true);
        }

        const panel = document.getElementById(
            "testimonySavedPanel"
        );

        if (panel && !panel.hidden) {
            renderSavedPanel(panel, "all");
        }
    });
}


// ==========================================================
// 14. COMMUNITY POST CARD
// ==========================================================

function createPostCard(post) {

    const article = createElement(
        "article",
        "post-card"
    );

    article.dataset.postId = String(post.id);

    const header = createElement(
        "div",
        "post-header"
    );

    const avatar = createElement(
        "div",
        "avatar",
        "T"
    );

    const authorInfo = createElement(
        "div",
        "author-info"
    );

    const author = createElement(
        "h3",
        "",
        safeText(post.author, CONFIG.postAuthor)
    );

    const date = createElement(
        "span",
        "",
        formatPostDate(post.created_at)
    );

    authorInfo.append(author, date);

    header.append(avatar, authorInfo);

    const contentArea = createElement(
        "div",
        "post-content"
    );

    contentArea.appendChild(
        createElement(
            "p",
            "",
            safeText(post.content, "")
        )
    );

    // Video / Reel content

    const videoUrl = safeMediaUrl(
        post.video_url ||
        (
            isReelItem(post)
                ? post.media_url
                : ""
        )
    );

    if (videoUrl) {

        const video = document.createElement("video");

        video.src = videoUrl;

        video.controls = true;

        video.playsInline = true;

        video.preload = "metadata";

        video.className = "post-video";

        video.style.maxWidth = "100%";

        video.style.borderRadius = "12px";

        contentArea.appendChild(video);
    }

    const actions = createElement(
        "div",
        "post-actions"
    );

    // LIKE BUTTON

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

    // SAVE BUTTON

    const saved = testimonyState.savedItems.some(
        item => String(item.id) === String(post.id)
    );

    const saveButton = createElement(
        "button",
        `tb-action-btn save-post-button${saved ? " is-saved" : ""}`,
        saved ? "🔖 Saved" : "🔖 Save"
    );

    saveButton.type = "button";

    saveButton.dataset.postId = String(post.id);

    saveButton.setAttribute(
        "aria-pressed",
        String(saved)
    );

    const category = createElement(
        "span",
        "",
        isReelItem(post)
            ? "Reel"
            : "Community Story"
    );

    actions.append(
        likeButton,
        saveButton,
        category
    );

    article.append(
        header,
        contentArea,
        actions
    );

    return article;
}


// ==========================================================
// 15. EMPTY FEED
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
// 16. LOAD POSTS FROM FASTAPI
// ==========================================================

async function loadPosts(container) {

    container.replaceChildren(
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

        testimonyState.posts = posts;

        if (!posts.length) {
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
            "Post loading failed:",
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
// 17. POST MANAGEMENT
// ==========================================================

function initializePosts() {

    const form = document.getElementById("postForm");

    const input = document.getElementById("postText");

    const container = document.getElementById(
        "postsContainer"
    );

    if (
        !form ||
        !input ||
        !container ||
        form.dataset.bound === "true"
    ) {
        return;
    }

    form.dataset.bound = "true";

    loadPosts(container);

    form.addEventListener("submit", async event => {

        event.preventDefault();

        const content = input.value.trim();

        if (!content) {
            return showMessage(
                form,
                "Please write your story first.",
                "#dc5b63"
            );
        }

        if (content.length > CONFIG.maxPostLength) {
            return showMessage(
                form,
                "Your story exceeds the allowed length.",
                "#dc5b63"
            );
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

            const author =
                testimonyState.profile.displayName ||
                testimonyState.currentUser?.display_name ||
                CONFIG.postAuthor;

            const result = await apiRequest(
                "/api/posts",
                {
                    method: "POST",
                    body: JSON.stringify({
                        author,
                        content
                    })
                }
            );

            const newPost = result.post;

            if (!newPost) {
                throw new Error(
                    "Server did not return the published post."
                );
            }

            testimonyState.posts.unshift(newPost);

            if (container.querySelector(".empty-feed")) {
                container.replaceChildren();
            }

            container.prepend(
                createPostCard(newPost)
            );

            input.value = "";

            showMessage(
                form,
                "Your story has been published successfully."
            );

        } catch (error) {

            console.error("Post error:", error);

            showMessage(
                form,
                "Publishing failed: " + error.message,
                "#dc5b63"
            );

        } finally {

            setButtonLoading(
                button,
                false,
                "Publish Story →"
            );
        }
    });
}


// ==========================================================
// 18. LIKE SYSTEM
// ==========================================================

function initializeLikes() {

    const container = document.getElementById(
        "postsContainer"
    );

    if (
        !container ||
        container.dataset.likeBound === "true"
    ) {
        return;
    }

    container.dataset.likeBound = "true";

    container.addEventListener("click", async event => {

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

        const postCard = button.closest(".post-card");

        const postId = postCard?.dataset.postId;

        if (!postId) return;

        button.disabled = true;

        try {

            const result = await apiRequest(
                `/api/posts/${encodeURIComponent(postId)}/like`,
                {
                    method: "POST"
                }
            );

            const count = button.querySelector(
                ".like-count"
            );

            if (count && result.post) {
                count.textContent =
                    String(result.post.likes);
            }

            button.querySelector(
                ".like-icon"
            ).textContent = "♥";

            button.dataset.liked = "true";

            button.classList.add("liked");

        } catch (error) {

            button.disabled = false;

            showMessage(
                container,
                "Unable to save like: " + error.message,
                "#dc5b63"
            );
        }
    });
}


// ==========================================================
// 19. COMMUNITY SEARCH
// ==========================================================

function initializeSearch() {

    const input = document.getElementById(
        "feedSearch"
    );

    const container = document.getElementById(
        "postsContainer"
    );

    if (
        !input ||
        !container ||
        input.dataset.bound === "true"
    ) {
        return;
    }

    input.dataset.bound = "true";

    input.addEventListener("input", () => {

        const term = input.value.toLowerCase().trim();

        container.querySelectorAll(
            ".post-card"
        ).forEach(post => {

            post.hidden =
                !post.textContent.toLowerCase().includes(term);

        });
    });
}


// ==========================================================
// 20. NAVIGATION
// ==========================================================

function initializeNavigation() {

    const links = document.querySelectorAll(
        ".nav-link"
    );

    links.forEach(link => {

        if (link.dataset.bound === "true") return;

        link.dataset.bound = "true";

        link.addEventListener("click", () => {

            links.forEach(item => {
                item.classList.remove("active");
            });

            link.classList.add("active");
        });
    });
}


// ==========================================================
// 21. AI COUNCIL RESULTS
// ==========================================================

function renderCouncilResults(data, output) {

    output.replaceChildren();

    const heading = createElement(
        "p",
        "eyebrow",
        "AI COUNCIL SESSION"
    );

    const topic = createElement(
        "p",
        "",
        "SUBJECT: " +
        safeText(data.topic, "general").toUpperCase()
    );

    const question = createElement(
        "p",
        "",
        safeText(data.question, "")
    );

    question.style.fontSize = "12px";
    question.style.lineHeight = "1.7";
    question.style.marginBottom = "15px";

    output.append(
        heading,
        topic,
        question
    );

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
                safeText(
                    member.name,
                    "Council Member"
                )
            ),

            createElement(
                "p",
                "",
                safeText(
                    member.role,
                    "Member Perspective"
                )
            ),

            createElement(
                "p",
                "",
                safeText(
                    member.analysis,
                    "No analysis available."
                )
            )

        );

        responseContainer.appendChild(card);
    });

    const summary = createElement(
        "div",
        "council-member-response"
    );

    summary.style.marginTop = "12px";

    summary.style.background = "var(--accent-soft)";

    summary.append(

        createElement(
            "h4",
            "",
            "COUNCIL SUMMARY"
        ),

        createElement(
            "p",
            "",
            safeText(
                data.summary,
                "No summary available."
            )
        )

    );

    output.append(

        responseContainer,

        summary,

        createElement(
            "p",
            "demo-notice",
            "DEMONSTRATION COUNCIL · REVIEW IMPORTANT DECISIONS"
        )

    );
}


// ==========================================================
// 22. AI COUNCIL ENGINE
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

    if (
        !form ||
        !input ||
        !output ||
        form.dataset.bound === "true"
    ) {
        return;
    }

    form.dataset.bound = "true";

    const button = form.querySelector(
        'button[type="submit"]'
    );

    form.addEventListener("submit", async event => {

        event.preventDefault();

        const question = input.value.trim();

        if (question.length < 3) {
            return showMessage(
                form,
                "Please enter a valid question.",
                "#dc5b63"
            );
        }

        setButtonLoading(
            button,
            true,
            "Ask AI Council ✧"
        );

        output.replaceChildren(
            createElement(
                "div",
                "empty-council",
                "The Council is examining your question..."
            )
        );

        try {

            const result = await apiRequest(
                "/api/council",
                {
                    method: "POST",
                    body: JSON.stringify({
                        question
                    })
                }
            );

            renderCouncilResults(
                result,
                output
            );

            input.value = "";

        } catch (error) {

            console.error(
                "AI Council error:",
                error
            );

            output.replaceChildren(
                createElement(
                    "div",
                    "empty-council",
                    "Council connection failed: " +
                    error.message
                )
            );

        } finally {

            setButtonLoading(
                button,
                false,
                "Ask AI Council ✧"
            );
        }
    });
}


// ==========================================================
// 23. BACKEND HEALTH CHECK
// ==========================================================

async function checkBackendConnection() {

    try {

        const result = await apiRequest(
            "/api/health"
        );

        console.info(
            "BACKEND CONNECTION:",
            result.status || "connected"
        );

        return true;

    } catch (error) {

        console.warn(
            "Backend connection unavailable:",
            error.message
        );

        return false;
    }
}


// ==========================================================
// 24. APPLICATION STATUS
// ==========================================================

console.log("------------------------------------");

console.log(
    `TESTIMONY VERSION ${CONFIG.version}`
);

console.log("BRAND: CONNECT BEYOND");

console.log("MUSIC: AMBIENT PIANO · 30% · LOOP");

console.log("THEME: LIGHT / DARK");

console.log("COMMUNITY: FASTAPI + SQLITE");

console.log("AUTHENTICATION: FASTAPI SESSION");

console.log("PROFILE / BIO / AVATAR: BROWSER STORAGE");

console.log("SAVED POSTS / REELS: BROWSER STORAGE");

console.log("AI COUNCIL: FASTAPI ENDPOINT");

console.log("------------------------------------");

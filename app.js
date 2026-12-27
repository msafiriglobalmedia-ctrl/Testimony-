```javascript
/* =========================================================
   TESTIMONY — CONNECT BEYOND
   Complete Frontend Application
   Version: 1.0.0
   Backend: FastAPI / REST API / WebSocket
   ========================================================= */

"use strict";

/* =========================================================
   1. CONFIGURATION
   ========================================================= */

const CONFIG = {
    API: "/api",
    WS: `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws/chat`,
    REQUEST_TIMEOUT: 20000,
    SPLASH_TIMEOUT: 3500,
    TYPING_TIMEOUT: 900,
    RECONNECT_DELAY: 3000,
    STUN_SERVERS: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" }
    ]
};

const state = {
    user: null,
    posts: [],
    people: [],
    chats: [],
    messages: [],
    activeChat: null,
    socket: null,
    socketConnected: false,
    reconnectTimer: null,
    typingTimer: null,
    typingUsers: new Set(),
    onlineUsers: new Set(),
    savedFilter: "all",
    currentPage: "home",
    currentCall: null,
    callMode: null,
    localStream: null,
    remoteStream: null,
    peerConnection: null,
    incomingCall: null,
    callBusy: false,
    loadingPosts: false,
    loadingMessages: false
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) =>
    Array.from(root.querySelectorAll(selector));

const byId = id => document.getElementById(id);

const escapeHTML = value =>
    String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);

const textValue = value => String(value ?? "").trim();

const getInitials = name => {
    const words = textValue(name).split(/\s+/).filter(Boolean);
    return words.slice(0, 2).map(word => word[0].toUpperCase()).join("") || "T";
};

const avatarHTML = (name, url, extraClass = "") => {
    const safeName = escapeHTML(name || "Testimony User");
    const safeUrl = textValue(url);

    if (safeUrl) {
        return `
            <img
                class="${escapeHTML(extraClass)}"
                src="${escapeHTML(safeUrl)}"
                alt="${safeName}"
                loading="lazy"
                onerror="this.style.display='none';this.nextElementSibling.style.display='flex';"
            >
            <span class="avatar-fallback" style="display:none">
                ${escapeHTML(getInitials(name))}
            </span>
        `;
    }

    return `
        <span class="avatar-fallback ${escapeHTML(extraClass)}">
            ${escapeHTML(getInitials(name))}
        </span>
    `;
};

function normaliseArray(data, keys = []) {
    if (Array.isArray(data)) return data;

    for (const key of keys) {
        if (Array.isArray(data?.[key])) return data[key];
    }

    return [];
}

function formatDate(value) {
    if (!value) return "";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function showToast(message, type = "info") {
    const toast = byId("toast");
    if (!toast) {
        console.log(`[${type}] ${message}`);
        return;
    }

    toast.textContent = message;
    toast.className = `toast show ${type}`;

    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3500);
}

function setStatus(element, message, type = "info") {
    if (!element) return;

    element.textContent = message;
    element.dataset.type = type;
    element.classList.remove("success", "error", "info");
    element.classList.add(type);
}

function setButtonLoading(button, loading, loadingText = "Please wait...") {
    if (!button) return;

    if (loading) {
        button.dataset.originalText = button.textContent;
        button.disabled = true;
        button.textContent = loadingText;
    } else {
        button.disabled = false;
        if (button.dataset.originalText) {
            button.textContent = button.dataset.originalText;
            delete button.dataset.originalText;
        }
    }
}

/* =========================================================
   2. API HELPER
   ========================================================= */

async function api(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(
        () => controller.abort(),
        CONFIG.REQUEST_TIMEOUT
    );

    const headers = new Headers(options.headers || {});
    let body = options.body;

    if (body && !(body instanceof FormData) && typeof body !== "string") {
        headers.set("Content-Type", "application/json");
        body = JSON.stringify(body);
    }

    try {
        const response = await fetch(`${CONFIG.API}${path}`, {
            ...options,
            headers,
            body,
            credentials: "include",
            signal: controller.signal
        });

        const contentType = response.headers.get("content-type") || "";
        let result = {};

        if (contentType.includes("application/json")) {
            result = await response.json();
        } else {
            result = { detail: await response.text() };
        }

        if (!response.ok) {
            const message =
                result.detail ||
                result.message ||
                result.error ||
                `Request failed (${response.status})`;

            throw new Error(
                typeof message === "string" ? message : JSON.stringify(message)
            );
        }

        return result;
    } catch (error) {
        if (error.name === "AbortError") {
            throw new Error("The request took too long. Please try again.");
        }

        throw error;
    } finally {
        clearTimeout(timeout);
    }
}

/* =========================================================
   3. SPLASH SCREEN
   ========================================================= */

function hideSplash() {
    const splash = byId("splashScreen");
    if (!splash || splash.dataset.closed === "true") return;

    splash.dataset.closed = "true";
    splash.classList.add("hidden");
    splash.style.opacity = "0";
    splash.style.pointerEvents = "none";

    setTimeout(() => {
        splash.style.display = "none";
    }, 450);
}

function initialiseSplash() {
    const splash = byId("splashScreen");

    if (!splash) return;

    // Do not let a slow logo or image block the application.
    setTimeout(hideSplash, CONFIG.SPLASH_TIMEOUT);

    if (document.readyState === "complete") {
        setTimeout(hideSplash, 250);
    } else {
        window.addEventListener("load", hideSplash, { once: true });
    }

    // Safety fallback for unexpected loading problems.
    window.addEventListener("error", () => {
        setTimeout(hideSplash, 500);
    }, { once: true });
}

/* =========================================================
   4. THEME
   ========================================================= */

function initialiseTheme() {
    const savedTheme = localStorage.getItem("testimony-theme");
    const theme = savedTheme === "light" ? "light" : "dark";

    document.documentElement.dataset.theme = theme;
    document.body.classList.toggle("light-theme", theme === "light");
    document.body.classList.toggle("dark-theme", theme === "dark");

    updateThemeIcon();
}

function updateThemeIcon() {
    const icon = byId("themeIcon");
    if (!icon) return;

    const light = document.documentElement.dataset.theme === "light";
    icon.textContent = light ? "☀" : "☾";
}

function toggleTheme() {
    const current = document.documentElement.dataset.theme || "dark";
    const next = current === "dark" ? "light" : "dark";

    document.documentElement.dataset.theme = next;
    document.body.classList.toggle("light-theme", next === "light");
    document.body.classList.toggle("dark-theme", next === "dark");

    localStorage.setItem("testimony-theme", next);
    updateThemeIcon();
}

/* =========================================================
   5. BACKGROUND MUSIC
   ========================================================= */

function initialiseMusic() {
    const music = byId("backgroundMusic");
    const button = byId("musicToggle");

    if (!music || !button) return;

    music.volume = 0.25;

    button.addEventListener("click", async () => {
        try {
            if (music.paused) {
                await music.play();
                button.classList.add("playing");
                button.setAttribute("aria-label", "Pause background music");
            } else {
                music.pause();
                button.classList.remove("playing");
                button.setAttribute("aria-label", "Play background music");
            }
        } catch (error) {
            showToast("Music could not start. Check the audio file.", "error");
        }
    });

    music.addEventListener("ended", () => {
        button.classList.remove("playing");
    });
}

/* =========================================================
   6. NAVIGATION
   ========================================================= */

function showPage(pageName) {
    if (!pageName) return;

    state.currentPage = pageName;

    const pageSelectors = [
        "[data-page-section]",
        ".page-section",
        ".app-page"
    ];

    const pageElements = new Set();
    pageSelectors.forEach(selector => {
        $$(selector).forEach(element => pageElements.add(element));
    });

    pageElements.forEach(element => {
        const name =
            element.dataset.pageSection ||
            element.dataset.page ||
            element.id.replace(/^page-/, "");

        const active = name === pageName;

        element.hidden = !active;
        element.classList.toggle("active", active);
    });

    $$("[data-page]").forEach(button => {
        const active = button.dataset.page === pageName;
        button.classList.toggle("active", active);
        button.setAttribute("aria-current", active ? "page" : "false");
    });

    $$("[data-module]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.module === pageName
        );
    });

    $$("[data-discovery]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.discovery === pageName
        );
    });

    const floatingCreate = byId("floatingCreate");
    if (floatingCreate) {
        floatingCreate.hidden = pageName !== "home";
    }

    if (pageName === "home") loadPosts();
    if (pageName === "discovery") loadPeople();
    if (pageName === "chats") loadChats();
    if (pageName === "profile") loadProfile();

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function initialiseNavigation() {
    $$("[data-page]").forEach(button => {
        button.addEventListener("click", () => {
            showPage(button.dataset.page);
        });
    });

    $$("[data-module]").forEach(button => {
        button.addEventListener("click", () => {
            showPage(button.dataset.module);
        });
    });

    $$("[data-discovery]").forEach(button => {
        button.addEventListener("click", () => {
            showPage(button.dataset.discovery);
        });
    });

    byId("floatingCreate")?.addEventListener("click", () => {
        showPage("home");
        byId("postText")?.focus();
    });
}

/* =========================================================
   7. AUTHENTICATION
   ========================================================= */

function openAuthModal() {
    const modal = byId("authModal");
    if (modal) modal.hidden = false;
}

function closeAuthModal() {
    const modal = byId("authModal");
    if (modal) modal.hidden = true;
}

function showAuthForm(type) {
    const login = byId("loginForm");
    const register = byId("registerForm");

    if (login) login.hidden = type !== "login";
    if (register) register.hidden = type !== "register";

    byId("showLogin")?.classList.toggle("active", type === "login");
    byId("showRegister")?.classList.toggle("active", type === "register");
}

function updateAuthenticationUI() {
    const accountLabel = byId("accountButtonLabel");

    if (accountLabel) {
        accountLabel.textContent = state.user
            ? state.user.display_name || state.user.name || "My account"
            : "Sign in";
    }

    const profileName = byId("profileName");
    const profileUsername = byId("profileUsername");

    if (profileName && state.user) {
        profileName.textContent =
            state.user.display_name || state.user.name || "Testimony User";
    }

    if (profileUsername && state.user) {
        profileUsername.textContent = state.user.username
            ? `@${state.user.username}`
            : "";
    }

    const profileBio = byId("profileBio");
    if (profileBio && state.user) {
        profileBio.textContent = state.user.bio || "";
    }

    const avatar = byId("profileAvatar");
    if (avatar && state.user?.avatar_url) {
        avatar.src = state.user.avatar_url;
    }
}

async function loadCurrentUser() {
    try {
        const data = await api("/auth/me");
        state.user = data.user || data.profile || data;
        updateAuthenticationUI();
        closeAuthModal();
        connectWebSocket();
        return state.user;
    } catch {
        state.user = null;
        updateAuthenticationUI();
        return null;
    }
}

async function submitAuth(form, type) {
    const button = $("button[type='submit']", form);
    const status = byId("authStatus");

    setButtonLoading(button, true, "Please wait...");
    setStatus(status, "Connecting to TESTIMONY...", "info");

    try {
        let payload;

        if (type === "register") {
            payload = {
                name: textValue(byId("registerName")?.value),
                display_name: textValue(byId("registerName")?.value),
                email: textValue(byId("registerEmail")?.value),
                password: byId("registerPassword")?.value || ""
            };
        } else {
            payload = {
                email: textValue(byId("loginEmail")?.value),
                password: byId("loginPassword")?.value || ""
            };
        }

        const result = await api(`/auth/${type}`, {
            method: "POST",
            body: payload
        });

        state.user = result.user || result.profile || result;

        await loadCurrentUser();
        updateAuthenticationUI();
        closeAuthModal();

        setStatus(status, "Welcome to TESTIMONY!", "success");
        showToast("You are now signed in.", "success");

        await loadPosts();
        await loadChats();
    } catch (error) {
        setStatus(status, error.message, "error");
    } finally {
        setButtonLoading(button, false);
    }
}

async function logout() {
    try {
        await api("/auth/logout", { method: "POST" });
    } catch (error) {
        console.warn("Logout request:", error.message);
    }

    disconnectWebSocket();
    state.user = null;
    state.activeChat = null;
    state.messages = [];

    updateAuthenticationUI();
    closeAuthModal();
    showToast("You have signed out.", "success");
    showPage("home");
}

function initialiseAuthentication() {
    byId("accountButton")?.addEventListener("click", () => {
        if (!state.user) openAuthModal();
        else showPage("profile");
    });

    byId("closeAuthModal")?.addEventListener("click", closeAuthModal);
    byId("showLogin")?.addEventListener("click", () => showAuthForm("login"));
    byId("showRegister")?.addEventListener("click", () => showAuthForm("register"));

    byId("loginForm")?.addEventListener("submit", event => {
        event.preventDefault();
        submitAuth(event.currentTarget, "login");
    });

    byId("registerForm")?.addEventListener("submit", event => {
        event.preventDefault();
        submitAuth(event.currentTarget, "register");
    });

    byId("logoutButton")?.addEventListener("click", logout);
}

/* =========================================================
   8. POSTS / HOME FEED
   ========================================================= */

function normalisePost(post) {
    return {
        ...post,
        id: post.id ?? post.post_id,
        content: post.content ?? post.text ?? "",
        author: post.author || post.user || {},
        likes_count: post.likes_count ?? post.like_count ?? 0,
        comments_count: post.comments_count ?? post.comment_count ?? 0,
        media_url: post.media_url || post.file_url || post.image_url || "",
        is_liked: Boolean(post.is_liked ?? post.liked),
        is_saved: Boolean(post.is_saved ?? post.saved)
    };
}

function renderPost(post) {
    const item = normalisePost(post);
    const author = item.author || {};

    const authorName =
        author.display_name ||
        author.name ||
        item.author_name ||
        "TESTIMONY User";

    const authorAvatar =
        author.avatar_url ||
        item.author_avatar ||
        "";

    const media = item.media_url
        ? `<div class="post-media">
             ${/\.(mp4|webm|ogg)(\?|$)/i.test(item.media_url)
                ? `<video controls preload="metadata" src="${escapeHTML(item.media_url)}"></video>`
                : `<img src="${escapeHTML(item.media_url)}" alt="Post media" loading="lazy">`
             }
           </div>`
        : "";

    return `
        <article class="post-card" data-post-id="${escapeHTML(item.id)}">
            <div class="post-header">
                <div class="post-avatar">
                    ${avatarHTML(authorName, authorAvatar)}
                </div>
                <div class="post-author-info">
                    <strong>${escapeHTML(authorName)}</strong>
                    <small>${escapeHTML(formatDate(item.created_at))}</small>
                </div>
            </div>

            <div class="post-content">
                ${escapeHTML(item.content).replace(/\n/g, "<br>")}
            </div>

            ${media}

            <div class="post-stats">
                <span>${Number(item.likes_count) || 0} likes</span>
                <span>${Number(item.comments_count) || 0} comments</span>
            </div>

            <div class="post-actions">
                <button type="button" data-action="like"
                    class="${item.is_liked ? "active" : ""}">
                    ♥ Like
                </button>

                <button type="button" data-action="save"
                    class="${item.is_saved ? "active" : ""}">
                    ☆ Save
                </button>

                <button type="button" data-action="share">
                    ↗ Share
                </button>
            </div>
        </article>
    `;
}

async function loadPosts() {
    const container = byId("postsContainer");
    if (!container || state.loadingPosts) return;

    state.loadingPosts = true;

    try {
        const data = await api("/posts?limit=50");
        state.posts = normaliseArray(data, ["posts", "items", "results"])
            .map(normalisePost);

        renderPosts();
        renderProfilePosts();
        renderReels();
    } catch (error) {
        container.innerHTML = `
            <div class="empty-state">
                <p>Unable to load posts.</p>
                <small>${escapeHTML(error.message)}</small>
                <button type="button" id="retryPosts">Try again</button>
            </div>
        `;

        byId("retryPosts")?.addEventListener("click", loadPosts);
    } finally {
        state.loadingPosts = false;
    }
}

function renderPosts() {
    const container = byId("postsContainer");
    if (!container) return;

    if (!state.posts.length) {
        container.innerHTML = `
            <div class="empty-state">
                <h3>No posts yet</h3>
                <p>Be the first to share something with the community.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = state.posts.map(renderPost).join("");
}

async function createPost(event) {
    event.preventDefault();

    const form = byId("postForm");
    const text = textValue(byId("postText")?.value);
    const file = byId("postMedia")?.files?.[0];
    const status = byId("postFormStatus");
    const button = $("button[type='submit']", form);

    if (!text && !file) {
        setStatus(status, "Write something or select media first.", "error");
        return;
    }

    const body = new FormData();
    body.append("content", text);

    if (file) body.append("file", file);

    setButtonLoading(button, true, "Publishing...");

    try {
        await api("/posts", {
            method: "POST",
            body
        });

        if (byId("postText")) byId("postText").value = "";
        if (byId("postMedia")) byId("postMedia").value = "";

        const preview = byId("postMediaPreview");
        if (preview) preview.innerHTML = "";

        setStatus(status, "Your post has been published.", "success");
        showToast("Post published successfully.", "success");

        await loadPosts();
    } catch (error) {
        setStatus(status, error.message, "error");
    } finally {
        setButtonLoading(button, false);
    }
}

async function toggleLike(postId, button) {
    if (!state.user) {
        openAuthModal();
        return;
    }

    const post = state.posts.find(item => String(item.id) === String(postId));
    if (!post) return;

    const wasLiked = post.is_liked;

    try {
        if (wasLiked) {
            await api(`/posts/${encodeURIComponent(postId)}/like`, {
                method: "DELETE"
            });
        } else {
            await api(`/posts/${encodeURIComponent(postId)}/like`, {
                method: "POST"
            });
        }

        post.is_liked = !wasLiked;
        post.likes_count = Math.max(
            0,
            Number(post.likes_count) + (wasLiked ? -1 : 1)
        );

        button.classList.toggle("active", post.is_liked);
        const card = button.closest(".post-card");
        const stats = $(".post-stats", card);

        if (stats) {
            stats.firstElementChild.textContent =
                `${post.likes_count} likes`;
        }
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function toggleSave(postId, button) {
    if (!state.user) {
        openAuthModal();
        return;
    }

    const post = state.posts.find(item => String(item.id) === String(postId));
    if (!post) return;

    const wasSaved = post.is_saved;

    try {
        if (wasSaved) {
            await api(`/posts/${encodeURIComponent(postId)}/save`, {
                method: "DELETE"
            });
        } else {
            await api(`/posts/${encodeURIComponent(postId)}/save`, {
                method: "POST"
            });
        }

        post.is_saved = !wasSaved;
        button.classList.toggle("active", post.is_saved);

        showToast(
            post.is_saved ? "Post saved." : "Post removed from saved items.",
            "success"
        );
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function sharePost(postId) {
    const url = `${location.origin}${location.pathname}#post-${postId}`;

    try {
        if (navigator.share) {
            await navigator.share({
                title: "TESTIMONY — CONNECT BEYOND",
                text: "Check out this post on TESTIMONY.",
                url
            });
        } else if (navigator.clipboard) {
            await navigator.clipboard.writeText(url);
            showToast("Post link copied.", "success");
        } else {
            showToast(url);
        }
    } catch (error) {
        if (error.name !== "AbortError") {
            showToast("Unable to share this post.", "error");
        }
    }
}

function initialisePosts() {
    byId("postForm")?.addEventListener("submit", createPost);

    byId("postMedia")?.addEventListener("change", event => {
        const file = event.target.files?.[0];
        const preview = byId("postMediaPreview");

        if (!preview) return;
        preview.innerHTML = "";

        if (!file) return;

        if (!file.type.startsWith("image/") &&
            !file.type.startsWith("video/")) {
            showToast("Choose an image or video file.", "error");
            event.target.value = "";
            return;
        }

        const url = URL.createObjectURL(file);

        if (file.type.startsWith("video/")) {
            preview.innerHTML = `<video controls src="${url}"></video>`;
        } else {
            preview.innerHTML = `<img src="${url}" alt="Media preview">`;
        }
    });

    byId("postsContainer")?.addEventListener("click", event => {
        const button = event.target.closest("[data-action]");
        if (!button) return;

        const card = button.closest("[data-post-id]");
        if (!card) return;

        const postId = card.dataset.postId;
        const action = button.dataset.action;

        if (action === "like") toggleLike(postId, button);
        if (action === "save") toggleSave(postId, button);
        if (action === "share") sharePost(postId);
    });

    byId("feedSearch")?.addEventListener("input", event => {
        const query = event.target.value.toLowerCase();

        const filtered = state.posts.filter(post =>
            `${post.content} ${post.author?.name || ""}`
                .toLowerCase()
                .includes(query)
        );

        const container = byId("postsContainer");
        if (container) {
            container.innerHTML = filtered.length
                ? filtered.map(renderPost).join("")
                : `<div class="empty-state">No matching posts found.</div>`;
        }
    });
}

/* =========================================================
   9. REELS
   ========================================================= */

function renderReels() {
    const container = byId("reelsContainer");
    if (!container) return;

    const videos = state.posts.filter(post =>
        /\.(mp4|webm|ogg)(\?|$)/i.test(post.media_url || "")
    );

    if (!videos.length) {
        container.innerHTML = `
            <div class="empty-state">
                <p>No videos available yet.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = videos.map(post => `
        <article class="reel-card">
            <video controls preload="metadata"
                src="${escapeHTML(post.media_url)}"></video>
            <p>${escapeHTML(post.content)}</p>
        </article>
    `).join("");
}

/* =========================================================
   10. PROFILE
   ========================================================= */

async function loadProfile() {
    if (!state.user) {
        openAuthModal();
        return;
    }

    try {
        const data = await api("/profile/me");
        state.user = data.user || data.profile || data;
        updateAuthenticationUI();

        const displayName = byId("profileDisplayName");
        const username = byId("profileUsernameInput");
        const bio = byId("profileBioInput");
        const joined = byId("profileJoined");

        if (displayName) {
            displayName.value =
                state.user.display_name || state.user.name || "";
        }

        if (username) username.value = state.user.username || "";
        if (bio) bio.value = state.user.bio || "";

        if (joined) {
            joined.textContent = state.user.created_at
                ? `Joined ${formatDate(state.user.created_at)}`
                : "";
        }

        const avatar = byId("profileAvatar");
        if (avatar && state.user.avatar_url) {
            avatar.src = state.user.avatar_url;
        }

        renderProfilePosts();
        await loadSavedItems();
    } catch (error) {
        showToast(`Profile: ${error.message}`, "error");
    }
}

function renderProfilePosts() {
    const container = byId("profilePostsContainer");
    if (!container || !state.user) return;

    const myId = String(state.user.id ?? state.user.user_id ?? "");
    const myPosts = state.posts.filter(post => {
        const author = post.author || {};
        return String(author.id ?? author.user_id ?? post.user_id ?? "") === myId;
    });

    const count = byId("profilePostCount");
    if (count) count.textContent = myPosts.length;

    container.innerHTML = myPosts.length
        ? myPosts.map(renderPost).join("")
        : `<div class="empty-state">You have not published any posts yet.</div>`;
}

async function saveProfile(event) {
    event.preventDefault();

    const form = byId("profileForm");
    const button = $("button[type='submit']", form);
    const status = byId("profileFormStatus");

    const payload = {
        display_name: textValue(byId("profileDisplayName")?.value),
        username: textValue(byId("profileUsernameInput")?.value),
        bio: textValue(byId("profileBioInput")?.value)
    };

    setButtonLoading(button, true, "Saving...");

    try {
        const data = await api("/profile", {
            method: "PATCH",
            body: payload
        });

        state.user = data.user || data.profile || {
            ...state.user,
            ...payload
        };

        updateAuthenticationUI();
        setStatus(status, "Profile updated successfully.", "success");
        showToast("Profile updated.", "success");
    } catch (error) {
        setStatus(status, error.message, "error");
    } finally {
        setButtonLoading(button, false);
    }
}

async function uploadAvatar(event) {
    const file = event.target.files?.[0];
    const status = byId("avatarUploadStatus");

    if (!file) return;

    if (!file.type.startsWith("image/")) {
        setStatus(status, "Please select an image.", "error");
        return;
    }

    const body = new FormData();
    body.append("file", file);

    try {
        setStatus(status, "Uploading profile picture...", "info");

        const data = await api("/profile/avatar", {
            method: "POST",
            body
        });

        const avatarUrl =
            data.avatar_url ||
            data.url ||
            data.user?.avatar_url;

        if (avatarUrl) {
            state.user.avatar_url = avatarUrl;

            const avatar = byId("profileAvatar");
            if (avatar) avatar.src = avatarUrl;
        }

        setStatus(status, "Profile picture updated.", "success");
    } catch (error) {
        setStatus(status, error.message, "error");
    }
}

async function loadSavedItems() {
    const container = byId("savedItemsContainer");
    if (!container) return;

    try {
        const data = await api(
            `/saved?kind=${encodeURIComponent(state.savedFilter)}`
        );

        const items = normaliseArray(data, ["items", "posts", "saved"]);

        const count = byId("profileSavedCount");
        if (count) count.textContent = items.length;

        container.innerHTML = items.length
            ? items.map(item => renderPost(item.post || item)).join("")
            : `<div class="empty-state">No saved items found.</div>`;
    } catch (error) {
        container.innerHTML = `
            <div class="empty-state">
                ${escapeHTML(error.message)}
            </div>
        `;
    }
}

function initialiseProfile() {
    byId("profileForm")?.addEventListener("submit", saveProfile);

    byId("profilePictureInput")?.addEventListener("change", uploadAvatar);

    byId("profileBioInput")?.addEventListener("input", event => {
        const counter = byId("bioCount");
        if (counter) counter.textContent = event.target.value.length;
    });

    $$("[data-saved-filter]").forEach(button => {
        button.addEventListener("click", () => {
            state.savedFilter = button.dataset.savedFilter || "all";

            $$("[data-saved-filter]").forEach(item => {
                item.classList.toggle("active", item === button);
            });

            loadSavedItems();
        });
    });
}

/* =========================================================
   11. DISCOVERY / PEOPLE
   ========================================================= */

function renderPeople(people, container) {
    if (!container) return;

    if (!people.length) {
        container.innerHTML = `
            <div class="empty-state">
                <p>No people found.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = people.map(person => {
        const id = person.id ?? person.user_id;
        const name =
            person.display_name ||
            person.name ||
            person.username ||
            "TESTIMONY User";

        return `
            <article class="person-card" data-user-id="${escapeHTML(id)}">
                <div class="person-avatar">
                    ${avatarHTML(name, person.avatar_url)}
                </div>

                <div class="person-info">
                    <strong>${escapeHTML(name)}</strong>
                    <small>@${escapeHTML(person.username || "user")}</small>
                    <p>${escapeHTML(person.bio || "")}</p>
                </div>

                <button type="button" data-action="message-person">
                    Message
                </button>
            </article>
        `;
    }).join("");
}

async function loadPeople(query = "") {
    const container = byId("peopleResults");
    if (!container) return;

    try {
        const data = await api(
            `/discover/people?q=${encodeURIComponent(query)}`
        );

        state.people = normaliseArray(data, ["people", "users", "results"]);
        renderPeople(state.people, container);
    } catch (error) {
        container.innerHTML = `
            <div class="empty-state">${escapeHTML(error.message)}</div>
        `;
    }
}

function initialiseDiscovery() {
    let timer;

    byId("peopleSearch")?.addEventListener("input", event => {
        clearTimeout(timer);

        const query = event.target.value.trim();
        timer = setTimeout(() => loadPeople(query), 350);
    });

    byId("peopleResults")?.addEventListener("click", event => {
        const button = event.target.closest("[data-action='message-person']");
        if (!button) return;

        const card = button.closest("[data-user-id]");
        if (card) openChat(card.dataset.userId);
    });
}

/* =========================================================
   12. CHATS
   ========================================================= */

function getUserId(user) {
    return user?.id ?? user?.user_id ?? user?.other_user_id ?? null;
}

function getChatUser(chat) {
    return chat.other_user ||
        chat.user ||
        chat.receiver ||
        chat.sender ||
        chat;
}

function renderChatList(chats = state.chats) {
    const container = byId("chatList");
    if (!container) return;

    if (!chats.length) {
        container.innerHTML = `
            <div class="empty-state">
                <p>No conversations yet.</p>
                <small>Find someone and start a conversation.</small>
            </div>
        `;
        return;
    }

    container.innerHTML = chats.map(chat => {
        const user = getChatUser(chat);
        const id = getUserId(user);
        const name =
            user.display_name ||
            user.name ||
            user.username ||
            "TESTIMONY User";

        const online = state.onlineUsers.has(String(id));
        const unread = Number(chat.unread_count || chat.unread || 0);

        return `
            <button type="button"
                class="chat-list-item ${String(state.activeChat?.id) === String(id) ? "active" : ""}"
                data-chat-user="${escapeHTML(id)}">

                <span class="chat-avatar">
                    ${avatarHTML(name, user.avatar_url)}
                    <i class="presence-dot ${online ? "online" : "offline"}"></i>
                </span>

                <span class="chat-list-details">
                    <strong>${escapeHTML(name)}</strong>
                    <small>${escapeHTML(
                        chat.last_message?.text ||
                        chat.last_message ||
                        chat.last_message_text ||
                        "Start a conversation"
                    )}</small>
                </span>

                ${unread > 0
                    ? `<span class="unread-count">${unread}</span>`
                    : ""}
            </button>
        `;
    }).join("");
}

async function loadChats() {
    if (!state.user) return;

    try {
        const data = await api("/chats");
        state.chats = normaliseArray(data, ["chats", "conversations", "items"]);
        renderChatList();
    } catch (error) {
        const container = byId("chatList");
        if (container) {
            container.innerHTML = `
                <div class="empty-state">
                    ${escapeHTML(error.message)}
                </div>
            `;
        }
    }
}

function setActiveChatUI(user) {
    const empty = byId("chatEmpty");
    const active = byId("chatActive");

    if (empty) empty.hidden = true;
    if (active) active.hidden = false;

    const name =
        user.display_name ||
        user.name ||
        user.username ||
        "TESTIMONY User";

    const headerName = byId("chatHeaderName");
    if (headerName) headerName.textContent = name;

    const avatar = byId("chatHeaderAvatar");
    if (avatar && user.avatar_url) avatar.src = user.avatar_url;

    updatePresenceUI(user.id ?? user.user_id);
}

async function openChat(userId) {
    if (!state.user) {
        openAuthModal();
        return;
    }

    if (!userId) return;

    try {
        let user = state.people.find(
            person => String(getUserId(person)) === String(userId)
        );

        if (!user) {
            const chat = state.chats.find(item =>
                String(getUserId(getChatUser(item))) === String(userId)
            );
            user = chat ? getChatUser(chat) : null;
        }

        if (!user) {
            const data = await api(`/users/${encodeURIComponent(userId)}`);
            user = data.user || data;
        }

        state.activeChat = {
            id: userId,
            user
        };

        setActiveChatUI(user);
        renderChatList();
        await loadMessages(userId);
        showPage("chats");
        connectWebSocket();
    } catch (error) {
        showToast(`Unable to open chat: ${error.message}`, "error");
    }
}

function normaliseMessage(message) {
    return {
        ...message,
        id: message.id ?? message.message_id,
        sender_id: message.sender_id ?? message.sender?.id,
        receiver_id: message.receiver_id ?? message.receiver?.id,
        text: message.text ?? message.content ?? "",
        created_at: message.created_at ?? message.timestamp,
        read_at: message.read_at ?? null
    };
}

function renderMessage(message) {
    const item = normaliseMessage(message);

    const mine = String(item.sender_id) ===
        String(state.user?.id ?? state.user?.user_id);

    const status = mine
        ? (item.read_at ? "Seen" : "Sent")
        : "";

    return `
        <div class="message-row ${mine ? "mine" : "theirs"}"
            data-message-id="${escapeHTML(item.id || "")}">
            <div class="message-bubble">
                <div class="message-text">
                    ${escapeHTML(item.text).replace(/\n/g, "<br>")}
                </div>
                <div class="message-meta">
                    <time>${escapeHTML(formatDate(item.created_at))}</time>
                    ${status ? `<span class="message-read-status">${status}</span>` : ""}
                </div>
            </div>
        </div>
    `;
}

function scrollMessagesToBottom() {
    const container = byId("chatMessages");
    if (!container) return;

    container.scrollTop = container.scrollHeight;
}

async function loadMessages(userId) {
    const container = byId("chatMessages");
    if (!container || state.loadingMessages) return;

    state.loadingMessages = true;
    container.innerHTML = `<div class="loading-state">Loading messages...</div>`;

    try {
        const data = await api(`/messages/${encodeURIComponent(userId)}`);

        state.messages = normaliseArray(data, ["messages", "items", "history"])
            .map(normaliseMessage);

        container.innerHTML = state.messages.length
            ? state.messages.map(renderMessage).join("")
            : `<div class="empty-state">No messages yet. Say hello!</div>`;

        scrollMessagesToBottom();
        updateUnreadBadge(0);
        renderChatList();
    } catch (error) {
        container.innerHTML = `
            <div class="empty-state">${escapeHTML(error.message)}</div>
        `;
    } finally {
        state.loadingMessages = false;
    }
}

async function sendMessage(event) {
    event.preventDefault();

    if (!state.user) {
        openAuthModal();
        return;
    }

    if (!state.activeChat?.id) return;

    const input = byId("chatMessageInput");
    const text = textValue(input?.value);
    const status = byId("chatStatus");

    if (!text) return;

    const button = $("button[type='submit']", byId("chatForm"));
    setButtonLoading(button, true, "Sending...");

    try {
        const result = await api("/messages", {
            method: "POST",
            body: {
                receiver_id: state.activeChat.id,
                text
            }
        });

        const message = normaliseMessage(
            result.message || result
        );

        if (input) input.value = "";

        if (message.text) {
            state.messages.push(message);

            const container = byId("chatMessages");
            if (container) {
                const empty = $(".empty-state", container);
                if (empty) empty.remove();

                container.insertAdjacentHTML(
                    "beforeend",
                    renderMessage(message)
                );
            }
        } else {
            await loadMessages(state.activeChat.id);
        }

        scrollMessagesToBottom();
        sendTyping(false);
        setStatus(status, "", "info");
        loadChats();
    } catch (error) {
        setStatus(status, error.message, "error");
    } finally {
        setButtonLoading(button, false);
    }
}

/* =========================================================
   13. TYPING INDICATOR
   ========================================================= */

function sendTyping(typing) {
    if (!state.socketConnected || !state.activeChat?.id) return;

    sendSocket({
        type: "typing",
        to: state.activeChat.id,
        typing: Boolean(typing)
    });
}

function showTypingIndicator(userId, typing) {
    if (!state.activeChat ||
        String(userId) !== String(state.activeChat.id)) return;

    const indicator = byId("typingIndicator");
    if (!indicator) return;

    indicator.hidden = !typing;
    indicator.textContent = typing ? "Typing..." : "";
}

function initialiseTyping() {
    const input = byId("chatMessageInput");
    if (!input) return;

    input.addEventListener("input", () => {
        sendTyping(true);

        clearTimeout(state.typingTimer);
        state.typingTimer = setTimeout(() => {
            sendTyping(false);
        }, CONFIG.TYPING_TIMEOUT);
    });

    input.addEventListener("blur", () => sendTyping(false));
}

/* =========================================================
   14. ONLINE / OFFLINE PRESENCE
   ========================================================= */

function updatePresenceUI(userId) {
    const presence = byId("chatPresence");
    if (!presence || !userId) return;

    const online = state.onlineUsers.has(String(userId));

    presence.textContent = online ? "Online" : "Offline";
    presence.classList.toggle("online", online);
    presence.classList.toggle("offline", !online);
}

function handlePresence(data) {
    const userId = data.user_id ?? data.id;
    if (!userId) return;

    if (data.online) {
        state.onlineUsers.add(String(userId));
    } else {
        state.onlineUsers.delete(String(userId));
    }

    renderChatList();

    if (state.activeChat &&
        String(state.activeChat.id) === String(userId)) {
        updatePresenceUI(userId);
    }
}

/* =========================================================
   15. READ RECEIPTS
   ========================================================= */

function handleReadReceipt(data) {
    const messageId = data.message_id ?? data.id;

    state.messages.forEach(message => {
        const matches = messageId
            ? String(message.id) === String(messageId)
            : String(message.receiver_id) ===
              String(data.user_id ?? data.reader_id);

        if (matches) {
            message.read_at = data.read_at || new Date().toISOString();
        }
    });

    const container = byId("chatMessages");
    if (!container) return;

    $$(".message-row.mine", container).forEach(row => {
        const message = state.messages.find(
            item => String(item.id) === String(row.dataset.messageId)
        );

        if (message?.read_at) {
            const status = $(".message-read-status", row);
            if (status) status.textContent = "Seen";
        }
    });
}

function updateUnreadBadge(count) {
    const badge = byId("chatUnreadBadge");
    if (!badge) return;

    const number = Number(count) || 0;
    badge.textContent = number > 99 ? "99+" : String(number);
    badge.hidden = number <= 0;
}

/* =========================================================
   16. WEBSOCKET CONNECTION
   ========================================================= */

function connectWebSocket() {
    if (!state.user) return;

    if (state.socket &&
        (state.socket.readyState === WebSocket.OPEN ||
         state.socket.readyState === WebSocket.CONNECTING)) {
        return;
    }

    try {
        const socket = new WebSocket(CONFIG.WS);
        state.socket = socket;

        socket.addEventListener("open", () => {
            state.socketConnected = true;
            clearTimeout(state.reconnectTimer);
            console.info("TESTIMONY WebSocket connected.");
        });

        socket.addEventListener("message", event => {
            let data;

            try {
                data = JSON.parse(event.data);
            } catch {
                console.warn("Invalid WebSocket event.");
                return;
            }

            handleSocketEvent(data);
        });

        socket.addEventListener("close", () => {
            state.socketConnected = false;

            if (state.user) {
                clearTimeout(state.reconnectTimer);
                state.reconnectTimer = setTimeout(
                    connectWebSocket,
                    CONFIG.RECONNECT_DELAY
                );
            }
        });

        socket.addEventListener("error", error => {
            console.warn("WebSocket connection error:", error);
        });
    } catch (error) {
        console.error("Could not create WebSocket:", error);
    }
}

function sendSocket(payload) {
    if (!state.socket ||
        state.socket.readyState !== WebSocket.OPEN) {
        return false;
    }

    state.socket.send(JSON.stringify(payload));
    return true;
}

function disconnectWebSocket() {
    clearTimeout(state.reconnectTimer);

    if (state.socket) {
        state.socket.onclose = null;
        state.socket.close();
        state.socket = null;
    }

    state.socketConnected = false;
}

function handleSocketEvent(data) {
    switch (data.type) {
        case "message":
            handleIncomingMessage(data);
            break;

        case "typing":
            showTypingIndicator(data.user_id, data.typing);
            break;

        case "presence":
            handlePresence(data);
            break;

        case "read_receipt":
            handleReadReceipt(data);
            break;

        case "call_offer":
            handleIncomingCall(data);
            break;

        case "call_answer":
            handleCallAnswer(data);
            break;

        case "ice_candidate":
            handleRemoteIceCandidate(data);
            break;

        case "call_end":
        case "call_decline":
            handleRemoteCallEnd(data);
            break;

        default:
            console.info("Unknown WebSocket event:", data.type);
    }
}

function handleIncomingMessage(data) {
    const message = normaliseMessage(data.message || data);
    const currentUserId = String(state.user?.id ?? state.user?.user_id);
    const senderId = String(message.sender_id);

    if (state.activeChat &&
        String(state.activeChat.id) === senderId) {

        state.messages.push(message);

        const container = byId("chatMessages");
        if (container) {
            const empty = $(".empty-state", container);
            if (empty) empty.remove();

            container.insertAdjacentHTML(
                "beforeend",
                renderMessage(message)
            );
        }

        scrollMessagesToBottom();
        loadMessages(senderId);
    } else if (String(message.receiver_id) === currentUserId) {
        showToast("You have a new message.", "info");
    }

    loadChats();
}

/* =========================================================
   17. CHAT SEARCH AND INITIALISATION
   ========================================================= */

function initialiseChats() {
    byId("chatForm")?.addEventListener("submit", sendMessage);

    byId("chatList")?.addEventListener("click", event => {
        const item = event.target.closest("[data-chat-user]");
        if (item) openChat(item.dataset.chatUser);
    });

    byId("newChatButton")?.addEventListener("click", () => {
        byId("chatPeopleSearch")?.focus();
    });

    let searchTimer;

    byId("chatSearch")?.addEventListener("input", event => {
        const query = event.target.value.toLowerCase();

        const filtered = state.chats.filter(chat => {
            const user = getChatUser(chat);
            const name =
                user.display_name ||
                user.name ||
                user.username ||
                "";

            return name.toLowerCase().includes(query);
        });

        renderChatList(filtered);
    });

    byId("chatPeopleSearch")?.addEventListener("input", event => {
        clearTimeout(searchTimer);

        const query = event.target.value.trim();

        searchTimer = setTimeout(async () => {
            const container = byId("chatPeopleResults");
            if (!container) return;

            if (!query) {
                container.innerHTML = "";
                return;
            }

            try {
                const data = await api(
                    `/discover/people?q=${encodeURIComponent(query)}`
                );

                const people = normaliseArray(data, [
                    "people",
                    "users",
                    "results"
                ]);

                renderPeople(people, container);
            } catch (error) {
                container.textContent = error.message;
            }
        }, 350);
    });

    byId("chatPeopleResults")?.addEventListener("click", event => {
        const button = event.target.closest(
            "[data-action='message-person']"
        );

        if (!button) return;

        const card = button.closest("[data-user-id]");
        if (!card) return;

        openChat(card.dataset.userId);

        const search = byId("chatPeopleSearch");
        if (search) search.value = "";

        const results = byId("chatPeopleResults");
        if (results) results.innerHTML = "";
    });

    initialiseTyping();
}

/* =========================================================
   18. VOICE AND VIDEO CALLS — WEBRTC
   ========================================================= */

function openCallModal(title, message) {
    const modal = byId("callModal");
    if (modal) modal.hidden = false;

    if (byId("callTitle")) byId("callTitle").textContent = title;
    if (byId("callState")) byId("callState").textContent = message;
}

function closeCallModal() {
    const modal = byId("callModal");
    if (modal) modal.hidden = true;
}

function updateCallState(message) {
    const element = byId("callState");
    if (element) element.textContent = message;
}

async function getMedia(mode) {
    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
            "Your browser does not support calls. Use HTTPS or localhost."
        );
    }

    return navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === "video"
            ? { width: { ideal: 640 }, height: { ideal: 480 } }
            : false
    });
}

function createPeerConnection() {
    const pc = new RTCPeerConnection({
        iceServers: CONFIG.STUN_SERVERS
    });

    state.peerConnection = pc;

    if (state.localStream) {
        state.localStream.getTracks().forEach(track => {
            pc.addTrack(track, state.localStream);
        });
    }

    pc.onicecandidate = event => {
        if (!event.candidate || !state.activeChat?.id) return;

        sendSocket({
            type: "ice_candidate",
            to: state.activeChat.id,
            candidate: event.candidate
        });
    };

    pc.ontrack = event => {
        state.remoteStream = event.streams[0];

        const remoteVideo = byId("remoteVideo");
        if (remoteVideo) {
            remoteVideo.srcObject = state.remoteStream;
            remoteVideo.play().catch(() => {});
        }
    };

    pc.onconnectionstatechange = () => {
        const connectionState = pc.connectionState;

        if (connectionState === "connected") {
            updateCallState("Connected");
        } else if (connectionState === "connecting") {
            updateCallState("Connecting...");
        } else if (
            connectionState === "failed" ||
            connectionState === "disconnected"
        ) {
            updateCallState("Connection interrupted.");
        }
    };

    return pc;
}

async function startCall(mode) {
    if (!state.user || !state.activeChat?.id) {
        showToast("Open a conversation before starting a call.", "error");
        return;
    }

    if (state.callBusy) return;

    state.callBusy = true;
    state.callMode = mode;

    try {
        openCallModal(
            mode === "video" ? "Video call" : "Voice call",
            "Requesting microphone and camera permission..."
        );

        state.localStream = await getMedia(mode);

        const localVideo = byId("localVideo");
        if (localVideo) {
            localVideo.srcObject = state.localStream;
            localVideo.muted = true;
            localVideo.play().catch(() => {});
        }

        const audioOnly = byId("callAudioOnly");
        if (audioOnly) audioOnly.hidden = mode !== "voice";

        const pc = createPeerConnection();
        const offer = await pc.createOffer();

        await pc.setLocalDescription(offer);

        const sent = sendSocket({
            type: "call_offer",
            to: state.activeChat.id,
            mode,
            description: pc.localDescription
        });

        if (!sent) {
            throw new Error("Chat connection is unavailable. Try again.");
        }

        state.currentCall = {
            userId: state.activeChat.id,
            outgoing: true,
            mode
        };

        updateCallState("Calling...");
    } catch (error) {
        await endCall(false);
        showToast(error.message, "error");
    } finally {
        state.callBusy = false;
    }
}

function handleIncomingCall(data) {
    if (state.callBusy || state.currentCall) {
        sendSocket({
            type: "call_decline",
            to: data.user_id ?? data.from
        });
        return;
    }

    const callerId = data.user_id ?? data.from ?? data.sender_id;
    const mode = data.mode || "voice";

    state.incomingCall = {
        callerId,
        mode,
        description: data.description || data.offer
    };

    state.callMode = mode;

    const caller = state.chats
        .map(getChatUser)
        .find(user => String(getUserId(user)) === String(callerId));

    const callerName =
        caller?.display_name ||
        caller?.name ||
        "Someone";

    openCallModal(
        `${mode === "video" ? "Video" : "Voice"} call`,
        `${callerName} is calling you.`
    );

    const accept = byId("acceptCallButton");
    if (accept) accept.hidden = false;

    showToast(`Incoming ${mode} call.`, "info");
}

async function acceptIncomingCall() {
    if (!state.incomingCall) return;

    const call = state.incomingCall;
    state.callBusy = true;

    try {
        state.activeChat = state.activeChat || {
            id: call.callerId,
            user: { id: call.callerId }
        };

        state.localStream = await getMedia(call.mode);

        const localVideo = byId("localVideo");
        if (localVideo) {
            localVideo.srcObject = state.localStream;
            localVideo.muted = true;
            localVideo.play().catch(() => {});
        }

        const audioOnly = byId("callAudioOnly");
        if (audioOnly) audioOnly.hidden = call.mode !== "voice";

        const pc = createPeerConnection();

        await pc.setRemoteDescription(
            new RTCSessionDescription(call.description)
        );

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        sendSocket({
            type: "call_answer",
            to: call.callerId,
            description: pc.localDescription
        });

        state.currentCall = {
            userId: call.callerId,
            outgoing: false,
            mode: call.mode
        };

        state.incomingCall = null;

        const accept = byId("acceptCallButton");
        if (accept) accept.hidden = true;

        updateCallState("Connecting...");
    } catch (error) {
        showToast(error.message, "error");
        await endCall(true);
    } finally {
        state.callBusy = false;
    }
}

async function handleCallAnswer(data) {
    if (!state.peerConnection) return;

    const description = data.description || data.answer;
    if (!description) return;

    try {
        await state.peerConnection.setRemoteDescription(
            new RTCSessionDescription(description)
        );

        updateCallState("Connecting...");
    } catch (error) {
        console.error("Call answer error:", error);
    }
}

async function handleRemoteIceCandidate(data) {
    if (!state.peerConnection) return;

    const candidate = data.candidate || data.ice_candidate;
    if (!candidate) return;

    try {
        await state.peerConnection.addIceCandidate(
            new RTCIceCandidate(candidate)
        );
    } catch (error) {
        console.warn("ICE candidate error:", error);
    }
}

function handleRemoteCallEnd(data) {
    const callerId = data.user_id ?? data.from;

    if (
        state.currentCall &&
        callerId &&
        String(state.currentCall.userId) !== String(callerId)
    ) {
        return;
    }

    endCall(false);
    showToast(
        data.type === "call_decline"
            ? "Call declined."
            : "Call ended.",
        "info"
    );
}

async function endCall(notify = true) {
    const targetId =
        state.currentCall?.userId ||
        state.incomingCall?.callerId ||
        state.activeChat?.id;

    if (notify && targetId) {
        sendSocket({
            type: "call_end",
            to: targetId
        });
    }

    if (state.peerConnection) {
        state.peerConnection.ontrack = null;
        state.peerConnection.onicecandidate = null;
        state.peerConnection.close();
        state.peerConnection = null;
    }

    if (state.localStream) {
        state.localStream.getTracks().forEach(track => track.stop());
        state.localStream = null;
    }

    if (state.remoteStream) {
        state.remoteStream.getTracks().forEach(track => track.stop());
        state.remoteStream = null;
    }

    const localVideo = byId("localVideo");
    const remoteVideo = byId("remoteVideo");

    if (localVideo) localVideo.srcObject = null;
    if (remoteVideo) remoteVideo.srcObject = null;

    state.currentCall = null;
    state.incomingCall = null;
    state.callMode = null;
    state.callBusy = false;

    const accept = byId("acceptCallButton");
    if (accept) accept.hidden = true;

    closeCallModal();
}

function toggleCallMute() {
    if (!state.localStream) return;

    const tracks = state.localStream.getAudioTracks();
    if (!tracks.length) return;

    const enabled = !tracks[0].enabled;
    tracks.forEach(track => {
        track.enabled = enabled;
    });

    const button = byId("muteCallButton");
    if (button) {
        button.classList.toggle("active", !enabled);
        button.textContent = enabled ? "Mute" : "Unmute";
    }
}

function toggleCallCamera() {
    if (!state.localStream) return;

    const tracks = state.localStream.getVideoTracks();
    if (!tracks.length) return;

    const enabled = !tracks[0].enabled;
    tracks.forEach(track => {
        track.enabled = enabled;
    });

    const button = byId("cameraCallButton");
    if (button) {
        button.classList.toggle("active", !enabled);
        button.textContent = enabled ? "Camera off" : "Camera on";
    }
}

function initialiseCalls() {
    byId("voiceCallButton")?.addEventListener("click", () => {
        startCall("voice");
    });

    byId("videoCallButton")?.addEventListener("click", () => {
        startCall("video");
    });

    byId("acceptCallButton")?.addEventListener(
        "click",
        acceptIncomingCall
    );

    byId("declineCallButton")?.addEventListener("click", () => {
        if (state.incomingCall) {
            sendSocket({
                type: "call_decline",
                to: state.incomingCall.callerId
            });
        }

        endCall(false);
    });

    byId("muteCallButton")?.addEventListener("click", toggleCallMute);
    byId("cameraCallButton")?.addEventListener("click", toggleCallCamera);
}

/* =========================================================
   19. AI COUNCIL
   ========================================================= */

async function askCouncil(event) {
    event.preventDefault();

    const question = textValue(byId("councilQuestion")?.value);
    const status = byId("councilStatus");
    const output = byId("councilOutput");
    const button = $("button[type='submit']", byId("councilForm"));

    if (!question) {
        setStatus(status, "Please enter your question.", "error");
        return;
    }

    setButtonLoading(button, true, "Thinking...");
    setStatus(status, "The Council is processing your question...", "info");

    if (output) output.textContent = "";

    try {
        const data = await api("/council", {
            method: "POST",
            body: { question }
        });

        const answer =
            data.answer ||
            data.response ||
            data.result ||
            data.message ||
            "The Council returned an empty response.";

        if (output) output.textContent = answer;
        setStatus(status, "Response received.", "success");
    } catch (error) {
        setStatus(status, error.message, "error");
    } finally {
        setButtonLoading(button, false);
    }
}

function initialiseCouncil() {
    byId("councilForm")?.addEventListener("submit", askCouncil);
}

/* =========================================================
   20. GLOBAL SEARCH
   ========================================================= */

function initialiseGlobalSearch() {
    const search = byId("globalSearch");
    if (!search) return;

    search.addEventListener("keydown", event => {
        if (event.key !== "Enter") return;

        const query = search.value.trim();
        if (!query) return;

        showPage("discovery");

        const peopleSearch = byId("peopleSearch");
        if (peopleSearch) {
            peopleSearch.value = query;
            loadPeople(query);
        }
    });
}

/* =========================================================
   21. GENERAL ERROR HANDLING
   ========================================================= */

window.addEventListener("unhandledrejection", event => {
    console.error("Unhandled application error:", event.reason);
});

window.addEventListener("online", () => {
    showToast("Internet connection restored.", "success");

    if (state.user) {
        connectWebSocket();
        loadChats();
    }
});

window.addEventListener("offline", () => {
    showToast("You are offline. Some features may not work.", "error");
});

document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.user) {
        connectWebSocket();

        if (state.currentPage === "chats") {
            loadChats();
        }
    }
});

/* =========================================================
   22. APPLICATION STARTUP
   ========================================================= */

async function initialiseApplication() {
    console.info("TESTIMONY — CONNECT BEYOND starting...");

    initialiseSplash();
    initialiseTheme();
    initialiseMusic();

    initialiseNavigation();
    initialiseAuthentication();

    initialisePosts();
    initialiseProfile();
    initialiseDiscovery();
    initialiseChats();
    initialiseCalls();
    initialiseCouncil();
    initialiseGlobalSearch();

    // Start on Home without waiting for remote resources.
    showPage("home");

    // Check the user's existing session.
    await loadCurrentUser();

    if (state.user) {
        await Promise.allSettled([
            loadPosts(),
            loadChats(),
            loadProfile()
        ]);
    } else {
        loadPosts();
    }

    hideSplash();

    console.info("TESTIMONY — CONNECT BEYOND is ready.");
}

if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        initialiseApplication,
        { once: true }
    );
} else {
    initialiseApplication();
}
```

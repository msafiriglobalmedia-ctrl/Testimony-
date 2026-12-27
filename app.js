```javascript
/* =========================================================
   TESTIMONY — CONNECT BEYOND
   Frontend Application
   Version: 1.2.0
   Compatible with TESTIMONY FastAPI backend v1.1.0
   ========================================================= */

"use strict";

/* -------------------- CONFIGURATION -------------------- */

const CONFIG = {
    apiBase: "",
    websocketPath: "/ws/chat",
    maxPostMediaSize: 25 * 1024 * 1024,
    maxAvatarSize: 2 * 1024 * 1024,

    // STUN helps establish peer connections.
    // A TURN server is needed for reliable calls on all networks.
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" }
    ]
};

/* -------------------- APPLICATION STATE -------------------- */

const state = {
    user: null,
    authenticated: false,

    posts: [],
    savedPosts: [],
    people: [],
    chats: [],
    messages: [],

    currentChat: null,
    currentPage: "home",
    savedFilter: "all",

    socket: null,
    socketConnected: false,
    reconnectTimer: null,
    reconnectAttempts: 0,

    typingTimer: null,
    typingUsers: new Set(),

    unreadMessages: 0,
    onlineUsers: new Set(),

    call: {
        active: false,
        incoming: false,
        mode: "audio",
        peer: null,
        localStream: null,
        remoteStream: null,
        remoteUserId: null,
        pendingOffer: null,
        makingOffer: false,
        ignoreOffer: false
    },

    toastTimer: null,
    searchTimer: null,
    peopleSearchTimer: null,
    chatSearchTimer: null
};

/* -------------------- DOM HELPERS -------------------- */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) =>
    Array.from(root.querySelectorAll(selector));

function getElement(id) {
    return document.getElementById(id);
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function initials(name) {
    const words = String(name || "T").trim().split(/\s+/);
    return words.slice(0, 2).map(word => word[0] || "").join("").toUpperCase() || "T";
}

function getUserId(user) {
    return user?.id ?? user?.user_id ?? user?.uid ?? null;
}

function getUserName(user) {
    return user?.display_name ||
        user?.name ||
        user?.username ||
        user?.email ||
        "Community member";
}

function getUsername(user) {
    return user?.username || "";
}

function getAvatar(user) {
    return user?.avatar_url || user?.avatar || user?.profile_picture || "";
}

function formatDate(value) {
    if (!value) return "";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleString([], {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function formatTime(value) {
    if (!value) return "";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
}

function showToast(message) {
    const toast = getElement("toast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(state.toastTimer);

    state.toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3000);
}

function setStatus(id, message, isError = false) {
    const element = getElement(id);
    if (!element) return;

    element.textContent = message;
    element.style.color = isError
        ? "var(--danger)"
        : "var(--success)";
}

function setButtonLoading(button, loading, text = "Please wait...") {
    if (!button) return;

    if (loading) {
        button.dataset.originalText = button.innerHTML;
        button.disabled = true;
        button.textContent = text;
    } else {
        button.disabled = false;

        if (button.dataset.originalText) {
            button.innerHTML = button.dataset.originalText;
            delete button.dataset.originalText;
        }
    }
}

function normalizeList(data, possibleKeys = []) {
    if (Array.isArray(data)) return data;

    for (const key of possibleKeys) {
        if (Array.isArray(data?.[key])) return data[key];
    }

    return [];
}

/* -------------------- API CLIENT -------------------- */

async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    const requestOptions = {
        ...options,
        headers,
        credentials: "include"
    };

    if (
        options.body &&
        !(options.body instanceof FormData) &&
        typeof options.body !== "string"
    ) {
        headers.set("Content-Type", "application/json");
        requestOptions.body = JSON.stringify(options.body);
    }

    const response = await fetch(CONFIG.apiBase + path, requestOptions);

    let data = {};

    const contentType = response.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
        data = await response.json().catch(() => ({}));
    } else {
        data = await response.text().catch(() => "");
    }

    if (!response.ok) {
        const message =
            data?.detail ||
            data?.message ||
            data?.error ||
            (typeof data === "string" ? data : "") ||
            `Request failed (${response.status})`;

        throw new Error(message);
    }

    return data;
}

/* -------------------- THEME -------------------- */

function initializeTheme() {
    const savedTheme = localStorage.getItem("testimony_theme");
    const theme = savedTheme === "light" ? "light" : "dark";

    document.documentElement.dataset.theme = theme;
    updateThemeButton();
}

function updateThemeButton() {
    const theme = document.documentElement.dataset.theme;
    const icon = getElement("themeIcon");
    const button = getElement("themeToggle");

    if (icon) icon.textContent = theme === "dark" ? "☀" : "☾";

    if (button) {
        button.setAttribute(
            "aria-pressed",
            theme === "dark" ? "true" : "false"
        );
    }
}

function toggleTheme() {
    const current = document.documentElement.dataset.theme;
    const next = current === "dark" ? "light" : "dark";

    document.documentElement.dataset.theme = next;
    localStorage.setItem("testimony_theme", next);

    updateThemeButton();
}

/* -------------------- SPLASH SCREEN -------------------- */

function initializeSplash() {
    const splash = getElement("splashScreen");
    if (!splash) return;

    window.addEventListener("load", () => {
        setTimeout(() => {
            splash.classList.add("splash-hidden");
        }, 900);
    });

    setTimeout(() => {
        splash.classList.add("splash-hidden");
    }, 3500);
}

/* -------------------- BACKGROUND MUSIC -------------------- */

function initializeMusic() {
    const music = getElement("backgroundMusic");
    const button = getElement("musicToggle");

    if (!music || !button) return;

    music.volume = 0.25;

    const saved = localStorage.getItem("testimony_music");

    if (saved === "on") {
        button.setAttribute("aria-label", "Disable background music");
        button.classList.add("music-active");
    }

    button.addEventListener("click", async () => {
        if (music.paused) {
            try {
                await music.play();

                localStorage.setItem("testimony_music", "on");
                button.textContent = "♫";
                button.setAttribute("aria-label", "Disable background music");
                button.classList.add("music-active");

                showToast("Background music enabled.");
            } catch (error) {
                showToast("Music could not start. Try again.");
            }
        } else {
            music.pause();

            localStorage.setItem("testimony_music", "off");
            button.textContent = "♫";
            button.setAttribute("aria-label", "Enable background music");
            button.classList.remove("music-active");

            showToast("Background music paused.");
        }
    });
}

/* -------------------- NAVIGATION -------------------- */

function navigateTo(page) {
    const target = getElement(`page-${page}`);
    if (!target) return;

    state.currentPage = page;

    $$(".page").forEach(section => {
        section.classList.toggle("active", section === target);
    });

    $$("[data-page]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === page
        );
    });

    if (page === "chats") {
        loadChats();
    }

    if (page === "profile" && state.authenticated) {
        loadProfile();
        loadSavedPosts();
        loadMyPosts();
    }

    if (page === "home") {
        loadPosts();
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function initializeNavigation() {
    $$("[data-page]").forEach(button => {
        button.addEventListener("click", () => {
            navigateTo(button.dataset.page);
        });
    });

    getElement("floatingCreate")?.addEventListener("click", () => {
        navigateTo("home");

        setTimeout(() => {
            getElement("postText")?.focus();
        }, 250);
    });

    getElement("accountButton")?.addEventListener("click", () => {
        if (state.authenticated) {
            navigateTo("profile");
        } else {
            openAuthModal("login");
        }
    });

    getElement("themeToggle")?.addEventListener("click", toggleTheme);
}

/* -------------------- AUTHENTICATION MODAL -------------------- */

function openAuthModal(mode = "login") {
    const modal = getElement("authModal");
    if (!modal) return;

    modal.hidden = false;
    switchAuthMode(mode);
}

function closeAuthModal() {
    const modal = getElement("authModal");
    if (modal) modal.hidden = true;
}

function switchAuthMode(mode) {
    const loginForm = getElement("loginForm");
    const registerForm = getElement("registerForm");

    if (!loginForm || !registerForm) return;

    const login = mode === "login";

    loginForm.hidden = !login;
    registerForm.hidden = login;

    getElement("showLogin")?.classList.toggle("active", login);
    getElement("showRegister")?.classList.toggle("active", !login);

    setStatus("authStatus", "");
}

function initializeAuthModal() {
    getElement("closeAuthModal")?.addEventListener(
        "click",
        closeAuthModal
    );

    getElement("showLogin")?.addEventListener("click", () => {
        switchAuthMode("login");
    });

    getElement("showRegister")?.addEventListener("click", () => {
        switchAuthMode("register");
    });

    getElement("authModal")?.addEventListener("click", event => {
        if (event.target.id === "authModal") {
            closeAuthModal();
        }
    });

    getElement("loginForm")?.addEventListener("submit", loginUser);
    getElement("registerForm")?.addEventListener("submit", registerUser);

    getElement("logoutButton")?.addEventListener("click", logoutUser);
}

async function loginUser(event) {
    event.preventDefault();

    const button = $("button[type='submit']", event.currentTarget);

    const email = getElement("loginEmail")?.value.trim();
    const password = getElement("loginPassword")?.value;

    if (!email || !password) {
        setStatus("authStatus", "Enter your email and password.", true);
        return;
    }

    setButtonLoading(button, true, "Signing in...");

    try {
        const result = await api("/api/auth/login", {
            method: "POST",
            body: { email, password }
        });

        state.user = result.user || result;
        state.authenticated = true;

        closeAuthModal();
        updateAuthenticatedInterface();

        await afterAuthentication();

        showToast("Welcome back to TESTIMONY.");
    } catch (error) {
        setStatus("authStatus", error.message, true);
    } finally {
        setButtonLoading(button, false);
    }
}

async function registerUser(event) {
    event.preventDefault();

    const button = $("button[type='submit']", event.currentTarget);

    const display_name = getElement("registerName")?.value.trim();
    const email = getElement("registerEmail")?.value.trim();
    const password = getElement("registerPassword")?.value;

    if (!display_name || !email || !password) {
        setStatus("authStatus", "Complete all required fields.", true);
        return;
    }

    if (password.length < 8) {
        setStatus("authStatus", "Password must contain at least 8 characters.", true);
        return;
    }

    setButtonLoading(button, true, "Creating account...");

    try {
        const result = await api("/api/auth/register", {
            method: "POST",
            body: { display_name, email, password }
        });

        state.user = result.user || result;
        state.authenticated = true;

        closeAuthModal();
        updateAuthenticatedInterface();

        await afterAuthentication();

        showToast("Your TESTIMONY account is ready.");
    } catch (error) {
        setStatus("authStatus", error.message, true);
    } finally {
        setButtonLoading(button, false);
    }
}

async function logoutUser() {
    try {
        await api("/api/auth/logout", {
            method: "POST"
        });
    } catch (error) {
        console.warn("Logout request:", error.message);
    }

    disconnectChatSocket();
    await endCall(false);

    state.user = null;
    state.authenticated = false;
    state.currentChat = null;
    state.messages = [];
    state.chats = [];
    state.savedPosts = [];

    updateAuthenticatedInterface();
    navigateTo("home");

    showToast("You have signed out.");
}

async function checkAuthentication() {
    try {
        const result = await api("/api/auth/me");

        state.user = result.user || result;
        state.authenticated = Boolean(state.user);

        if (state.authenticated) {
            await afterAuthentication();
        }
    } catch (error) {
        state.user = null;
        state.authenticated = false;
    }

    updateAuthenticatedInterface();
}

async function afterAuthentication() {
    updateAuthenticatedInterface();

    await Promise.allSettled([
        loadProfile(),
        loadChats(),
        loadSavedPosts(),
        loadMyPosts()
    ]);

    connectChatSocket();
}

/* -------------------- AUTHENTICATED INTERFACE -------------------- */

function updateAvatar(element, user) {
    if (!element) return;

    const avatar = getAvatar(user);
    const name = getUserName(user);

    if (avatar) {
        element.innerHTML = `<img src="${escapeHTML(avatar)}" alt="${escapeHTML(name)}">`;
    } else {
        element.textContent = initials(name);
    }
}

function updateAuthenticatedInterface() {
    const user = state.user;
    const authenticated = state.authenticated;

    const accountLabel = getElement("accountButtonLabel");
    const sidebarName = getElement("sidebarName");
    const sidebarHandle = getElement("sidebarHandle");
    const composerName = getElement("composerName");
    const profileStatus = getElement("profileAccountStatus");

    if (accountLabel) {
        accountLabel.textContent = authenticated
            ? getUserName(user)
            : "Sign in";
    }

    if (sidebarName) {
        sidebarName.textContent = authenticated
            ? getUserName(user)
            : "Welcome";
    }

    if (sidebarHandle) {
        sidebarHandle.textContent = authenticated
            ? (getUsername(user) ? `@${getUsername(user)}` : "TESTIMONY member")
            : "Your community space";
    }

    if (composerName) {
        composerName.textContent = authenticated
            ? getUserName(user)
            : "Community member";
    }

    if (profileStatus) {
        profileStatus.textContent = authenticated ? "MEMBER" : "GUEST";
    }

    ["headerAvatar", "sidebarAvatar", "composerAvatar"].forEach(id => {
        updateAvatar(getElement(id), user || {});
    });

    if (!authenticated) {
        updateAvatar(getElement("profileAvatar"), {});
        updateAvatar(getElement("profileEditAvatar"), {});
    }
}

/* -------------------- PROFILE -------------------- */

async function loadProfile() {
    if (!state.authenticated) return;

    try {
        const result = await api("/api/profile/me");
        const profile = result.user || result.profile || result;

        state.user = { ...state.user, ...profile };

        updateAuthenticatedInterface();

        const fields = {
            profileName: getUserName(profile),
            profileUsername: getUsername(profile)
                ? `@${getUsername(profile)}`
                : "",
            profileBio: profile.bio || "Tell the community a little about yourself.",
            profileDisplayName: profile.display_name || profile.name || "",
            profileUsernameInput: profile.username || "",
            profileBioInput: profile.bio || ""
        };

        Object.entries(fields).forEach(([id, value]) => {
            const element = getElement(id);
            if (element) element.value !== undefined
                ? element.value = value
                : element.textContent = value;
        });

        updateAvatar(getElement("profileAvatar"), profile);
        updateAvatar(getElement("profileEditAvatar"), profile);

        const joined = getElement("profileJoined");
        if (joined) {
            joined.textContent = profile.created_at
                ? new Date(profile.created_at).getFullYear()
                : "—";
        }

        const postCount = getElement("profilePostCount");
        if (postCount) {
            postCount.textContent = profile.post_count ?? state.posts.filter(
                post => String(post.user_id) === String(getUserId(state.user))
            ).length;
        }
    } catch (error) {
        console.warn("Profile loading:", error.message);
    }
}

function initializeProfile() {
    getElement("profileForm")?.addEventListener("submit", saveProfile);

    getElement("profilePictureInput")?.addEventListener(
        "change",
        uploadAvatar
    );

    getElement("profileBioInput")?.addEventListener("input", event => {
        const counter = getElement("bioCount");
        if (counter) counter.textContent = event.target.value.length;
    });

    $$("[data-saved-filter]").forEach(button => {
        button.addEventListener("click", () => {
            state.savedFilter = button.dataset.savedFilter;

            $$("[data-saved-filter]").forEach(tab => {
                tab.classList.toggle("active", tab === button);
            });

            renderSavedPosts();
        });
    });
}

async function saveProfile(event) {
    event.preventDefault();

    if (!state.authenticated) {
        openAuthModal();
        return;
    }

    const button = $("button[type='submit']", event.currentTarget);

    const payload = {
        display_name: getElement("profileDisplayName")?.value.trim(),
        username: getElement("profileUsernameInput")?.value.trim(),
        bio: getElement("profileBioInput")?.value.trim()
    };

    setButtonLoading(button, true, "Saving...");

    try {
        const result = await api("/api/profile", {
            method: "PATCH",
            body: payload
        });

        state.user = {
            ...state.user,
            ...(result.user || result.profile || result)
        };

        updateAuthenticatedInterface();
        await loadProfile();

        setStatus("profileFormStatus", "Profile updated successfully.");
        showToast("Profile saved.");
    } catch (error) {
        setStatus("profileFormStatus", error.message, true);
    } finally {
        setButtonLoading(button, false);
    }
}

async function uploadAvatar(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > CONFIG.maxAvatarSize) {
        setStatus("avatarUploadStatus", "Image must be 2 MB or smaller.", true);
        event.target.value = "";
        return;
    }

    if (!file.type.startsWith("image/")) {
        setStatus("avatarUploadStatus", "Choose an image file.", true);
        return;
    }

    const form = new FormData();
    form.append("file", file);

    try {
        setStatus("avatarUploadStatus", "Uploading image...");

        const result = await api("/api/profile/avatar", {
            method: "POST",
            body: form
        });

        const updated = result.user || result.profile || result;

        state.user = { ...state.user, ...updated };

        await loadProfile();
        updateAuthenticatedInterface();

        setStatus("avatarUploadStatus", "Profile picture updated.");
    } catch (error) {
        setStatus("avatarUploadStatus", error.message, true);
    } finally {
        event.target.value = "";
    }
}

/* -------------------- POSTS -------------------- */

function normalizePost(post) {
    return {
        ...post,
        id: post.id ?? post.post_id,
        author: post.author || post.display_name || post.username || "Community member",
        content: post.content || post.text || "",
        media_url: post.media_url || post.file_url || post.attachment_url || "",
        media_type: post.media_type || post.file_type || "",
        likes: Number(post.likes ?? post.like_count ?? 0),
        liked: Boolean(post.liked ?? post.is_liked ?? false),
        saved: Boolean(post.saved ?? post.is_saved ?? false)
    };
}

async function loadPosts() {
    const container = getElement("postsContainer");
    if (!container) return;

    try {
        const result = await api("/api/posts?limit=50");

        state.posts = normalizeList(result, ["posts", "items"])
            .map(normalizePost);

        renderPosts();
        renderReels();
    } catch (error) {
        container.innerHTML = `
            <div class="empty-state">
                Could not load community stories.
                <br>${escapeHTML(error.message)}
            </div>`;
    }
}

function createPostCard(post) {
    const currentUserId = getUserId(state.user);
    const ownerId = post.user_id ?? post.author_id;
    const isOwner = currentUserId != null &&
        ownerId != null &&
        String(currentUserId) === String(ownerId);

    const avatar = post.avatar_url || post.author_avatar || "";
    const author = post.author || "Community member";
    const date = formatDate(post.created_at || post.timestamp);

    let media = "";

    if (post.media_url) {
        const url = escapeHTML(post.media_url);
        const type = post.media_type || "";

        if (type.startsWith("video/") ||
            /\.(mp4|webm|mov)(\?|$)/i.test(url)) {
            media = `<video class="post-media" src="${url}" controls playsinline preload="metadata"></video>`;
        } else if (type.startsWith("audio/") ||
            /\.(mp3|wav|m4a|ogg)(\?|$)/i.test(url)) {
            media = `<audio class="post-media" src="${url}" controls preload="metadata"></audio>`;
        } else {
            media = `<img class="post-media" src="${url}" alt="Post media" loading="lazy">`;
        }
    }

    return `
        <article class="post-card" data-post-id="${escapeHTML(post.id)}">
            <div class="post-header">
                <div class="avatar">
                    ${avatar
                        ? `<img src="${escapeHTML(avatar)}" alt="">`
                        : escapeHTML(initials(author))}
                </div>

                <div class="author-info">
                    <h3>${escapeHTML(author)}</h3>
                    <span>${escapeHTML(date)}</span>
                </div>
            </div>

            <p class="post-content">${escapeHTML(post.content)}</p>

            ${media}

            <div class="post-actions">
                <button class="post-action ${post.liked ? "liked" : ""}"
                    data-action="like" data-id="${escapeHTML(post.id)}">
                    ${post.liked ? "♥ Liked" : "♡ Like"} · ${post.likes}
                </button>

                <button class="post-action ${post.saved ? "saved" : ""}"
                    data-action="save" data-id="${escapeHTML(post.id)}">
                    ${post.saved ? "✓ Saved" : "☆ Save"}
                </button>

                ${isOwner ? `
                    <button class="post-action"
                        data-action="delete" data-id="${escapeHTML(post.id)}">
                        Delete
                    </button>` : ""}
            </div>
        </article>`;
}

function renderPosts() {
    const container = getElement("postsContainer");
    if (!container) return;

    const query = getElement("feedSearch")?.value.trim().toLowerCase() || "";

    const filtered = state.posts.filter(post => {
        const text = `${post.content} ${post.author}`.toLowerCase();
        return text.includes(query);
    });

    if (!filtered.length) {
        container.innerHTML = `
            <div class="empty-state">
                ${query ? "No matching stories found." : "No community stories yet. Be the first to share."}
            </div>`;
        return;
    }

    container.innerHTML = filtered.map(createPostCard).join("");
}

async function publishPost(event) {
    event.preventDefault();

    if (!state.authenticated) {
        openAuthModal();
        return;
    }

    const text = getElement("postText")?.value.trim();
    const file = getElement("postMedia")?.files?.[0];

    if (!text && !file) {
        setStatus("postFormStatus", "Write something or select media.", true);
        return;
    }

    if (file && file.size > CONFIG.maxPostMediaSize) {
        setStatus("postFormStatus", "The selected file is too large.", true);
        return;
    }

    const button = $("button[type='submit']", event.currentTarget);
    setButtonLoading(button, true, "Publishing...");

    try {
        const form = new FormData();

        form.append("content", text || "");

        if (file) {
            form.append("file", file);
        }

        await api("/api/posts", {
            method: "POST",
            body: form
        });

        getElement("postText").value = "";
        getElement("postMedia").value = "";
        getElement("postMediaPreview").hidden = true;
        getElement("postMediaPreview").innerHTML = "";

        setStatus("postFormStatus", "Your story has been published.");

        await loadPosts();
        await loadMyPosts();

        showToast("Your story is now part of the community.");
    } catch (error) {
        setStatus("postFormStatus", error.message, true);
    } finally {
        setButtonLoading(button, false);
    }
}

async function likePost(id) {
    if (!state.authenticated) {
        openAuthModal();
        return;
    }

    try {
        await api(`/api/posts/${encodeURIComponent(id)}/like`, {
            method: "POST"
        });

        const post = state.posts.find(item => String(item.id) === String(id));

        if (post) {
            post.liked = !post.liked;
            post.likes += post.liked ? 1 : -1;
        }

        renderPosts();
    } catch (error) {
        showToast(error.message);
    }
}

async function savePost(id) {
    if (!state.authenticated) {
        openAuthModal();
        return;
    }

    const post = state.posts.find(item => String(item.id) === String(id));

    try {
        if (post?.saved) {
            await api(`/api/posts/${encodeURIComponent(id)}/save`, {
                method: "DELETE"
            });
            post.saved = false;
            showToast("Post removed from saved items.");
        } else {
            await api(`/api/posts/${encodeURIComponent(id)}/save`, {
                method: "POST"
            });
            if (post) post.saved = true;
            showToast("Post saved.");
        }

        renderPosts();
        await loadSavedPosts();
    } catch (error) {
        showToast(error.message);
    }
}

async function deletePost(id) {
    if (!confirm("Delete this post?")) return;

    try {
        await api(`/api/posts/${encodeURIComponent(id)}`, {
            method: "DELETE"
        });

        state.posts = state.posts.filter(
            post => String(post.id) !== String(id)
        );

        renderPosts();
        showToast("Post deleted.");
    } catch (error) {
        showToast(error.message);
    }
}

function initializePosts() {
    getElement("postForm")?.addEventListener("submit", publishPost);

    getElement("feedSearch")?.addEventListener("input", renderPosts);

    getElement("postMedia")?.addEventListener("change", event => {
        const file = event.target.files?.[0];
        const preview = getElement("postMediaPreview");

        if (!file || !preview) return;

        const url = URL.createObjectURL(file);

        preview.hidden = false;

        if (file.type.startsWith("video/")) {
            preview.innerHTML = `<video src="${url}" controls></video>`;
        } else if (file.type.startsWith("audio/")) {
            preview.innerHTML = `<audio src="${url}" controls></audio>`;
        } else {
            preview.innerHTML = `<img src="${url}" alt="Selected media">`;
        }
    });

    getElement("postsContainer")?.addEventListener("click", event => {
        const button = event.target.closest("[data-action]");
        if (!button) return;

        const { action, id } = button.dataset;

        if (action === "like") likePost(id);
        if (action === "save") savePost(id);
        if (action === "delete") deletePost(id);
    });
}

/* -------------------- SAVED POSTS -------------------- */

async function loadSavedPosts() {
    if (!state.authenticated) return;

    try {
        const result = await api("/api/saved?kind=all");

        state.savedPosts = normalizeList(result, [
            "posts",
            "saved",
            "items"
        ]).map(normalizePost);

        renderSavedPosts();

        const count = getElement("profileSavedCount");
        if (count) count.textContent = state.savedPosts.length;
    } catch (error) {
        console.warn("Saved posts:", error.message);
    }
}

function renderSavedPosts() {
    const container = getElement("savedItemsContainer");
    if (!container) return;

    let items = state.savedPosts;

    if (state.savedFilter === "post") {
        items = items.filter(item =>
            !String(item.media_type || "").startsWith("video/")
        );
    }

    if (state.savedFilter === "reel") {
        items = items.filter(item =>
            String(item.media_type || "").startsWith("video/")
        );
    }

    if (!items.length) {
        container.innerHTML = `<div class="empty-state">No saved items found.</div>`;
        return;
    }

    container.innerHTML = items.map(post => `
        <article class="saved-card">
            <strong>${escapeHTML(post.author)}</strong>
            <p>${escapeHTML(post.content)}</p>
            ${post.media_url ? (
                String(post.media_type).startsWith("video/")
                    ? `<video src="${escapeHTML(post.media_url)}" controls playsinline></video>`
                    : `<img class="post-media" src="${escapeHTML(post.media_url)}" alt="Saved media">`
            ) : ""}
            <small>${escapeHTML(formatDate(post.created_at))}</small>
            <br>
            <button data-unsave="${escapeHTML(post.id)}">Remove from saved</button>
        </article>
    `).join("");
}

async function removeSavedPost(id) {
    try {
        await api(`/api/posts/${encodeURIComponent(id)}/save`, {
            method: "DELETE"
        });

        state.savedPosts = state.savedPosts.filter(
            post => String(post.id) !== String(id)
        );

        const post = state.posts.find(
            item => String(item.id) === String(id)
        );

        if (post) post.saved = false;

        renderSavedPosts();
        renderPosts();

        showToast("Removed from saved items.");
    } catch (error) {
        showToast(error.message);
    }
}

async function loadMyPosts() {
    if (!state.authenticated) return;

    const container = getElement("profilePostsContainer");
    if (!container) return;

    try {
        const result = await api("/api/posts?limit=100");

        const userId = getUserId(state.user);

        const posts = normalizeList(result, ["posts", "items"])
            .map(normalizePost)
            .filter(post =>
                String(post.user_id ?? post.author_id) === String(userId)
            );

        container.innerHTML = posts.length
            ? posts.map(createPostCard).join("")
            : `<div class="empty-state">You have not published any posts yet.</div>`;
    } catch (error) {
        container.innerHTML = `<div class="empty-state">Could not load your posts.</div>`;
    }
}

/* -------------------- REELS -------------------- */

function renderReels() {
    const container = getElement("reelsContainer");
    if (!container) return;

    const videos = state.posts.filter(post =>
        post.media_url &&
        (
            String(post.media_type).startsWith("video/") ||
            /\.(mp4|webm|mov)(\?|$)/i.test(post.media_url)
        )
    );

    if (!videos.length) {
        container.innerHTML = `<div class="empty-state">No video posts yet.</div>`;
        return;
    }

    container.innerHTML = videos.map(post => `
        <article class="reel-card">
            <video src="${escapeHTML(post.media_url)}"
                controls playsinline preload="metadata"></video>
            <p>${escapeHTML(post.content)}</p>
            <small>${escapeHTML(post.author)}</small>
        </article>
    `).join("");
}

/* -------------------- DISCOVERY -------------------- */

function openDiscoveryModule(moduleName) {
    navigateTo("discovery");

    const module = getElement(`module-${moduleName}`);

    if (module) {
        module.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

        module.classList.add("module-highlight");

        setTimeout(() => {
            module.classList.remove("module-highlight");
        }, 1800);
    }

    if (moduleName === "people") {
        loadPeople("");
    }
}

function initializeDiscovery() {
    $$("[data-module]").forEach(button => {
        button.addEventListener("click", () => {
            openDiscoveryModule(button.dataset.module);
        });
    });

    $$("[data-discovery]").forEach(button => {
        button.addEventListener("click", () => {
            const module = button.dataset.discovery;
            openDiscoveryModule(module === "ai" ? "ai" : module);
        });
    });

    getElement("peopleSearch")?.addEventListener("input", event => {
        clearTimeout(state.peopleSearchTimer);

        state.peopleSearchTimer = setTimeout(() => {
            loadPeople(event.target.value.trim());
        }, 350);
    });
}

async function loadPeople(query = "") {
    const container = getElement("peopleResults");
    if (!container) return;

    try {
        const result = await api(
            `/api/discover/people?q=${encodeURIComponent(query)}`
        );

        state.people = normalizeList(result, [
            "people",
            "users",
            "results"
        ]);

        renderPeople();
    } catch (error) {
        container.innerHTML = `<div class="empty-state">${escapeHTML(error.message)}</div>`;
    }
}

function renderPeople() {
    const container = getElement("peopleResults");
    if (!container) return;

    if (!state.people.length) {
        container.innerHTML = `<div class="empty-state">No members found.</div>`;
        return;
    }

    container.innerHTML = state.people.map(person => {
        const id = getUserId(person);
        const name = getUserName(person);
        const avatar = getAvatar(person);

        return `
            <article class="person-card">
                <div class="person-avatar">
                    ${avatar
                        ? `<img src="${escapeHTML(avatar)}" alt="">`
                        : escapeHTML(initials(name))}
                </div>

                <div class="person-info">
                    <strong>${escapeHTML(name)}</strong>
                    <small>${person.username ? "@" + escapeHTML(person.username) : "TESTIMONY member"}</small>
                </div>

                <button type="button" data-start-chat="${escapeHTML(id)}">
                    Message
                </button>
            </article>`;
    }).join("");
}

/* -------------------- GLOBAL SEARCH -------------------- */

function initializeGlobalSearch() {
    getElement("globalSearch")?.addEventListener("input", event => {
        clearTimeout(state.searchTimer);

        state.searchTimer = setTimeout(() => {
            const query = event.target.value.trim();

            if (query) {
                navigateTo("discovery");

                const peopleInput = getElement("peopleSearch");
                if (peopleInput) peopleInput.value = query;

                loadPeople(query);
            }
        }, 450);
    });
}

/* -------------------- AI COUNCIL -------------------- */

function initializeCouncil() {
    getElement("councilForm")?.addEventListener(
        "submit",
        askCouncil
    );
}

async function askCouncil(event) {
    event.preventDefault();

    const question = getElement("councilQuestion")?.value.trim();
    const output = getElement("councilOutput");
    const button = $("button[type='submit']", event.currentTarget);

    if (!question) return;

    setButtonLoading(button, true, "Consulting Council...");
    setStatus("councilStatus", "The Council is considering your question.");

    if (output) {
        output.innerHTML = `<div class="empty-state">Preparing perspectives...</div>`;
    }

    try {
        const result = await api("/api/council", {
            method: "POST",
            body: { question }
        });

        renderCouncil(result);

        setStatus("councilStatus", "Council session completed.");
    } catch (error) {
        setStatus("councilStatus", error.message, true);

        if (output) {
            output.innerHTML = `<div class="empty-state">Council request failed.</div>`;
        }
    } finally {
        setButtonLoading(button, false);
    }
}

function renderCouncil(result) {
    const output = getElement("councilOutput");
    if (!output) return;

    const members = normalizeList(result, ["members", "responses"]);

    const responses = members.map(member => `
        <article class="council-member-response">
            <h4>${escapeHTML(member.name || member.title || member.role || "Council member")}</h4>
            <p>${escapeHTML(member.response || member.content || member.message || member.analysis || "")}</p>
        </article>
    `).join("");

    output.innerHTML = `
        ${responses}
        ${result.summary ? `
            <article class="council-member-response">
                <h4>COUNCIL SUMMARY</h4>
                <p>${escapeHTML(result.summary)}</p>
            </article>` : ""}
    `;
}

/* =========================================================
   TESTIMONY CONNECT — CHAT SYSTEM
   ========================================================= */

/* -------------------- CHAT INITIALIZATION -------------------- */

function initializeChat() {
    getElement("chatForm")?.addEventListener("submit", sendChatMessage);

    getElement("chatMessageInput")?.addEventListener("input", handleTyping);

    getElement("chatSearch")?.addEventListener("input", event => {
        clearTimeout(state.chatSearchTimer);

        state.chatSearchTimer = setTimeout(() => {
            filterChatList(event.target.value.trim());
        }, 200);
    });

    getElement("chatPeopleSearch")?.addEventListener("input", event => {
        clearTimeout(state.peopleSearchTimer);

        state.peopleSearchTimer = setTimeout(() => {
            searchChatPeople(event.target.value.trim());
        }, 350);
    });

    getElement("newChatButton")?.addEventListener("click", () => {
        getElement("chatPeopleSearch")?.focus();
        getElement("chatPeopleSearch")?.scrollIntoView({
            behavior: "smooth",
            block: "center"
        });
    });

    getElement("chatPeopleResults")?.addEventListener("click", event => {
        const button = event.target.closest("[data-start-chat]");
        if (!button) return;

        startConversation(button.dataset.startChat);
    });

    getElement("peopleResults")?.addEventListener("click", event => {
        const button = event.target.closest("[data-start-chat]");
        if (!button) return;

        startConversation(button.dataset.startChat);
    });

    getElement("chatList")?.addEventListener("click", event => {
        const item = event.target.closest("[data-chat-user]");
        if (!item) return;

        openConversation(item.dataset.chatUser);
    });

    getElement("voiceCallButton")?.addEventListener("click", () => {
        startCall("audio");
    });

    getElement("videoCallButton")?.addEventListener("click", () => {
        startCall("video");
    });

    getElement("declineCallButton")?.addEventListener("click", () => {
        endCall(true);
    });

    getElement("acceptCallButton")?.addEventListener("click", acceptIncomingCall);
    getElement("muteCallButton")?.addEventListener("click", toggleCallMute);
    getElement("cameraCallButton")?.addEventListener("click", toggleCallCamera);

    getElement("chatMessages")?.addEventListener("click", event => {
        const button = event.target.closest("[data-message-action]");
        if (!button) return;
    });
}

/* -------------------- CHAT LIST -------------------- */

async function loadChats() {
    const container = getElement("chatList");
    if (!container) return;

    if (!state.authenticated) {
        container.innerHTML = `<div class="empty-state">Sign in to load your conversations.</div>`;
        return;
    }

    try {
        const result = await api("/api/chats");

        state.chats = normalizeList(result, [
            "chats",
            "conversations",
            "items"
        ]);

        renderChats();
        updateUnreadBadge();
    } catch (error) {
        container.innerHTML = `<div class="empty-state">${escapeHTML(error.message)}</div>`;
    }
}

function getChatUser(chat) {
    return chat.other_user ||
        chat.user ||
        chat.recipient ||
        chat.member ||
        chat;
}

function getChatUserId(chat) {
    const user = getChatUser(chat);

    return chat.other_user_id ??
        chat.user_id ??
        chat.receiver_id ??
        getUserId(user);
}

function getChatPreview(chat) {
    return chat.last_message?.text ||
        chat.last_message ||
        chat.last_message_text ||
        "Start a conversation";
}

function renderChats() {
    const container = getElement("chatList");
    if (!container) return;

    if (!state.chats.length) {
        container.innerHTML = `<div class="empty-state">No conversations yet. Find a member to start chatting.</div>`;
        return;
    }

    container.innerHTML = state.chats.map(chat => {
        const user = getChatUser(chat);
        const id = getChatUserId(chat);
        const name = getUserName(user);
        const avatar = getAvatar(user);
        const online = state.onlineUsers.has(String(id)) ||
            Boolean(user.is_online || user.online);

        const unread = Number(chat.unread_count || 0);

        return `
            <button class="chat-person-item ${String(state.currentChat?.id) === String(id) ? "active" : ""}"
                type="button" data-chat-user="${escapeHTML(id)}">

                <div class="chat-person-avatar">
                    ${avatar
                        ? `<img src="${escapeHTML(avatar)}" alt="">`
                        : escapeHTML(initials(name))}
                </div>

                <div class="chat-person-copy">
                    <strong>${escapeHTML(name)}</strong>
                    <small>${escapeHTML(getChatPreview(chat))}</small>
                </div>

                ${online ? '<span class="online-dot"></span>' : ""}

                ${unread ? `<small>${unread}</small>` : ""}
            </button>`;
    }).join("");
}

function filterChatList(query) {
    $$(".chat-person-item", getElement("chatList")).forEach(item => {
        const visible = item.textContent.toLowerCase().includes(query.toLowerCase());
        item.hidden = !visible;
    });
}

/* -------------------- SEARCH PEOPLE FOR CHAT -------------------- */

async function searchChatPeople(query) {
    const container = getElement("chatPeopleResults");
    if (!container) return;

    if (!query) {
        container.innerHTML = "";
        return;
    }

    if (!state.authenticated) {
        container.innerHTML = `<div class="empty-state">Sign in to find members.</div>`;
        return;
    }

    try {
        const result = await api(
            `/api/discover/people?q=${encodeURIComponent(query)}`
        );

        const people = normalizeList(result, [
            "people",
            "users",
            "results"
        ]);

        if (!people.length) {
            container.innerHTML = `<div class="empty-state">No members found.</div>`;
            return;
        }

        container.innerHTML = people.map(person => {
            const id = getUserId(person);
            const name = getUserName(person);
            const avatar = getAvatar(person);

            return `
                <button class="chat-person-item"
                    type="button"
                    data-start-chat="${escapeHTML(id)}">

                    <div class="chat-person-avatar">
                        ${avatar
                            ? `<img src="${escapeHTML(avatar)}" alt="">`
                            : escapeHTML(initials(name))}
                    </div>

                    <div class="chat-person-copy">
                        <strong>${escapeHTML(name)}</strong>
                        <small>${person.username ? "@" + escapeHTML(person.username) : "Member"}</small>
                    </div>
                </button>`;
        }).join("");
    } catch (error) {
        container.innerHTML = `<div class="empty-state">${escapeHTML(error.message)}</div>`;
    }
}

/* -------------------- OPEN CONVERSATION -------------------- */

async function startConversation(userId) {
    if (!state.authenticated) {
        openAuthModal();
        return;
    }

    const person = state.people.find(
        item => String(getUserId(item)) === String(userId)
    );

    const chatPerson = state.chats.find(
        item => String(getChatUserId(item)) === String(userId)
    );

    state.currentChat = {
        id: userId,
        user: person || getChatUser(chatPerson || {}) || {},
        name: getUserName(person || getChatUser(chatPerson || {}))
    };

    await openConversation(userId);
}

async function openConversation(userId) {
    if (!state.authenticated) {
        openAuthModal();
        return;
    }

    let chat = state.chats.find(
        item => String(getChatUserId(item)) === String(userId)
    );

    let person = state.people.find(
        item => String(getUserId(item)) === String(userId)
    );

    const user = person || getChatUser(chat || {}) || {};

    state.currentChat = {
        id: userId,
        user,
        name: getUserName(user)
    };

    getElement("chatEmpty").hidden = true;
    getElement("chatActive").hidden = false;

    getElement("chatHeaderName").textContent = state.currentChat.name;

    const presence = getElement("chatPresence");
    if (presence) {
        presence.textContent = state.onlineUsers.has(String(userId))
            ? "online"
            : "offline";
    }

    updateAvatar(getElement("chatHeaderAvatar"), user);

    renderChats();

    await loadMessages(userId);
}

/* -------------------- MESSAGE HISTORY -------------------- */

function normalizeMessage(message) {
    return {
        ...message,
        id: message.id ?? message.message_id,
        sender_id: message.sender_id ?? message.from_user_id,
        receiver_id: message.receiver_id ?? message.to_user_id,
        text: message.text ?? message.content ?? "",
        created_at: message.created_at ?? message.timestamp,
        read_at: message.read_at ?? null
    };
}

async function loadMessages(userId) {
    const container = getElement("chatMessages");
    if (!container) return;

    container.innerHTML = `<div class="empty-state">Loading messages...</div>`;

    try {
        const result = await api(
            `/api/messages/${encodeURIComponent(userId)}`
        );

        state.messages = normalizeList(result, [
            "messages",
            "items"
        ]).map(normalizeMessage);

        renderMessages();

        if (state.socketConnected) {
            sendSocketEvent({
                type: "read_receipt",
                to: userId
            });
        }

        await loadChats();
    } catch (error) {
        container.innerHTML = `<div class="empty-state">${escapeHTML(error.message)}</div>`;
    }
}

/* -------------------- MESSAGE RENDERING -------------------- */

function renderMessages() {
    const container = getElement("chatMessages");
    if (!container) return;

    if (!state.messages.length) {
        container.innerHTML = `<div class="empty-state">This is the beginning of your conversation.</div>`;
        return;
    }

    const myId = String(getUserId(state.user));

    container.innerHTML = state.messages.map(message => {
        const mine = String(message.sender_id) === myId;

        const status = mine
            ? (message.read_at ? "Seen" : "Sent")
            : "";

        return `
            <article class="message-row ${mine ? "mine" : ""}"
                data-message-id="${escapeHTML(message.id)}">

                <p>${escapeHTML(message.text)}</p>

                <small>
                    ${escapeHTML(formatTime(message.created_at))}
                    ${status ? " · " + status : ""}
                </small>
            </article>`;
    }).join("");

    container.scrollTop = container.scrollHeight;
}

/* -------------------- SEND MESSAGE -------------------- */

async function sendChatMessage(event) {
    event.preventDefault();

    if (!state.authenticated) {
        openAuthModal();
        return;
    }

    if (!state.currentChat) {
        showToast("Choose a conversation first.");
        return;
    }

    const input = getElement("chatMessageInput");
    const text = input?.value.trim();

    if (!text) return;

    const button = $("button[type='submit']", event.currentTarget);
    button.disabled = true;

    try {
        const result = await api("/api/messages", {
            method: "POST",
            body: {
                receiver_id: state.currentChat.id,
                text
            }
        });

        const message = normalizeMessage(
            result.message || result
        );

        if (message.id != null) {
            const exists = state.messages.some(
                item => String(item.id) === String(message.id)
            );

            if (!exists) {
                state.messages.push(message);
            }
        } else {
            await loadMessages(state.currentChat.id);
        }

        input.value = "";
        renderMessages();

        await loadChats();
    } catch (error) {
        showToast(error.message);
    } finally {
        button.disabled = false;
        input?.focus();
    }
}

/* -------------------- WEBSOCKET CONNECTION -------------------- */

function getWebSocketURL() {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";

    return `${protocol}//${location.host}${CONFIG.websocketPath}`;
}

function connectChatSocket() {
    if (!state.authenticated || state.socket) return;

    try {
        const socket = new WebSocket(getWebSocketURL());

        state.socket = socket;

        socket.addEventListener("open", () => {
            state.socketConnected = true;
            state.reconnectAttempts = 0;

            console.info("TESTIMONY Connect: WebSocket connected.");

            if (state.currentChat) {
                sendSocketEvent({
                    type: "read_receipt",
                    to: state.currentChat.id
                });
            }
        });

        socket.addEventListener("message", event => {
            let data;

            try {
                data = JSON.parse(event.data);
            } catch (error) {
                console.warn("Invalid WebSocket event.");
                return;
            }

            handleSocketEvent(data);
        });

        socket.addEventListener("close", () => {
            state.socketConnected = false;
            state.socket = null;

            scheduleSocketReconnect();
        });

        socket.addEventListener("error", error => {
            console.warn("TESTIMONY WebSocket error:", error);
        });
    } catch (error) {
        console.warn("Could not connect WebSocket:", error);
        scheduleSocketReconnect();
    }
}

function disconnectChatSocket() {
    clearTimeout(state.reconnectTimer);

    if (state.socket) {
        state.socket.onclose = null;
        state.socket.close();
        state.socket = null;
    }

    state.socketConnected = false;
}

function scheduleSocketReconnect() {
    if (!state.authenticated) return;

    clearTimeout(state.reconnectTimer);

    const delay = Math.min(
        1000 * Math.pow(2, state.reconnectAttempts),
        30000
    );

    state.reconnectAttempts++;

    state.reconnectTimer = setTimeout(() => {
        if (state.authenticated && !state.socket) {
            connectChatSocket();
        }
    }, delay);
}

function sendSocketEvent(payload) {
    if (
        !state.socket ||
        state.socket.readyState !== WebSocket.OPEN
    ) {
        return false;
    }

    state.socket.send(JSON.stringify(payload));
    return true;
}

/* -------------------- HANDLE REAL-TIME EVENTS -------------------- */

function handleSocketEvent(data) {
    switch (data.type) {
        case "message":
            receiveMessage(data);
            break;

        case "typing":
            handleTypingEvent(data);
            break;

        case "presence":
            handlePresenceEvent(data);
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
            handleIceCandidate(data);
            break;

        case "call_end":
        case "call_decline":
            handleRemoteCallEnd(data);
            break;

        case "error":
            showToast(data.message || "Connection error.");
            break;

        default:
            console.info("TESTIMONY event:", data.type);
    }
}

/* -------------------- RECEIVE MESSAGE -------------------- */

function receiveMessage(data) {
    const message = normalizeMessage(data.message || data);

    if (message.id != null) {
        const exists = state.messages.some(
            item => String(item.id) === String(message.id)
        );

        if (exists) return;
    }

    const senderId = message.sender_id;

    if (
        state.currentChat &&
        String(senderId) === String(state.currentChat.id)
    ) {
        state.messages.push(message);
        renderMessages();

        sendSocketEvent({
            type: "read_receipt",
            to: senderId
        });
    } else {
        state.unreadMessages++;
        updateUnreadBadge();

        showToast("You received a new message.");
    }

    loadChats();
}

/* -------------------- TYPING INDICATOR -------------------- */

function handleTyping() {
    if (!state.currentChat || !state.socketConnected) return;

    sendSocketEvent({
        type: "typing",
        to: state.currentChat.id,
        typing: true
    });

    clearTimeout(state.typingTimer);

    state.typingTimer = setTimeout(() => {
        sendSocketEvent({
            type: "typing",
            to: state.currentChat.id,
            typing: false
        });
    }, 1200);
}

function handleTypingEvent(data) {
    const userId = String(data.user_id ?? data.from ?? "");

    if (!state.currentChat ||
        userId !== String(state.currentChat.id)) {
        return;
    }

    const indicator = getElement("typingIndicator");
    if (!indicator) return;

    indicator.textContent = data.typing
        ? `${state.currentChat.name} is typing...`
        : "";
}

/* -------------------- ONLINE / OFFLINE PRESENCE -------------------- */

function handlePresenceEvent(data) {
    const userId = String(data.user_id ?? data.id ?? "");
    if (!userId) return;

    const online = Boolean(data.online ?? data.is_online);

    if (online) {
        state.onlineUsers.add(userId);
    } else {
        state.onlineUsers.delete(userId);
    }

    if (
        state.currentChat &&
        String(state.currentChat.id) === userId
    ) {
        const presence = getElement("chatPresence");

        if (presence) {
            presence.textContent = online ? "online" : "offline";
        }
    }

    renderChats();
}

/* -------------------- READ RECEIPTS -------------------- */

function handleReadReceipt(data) {
    const readerId = String(
        data.reader_id ??
        data.user_id ??
        data.from ??
        ""
    );

    const myId = String(getUserId(state.user));

    if (readerId && readerId !== myId) {
        state.messages.forEach(message => {
            if (String(message.sender_id) === myId) {
                message.read_at = message.read_at || new Date().toISOString();
            }
        });

        renderMessages();
    }

    if (data.unread_count !== undefined) {
        state.unreadMessages = Number(data.unread_count);
        updateUnreadBadge();
    }
}

/* -------------------- UNREAD BADGE -------------------- */

function updateUnreadBadge() {
    const badge = getElement("chatUnreadBadge");
    if (!badge) return;

    const unreadFromChats = state.chats.reduce(
        (total, chat) => total + Number(chat.unread_count || 0),
        0
    );

    const count = Math.max(state.unreadMessages, unreadFromChats);

    badge.hidden = count <= 0;
    badge.textContent = count > 99 ? "99+" : String(count);
}

/* =========================================================
   VOICE AND VIDEO CALLS — WEBRTC
   ========================================================= */

/* -------------------- START OUTGOING CALL -------------------- */

async function startCall(mode = "audio") {
    if (!state.authenticated) {
        openAuthModal();
        return;
    }

    if (!state.currentChat) {
        showToast("Open a conversation before calling.");
        return;
    }

    if (state.call.active) {
        showToast("A call is already active.");
        return;
    }

    try {
        const constraints = {
            audio: true,
            video: mode === "video"
        };

        const stream = await navigator.mediaDevices.getUserMedia(
            constraints
        );

        state.call.active = true;
        state.call.incoming = false;
        state.call.mode = mode;
        state.call.remoteUserId = state.currentChat.id;
        state.call.localStream = stream;

        openCallModal(mode, `Calling ${state.currentChat.name}...`);

        const localVideo = getElement("localVideo");
        if (localVideo && mode === "video") {
            localVideo.srcObject = stream;
        }

        await createPeerConnection();

        stream.getTracks().forEach(track => {
            state.call.peer.addTrack(track, stream);
        });

        state.call.makingOffer = true;

        const offer = await state.call.peer.createOffer();

        await state.call.peer.setLocalDescription(offer);

        sendSocketEvent({
            type: "call_offer",
            to: state.call.remoteUserId,
            mode,
            description: state.call.peer.localDescription
        });
    } catch (error) {
        console.error("Call error:", error);

        await endCall(false);

        showToast(
            error.name === "NotAllowedError"
                ? "Allow microphone or camera permission to make a call."
                : "Could not start the call."
        );
    } finally {
        state.call.makingOffer = false;
    }
}

/* -------------------- INCOMING CALL -------------------- */

function handleIncomingCall(data) {
    if (state.call.active) {
        sendSocketEvent({
            type: "call_decline",
            to: data.from_user_id || data.user_id
        });
        return;
    }

    state.call.incoming = true;
    state.call.active = false;

    state.call.mode = data.mode || "audio";
    state.call.remoteUserId =
        data.from_user_id ??
        data.user_id ??
        data.from;

    state.call.pendingOffer = data.description || data.offer;

    const callerName =
        data.display_name ||
        data.name ||
        "TESTIMONY member";

    openCallModal(
        state.call.mode,
        `${callerName} is calling you...`
    );

    const accept = getElement("acceptCallButton");
    if (accept) accept.hidden = false;

    const end = getElement("declineCallButton");
    if (end) end.textContent = "Decline";
}

async function acceptIncomingCall() {
    if (!state.call.pendingOffer) return;

    try {
        const constraints = {
            audio: true,
            video: state.call.mode === "video"
        };

        const stream = await navigator.mediaDevices.getUserMedia(
            constraints
        );

        state.call.active = true;
        state.call.incoming = false;
        state.call.localStream = stream;

        const accept = getElement("acceptCallButton");
        if (accept) accept.hidden = true;

        const localVideo = getElement("localVideo");

        if (localVideo && state.call.mode === "video") {
            localVideo.srcObject = stream;
        }

        await createPeerConnection();

        stream.getTracks().forEach(track => {
            state.call.peer.addTrack(track, stream);
        });

        await state.call.peer.setRemoteDescription(
            new RTCSessionDescription(state.call.pendingOffer)
        );

        const answer = await state.call.peer.createAnswer();

        await state.call.peer.setLocalDescription(answer);

        sendSocketEvent({
            type: "call_answer",
            to: state.call.remoteUserId,
            description: state.call.peer.localDescription
        });

        state.call.pendingOffer = null;

        updateCallStatus("Connecting...");
    } catch (error) {
        console.error("Accept call error:", error);

        await endCall(true);

        showToast("Could not accept the call.");
    }
}

/* -------------------- PEER CONNECTION -------------------- */

async function createPeerConnection() {
    const peer = new RTCPeerConnection({
        iceServers: CONFIG.iceServers
    });

    state.call.peer = peer;

    state.call.remoteStream = new MediaStream();

    peer.ontrack = event => {
        event.streams[0]?.getTracks().forEach(track => {
            state.call.remoteStream.addTrack(track);
        });

        const remoteVideo = getElement("remoteVideo");
        if (remoteVideo) {
            remoteVideo.srcObject = state.call.remoteStream;
        }

        getElement("callAudioOnly").hidden = true;
    };

    peer.onicecandidate = event => {
        if (!event.candidate) return;

        sendSocketEvent({
            type: "ice_candidate",
            to: state.call.remoteUserId,
            candidate: event.candidate
        });
    };

    peer.onconnectionstatechange = () => {
        const status = peer.connectionState;

        if (status === "connected") {
            updateCallStatus("Connected");
        }

        if (status === "connecting") {
            updateCallStatus("Connecting...");
        }

        if (status === "disconnected") {
            updateCallStatus("Connection interrupted...");
        }

        if (status === "failed") {
            updateCallStatus("Connection failed. Check network availability.");
        }

        if (status === "closed") {
            updateCallStatus("Call ended.");
        }
    };

    peer.onnegotiationneeded = async () => {
        if (!state.call.active || state.call.incoming) return;
    };

    return peer;
}

/* -------------------- HANDLE CALL ANSWER -------------------- */

async function handleCallAnswer(data) {
    if (!state.call.peer) return;

    const description = data.description || data.answer;

    if (!description) return;

    try {
        await state.call.peer.setRemoteDescription(
            new RTCSessionDescription(description)
        );

        updateCallStatus("Connecting...");
    } catch (error) {
        console.error("Call answer error:", error);
    }
}

/* -------------------- HANDLE ICE CANDIDATE -------------------- */

async function handleIceCandidate(data) {
    if (!state.call.peer) return;

    const candidate = data.candidate;

    if (!candidate) return;

    try {
        await state.call.peer.addIceCandidate(
            new RTCIceCandidate(candidate)
        );
    } catch (error) {
        console.warn("ICE candidate error:", error);
    }
}

/* -------------------- CALL MODAL -------------------- */

function openCallModal(mode, status) {
    const modal = getElement("callModal");
    if (!modal) return;

    modal.hidden = false;

    getElement("callTitle").textContent =
        mode === "video" ? "Video call" : "Voice call";

    updateCallStatus(status);

    getElement("callAudioOnly").hidden = mode === "video";
}

function updateCallStatus(message) {
    const element = getElement("callState");
    if (element) element.textContent = message;
}

/* -------------------- MUTE AND CAMERA -------------------- */

function toggleCallMute() {
    const stream = state.call.localStream;
    if (!stream) return;

    const tracks = stream.getAudioTracks();

    if (!tracks.length) return;

    const enabled = !tracks[0].enabled;

    tracks.forEach(track => {
        track.enabled = enabled;
    });

    const button = getElement("muteCallButton");
    if (button) button.textContent = enabled ? "Mic on" : "Mic off";
}

function toggleCallCamera() {
    const stream = state.call.localStream;
    if (!stream) return;

    const tracks = stream.getVideoTracks();

    if (!tracks.length) return;

    const enabled = !tracks[0].enabled;

    tracks.forEach(track => {
        track.enabled = enabled;
    });

    const button = getElement("cameraCallButton");
    if (button) button.textContent = enabled ? "Camera on" : "Camera off";
}

/* -------------------- END CALL -------------------- */

async function endCall(notifyRemote = true) {
    const remoteUserId = state.call.remoteUserId;

    if (notifyRemote && remoteUserId) {
        sendSocketEvent({
            type: "call_end",
            to: remoteUserId
        });
    }

    if (state.call.peer) {
        state.call.peer.ontrack = null;
        state.call.peer.onicecandidate = null;
        state.call.peer.close();
    }

    if (state.call.localStream) {
        state.call.localStream.getTracks().forEach(track => {
            track.stop();
        });
    }

    if (state.call.remoteStream) {
        state.call.remoteStream.getTracks().forEach(track => {
            track.stop();
        });
    }

    const localVideo = getElement("localVideo");
    const remoteVideo = getElement("remoteVideo");

    if (localVideo) localVideo.srcObject = null;
    if (remoteVideo) remoteVideo.srcObject = null;

    const modal = getElement("callModal");
    if (modal) modal.hidden = true;

    state.call = {
        active: false,
        incoming: false,
        mode: "audio",
        peer: null,
        localStream: null,
        remoteStream: null,
        remoteUserId: null,
        pendingOffer: null,
        makingOffer: false,
        ignoreOffer: false
    };
}

function handleRemoteCallEnd() {
    endCall(false);
    showToast("The call has ended.");
}

/* =========================================================
   MEDIA PREVIEW, EVENTS AND APPLICATION STARTUP
   ========================================================= */

/* -------------------- SAVED ITEMS EVENTS -------------------- */

function initializeSavedItems() {
    getElement("savedItemsContainer")?.addEventListener("click", event => {
        const button = event.target.closest("[data-unsave]");
        if (!button) return;

        removeSavedPost(button.dataset.unsave);
    });
}

/* -------------------- STORY PLACEHOLDER -------------------- */

function initializeStoryButton() {
    getElement("storyComingSoon")?.addEventListener("click", () => {
        showToast("Stories will arrive in a future TESTIMONY release.");
    });
}

/* -------------------- CONNECTION STATUS -------------------- */

window.addEventListener("online", () => {
    showToast("Internet connection restored.");

    if (state.authenticated && !state.socket) {
        connectChatSocket();
    }

    loadPosts();
});

window.addEventListener("offline", () => {
    showToast("You are currently offline.");
});

/* -------------------- PAGE VISIBILITY -------------------- */

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        if (state.authenticated && !state.socket) {
            connectChatSocket();
        }

        if (state.currentPage === "chats") {
            loadChats();
        }
    }
});

/* -------------------- KEYBOARD SHORTCUTS -------------------- */

document.addEventListener("keydown", event => {
    if (
        event.key === "Escape" &&
        !getElement("authModal")?.hidden
    ) {
        closeAuthModal();
    }

    if (
        event.key === "/" &&
        !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)
    ) {
        event.preventDefault();
        getElement("globalSearch")?.focus();
    }
});

/* -------------------- HEALTH CHECK -------------------- */

async function checkBackendHealth() {
    try {
        const result = await api("/api/health");
        console.info("TESTIMONY backend:", result);
    } catch (error) {
        console.warn("TESTIMONY health check failed:", error.message);
    }
}

/* -------------------- INITIALIZATION -------------------- */

async function initializeTestimony() {
    console.info("TESTIMONY — CONNECT BEYOND");
    console.info("Frontend version 1.2.0");

    initializeTheme();
    initializeSplash();
    initializeMusic();

    initializeNavigation();
    initializeAuthModal();
    initializeProfile();

    initializePosts();
    initializeSavedItems();

    initializeDiscovery();
    initializeGlobalSearch();
    initializeCouncil();

    initializeChat();
    initializeStoryButton();

    await Promise.allSettled([
        checkBackendHealth(),
        loadPosts(),
        checkAuthentication()
    ]);

    console.info("TESTIMONY initialization completed.");
}

/* -------------------- START APPLICATION -------------------- */

if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        initializeTestimony,
        { once: true }
    );
} else {
    initializeTestimony();
}
```

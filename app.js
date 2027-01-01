/* ==========================================================
   TESTIMONY — CONNECT BEYOND
   Frontend release 0.9.0
   Home · Discovery · Chats · Profile
   Authentication · Posts · Saved · WebSocket · Calls
   ========================================================== */

"use strict";

/* ==========================================================
   CONFIGURATION
   ========================================================== */

const CONFIG = {
  version: "0.9.0",
  themeKey: "testimony-theme",
  musicVolume: 0.30,
  splashDuration: 1500,
  maxPostLength: 2000,
  maxAvatarBytes: 2 * 1024 * 1024,
  websocketPath: "/ws/chat"
};

/* ==========================================================
   APPLICATION STATE
   ========================================================== */

const state = {
  user: null,
  posts: [],
  saved: [],
  chats: [],
  activeChat: null,

  chatSocket: null,
  wsReconnectTimer: null,
  typingTimer: null,

  call: {
    peer: null,
    stream: null,
    remoteStream: null,
    partnerId: null,
    partnerName: "",
    mode: "audio",
    pendingOffer: null,
    pendingCandidates: [],
    muted: false,
    cameraOff: false
  },

  savedFilter: "all"
};

/* ==========================================================
   CORE HELPERS
   ========================================================== */

const $ = id => document.getElementById(id);

function make(tag, className = "", text = null) {
  const element = document.createElement(tag);

  if (className) {
    element.className = className;
  }

  if (text !== null && text !== undefined) {
    element.textContent = String(text);
  }

  return element;
}

function toast(message) {
  const box = $("toast");

  if (!box) {
    console.info("TESTIMONY:", message);
    return;
  }

  box.textContent = String(message);
  box.classList.add("show");

  clearTimeout(window.__testimonyToastTimer);

  window.__testimonyToastTimer = setTimeout(() => {
    box.classList.remove("show");
  }, 2800);
}

function setStatus(element, message, error = false) {
  if (!element) return;

  element.textContent = message || "";

  element.style.color = error
    ? "var(--danger)"
    : "var(--success)";
}

function initials(value) {
  const name = String(value || "T").trim();

  return (
    name
      .split(/\s+/)
      .slice(0, 2)
      .map(part => part[0] || "")
      .join("")
      .toUpperCase() || "T"
  );
}

function safeUrl(value) {
  if (!value || typeof value !== "string") {
    return "";
  }

  try {
    const url = new URL(value, window.location.origin);

    if (!["https:", "http:", "blob:"].includes(url.protocol)) {
      return "";
    }

    return url.href;
  } catch {
    return "";
  }
}

function formatDate(value) {
  if (!value) return "Just now";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Recently";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function requireLogin() {
  if (state.user) return true;

  openAuth("login");
  toast("Please sign in to use this feature.");

  return false;
}

/* ==========================================================
   CENTRAL API REQUEST FUNCTION
   ========================================================== */

async function apiRequest(path, options = {}) {
  const headers = {
    Accept: "application/json",
    ...(options.headers || {})
  };

  const isFormData =
    typeof FormData !== "undefined" &&
    options.body instanceof FormData;

  if (
    options.body &&
    !isFormData &&
    !headers["Content-Type"]
  ) {
    headers["Content-Type"] = "application/json";
  }

  let response;

  try {
    console.info(
      "TESTIMONY REQUEST:",
      options.method || "GET",
      path
    );

    response = await fetch(path, {
      ...options,
      headers,
      credentials: "same-origin",
      cache: options.cache || "no-store"
    });

  } catch (error) {
    console.error("TESTIMONY NETWORK ERROR:", error);

    throw new Error(
      "Could not connect to TESTIMONY. Check your internet connection."
    );
  }

  console.info(
    "TESTIMONY RESPONSE:",
    response.status,
    path
  );

  const contentType =
    response.headers.get("content-type") || "";

  let data;

  if (contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch (error) {
      console.error("TESTIMONY JSON ERROR:", error);
      data = {};
    }
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    console.error("TESTIMONY API ERROR:", {
      path,
      status: response.status,
      response: data
    });

    let message = `Request failed (HTTP ${response.status}).`;

    if (typeof data === "string" && data.trim()) {
      message = data.trim().slice(0, 300);

    } else if (data && typeof data === "object") {
      const detail =
        data.detail ||
        data.message ||
        data.error;

      if (typeof detail === "string") {
        message = detail;

      } else if (Array.isArray(detail)) {
        message = detail
          .map(item => item.msg || "Invalid input")
          .join("; ");
      }
    }

    throw new Error(message);
  }

  return data;
}

/* ==========================================================
   APPLICATION INITIALIZATION
   ========================================================== */

document.addEventListener(
  "DOMContentLoaded",
  initTestimony,
  { once: true }
);

async function initTestimony() {
  console.info(
    `TESTIMONY ${CONFIG.version} starting...`
  );

  initTheme();
  initMusic();
  initSplash();
  initNavigation();
  initAuth();
  initComposer();
  initProfileEditor();
  initDiscovery();
  initChats();
  initCalls();
  initSearch();
  initSmallActions();

  await loadPosts();
  await restoreSession();

  console.info(
    `TESTIMONY ${CONFIG.version} initialized — CONNECT BEYOND`
  );
}

/* ==========================================================
   SPLASH SCREEN
   ========================================================== */

function initSplash() {
  const splash = $("splashScreen");

  if (!splash) return;

  setTimeout(() => {
    splash.classList.add("splash-hidden");

    setTimeout(() => {
      splash.remove();
    }, 800);

  }, CONFIG.splashDuration);
}

/* ==========================================================
   THEME
   ========================================================== */

function initTheme() {
  let theme = "dark";

  try {
    const saved = localStorage.getItem(CONFIG.themeKey);

    if (saved === "dark" || saved === "light") {
      theme = saved;
    }
  } catch (error) {
    console.warn("Theme storage unavailable.");
  }

  applyTheme(theme);

  $("themeToggle")?.addEventListener("click", () => {
    const next =
      document.documentElement.dataset.theme === "dark"
        ? "light"
        : "dark";

    applyTheme(next);

    try {
      localStorage.setItem(CONFIG.themeKey, next);
    } catch (error) {
      console.warn("Could not save theme preference.");
    }
  });
}

function applyTheme(theme) {
  const selected = theme === "light" ? "light" : "dark";

  document.documentElement.dataset.theme = selected;

  const icon = $("themeIcon");

  if (icon) {
    icon.textContent = selected === "light" ? "☾" : "☀";
  }

  const meta = document.querySelector(
    'meta[name="theme-color"]'
  );

  if (meta) {
    meta.content =
      selected === "light"
        ? "#f2f6fc"
        : "#071126";
  }
}

/* ==========================================================
   BACKGROUND MUSIC
   ========================================================== */

function initMusic() {
  const audio = $("backgroundMusic");
  const button = $("musicToggle");

  if (!audio || !button) return;

  audio.loop = true;
  audio.volume = CONFIG.musicVolume;

  function update() {
    button.textContent = "♫";

    button.title = audio.paused
      ? "Enable ambient piano"
      : "Pause ambient piano";

    button.setAttribute(
      "aria-pressed",
      String(!audio.paused)
    );
  }

  button.addEventListener("click", async () => {
    if (audio.paused) {
      try {
        await audio.play();
      } catch (error) {
        toast("Music could not start. Check the audio file.");
      }
    } else {
      audio.pause();
    }

    update();
  });

  audio.addEventListener("play", update);
  audio.addEventListener("pause", update);

  audio.addEventListener("error", () => {
    button.title = "Ambient music unavailable";
  });

  update();

  audio.play().catch(() => update());
}

/* ==========================================================
   NAVIGATION
   ========================================================== */

function initNavigation() {
  document.querySelectorAll("[data-page]").forEach(button => {
    button.addEventListener("click", () => {
      navigate(button.dataset.page);
    });
  });

  document.querySelectorAll("[data-discovery]").forEach(button => {
    button.addEventListener("click", () => {
      openDiscoveryModule(button.dataset.discovery);
    });
  });

  $("floatingCreate")?.addEventListener("click", () => {
    navigate("home");

    setTimeout(() => {
      $("postText")?.focus();
    }, 80);
  });
}

function navigate(page) {
  const allowed = [
    "home",
    "discovery",
    "chats",
    "profile"
  ];

  if (!allowed.includes(page)) return;

  if (
    (page === "chats" || page === "profile") &&
    !requireLogin()
  ) {
    return;
  }

  document.querySelectorAll(".page").forEach(section => {
    section.classList.remove("active");
  });

  $(`page-${page}`)?.classList.add("active");

  document.querySelectorAll("[data-page]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  if (page === "profile") {
    refreshProfilePage();
  }

  if (page === "chats") {
    refreshChats();
  }

  if (page === "discovery") {
    loadReels();
  }

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

function openDiscoveryModule(name) {
  navigate("discovery");

  document.querySelectorAll(
    "#page-discovery .module-panel"
  ).forEach(panel => {
    panel.classList.remove("module-highlight");
  });

  const target = $(`module-${name}`);

  if (!target) {
    toast("This module is planned for a future release.");
    return;
  }

  target.classList.add("module-highlight");

  target.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

/* ==========================================================
   AUTHENTICATION
   ========================================================== */

function initAuth() {
  $("accountButton")?.addEventListener("click", () => {
    if (state.user) {
      navigate("profile");
    } else {
      openAuth("login");
    }
  });

  $("closeAuthModal")?.addEventListener(
    "click",
    closeAuth
  );

  $("authModal")?.addEventListener("click", event => {
    if (event.target.id === "authModal") {
      closeAuth();
    }
  });

  $("showLogin")?.addEventListener("click", () => {
    openAuth("login");
  });

  $("showRegister")?.addEventListener("click", () => {
    openAuth("register");
  });

  $("loginForm")?.addEventListener(
    "submit",
    loginUser
  );

  $("registerForm")?.addEventListener(
    "submit",
    registerUser
  );
}

function openAuth(mode = "login") {
  const modal = $("authModal");

  if (!modal) {
    console.error("TESTIMONY: authModal element is missing.");
    return;
  }

  const loginForm = $("loginForm");
  const registerForm = $("registerForm");
  const showLogin = $("showLogin");
  const showRegister = $("showRegister");
  const authTitle = $("authTitle");

  if (!loginForm || !registerForm) {
    console.error("TESTIMONY: Authentication forms are missing.");
    return;
  }

  modal.hidden = false;

  const register = mode === "register";

  loginForm.hidden = register;
  registerForm.hidden = !register;

  showLogin?.classList.toggle("active", !register);
  showRegister?.classList.toggle("active", register);

  if (authTitle) {
    authTitle.textContent = register
      ? "Create your account."
      : "Welcome back.";
  }

  setStatus($("authStatus"), "");
}

function closeAuth() {
  const modal = $("authModal");

  if (modal) {
    modal.hidden = true;
  }
}

/* -------------------- LOGIN -------------------- */

async function loginUser(event) {
  event.preventDefault();

  // Keep a reference to the form before the first await.
  const form = event.currentTarget;

  if (!form) return;

  const button = form.querySelector(
    'button[type="submit"]'
  );

  const emailInput = $("loginEmail");
  const passwordInput = $("loginPassword");

  if (!emailInput || !passwordInput || !button) {
    setStatus(
      $("authStatus"),
      "Login form is incomplete. Check the HTML element IDs.",
      true
    );
    return;
  }

  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (!email || !password) {
    setStatus(
      $("authStatus"),
      "Enter your email address and password.",
      true
    );
    return;
  }

  const originalText = button.textContent;

  button.disabled = true;
  button.textContent = "Signing in...";

  setStatus($("authStatus"), "");

  try {
    const result = await apiRequest(
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({
          email,
          password
        })
      }
    );

    if (!result || !result.user) {
      throw new Error(
        "The server did not return a valid user account."
      );
    }

    state.user = result.user;

    closeAuth();
    updateIdentity();

    await afterAuthentication();

    toast("Welcome to TESTIMONY.");

    // Use the saved form reference, not event.currentTarget.
    form.reset();

  } catch (error) {
    console.error("TESTIMONY LOGIN FAILED:", error);

    setStatus(
      $("authStatus"),
      error.message || "Login failed. Please try again.",
      true
    );

  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

/* -------------------- REGISTRATION -------------------- */

async function registerUser(event) {
  event.preventDefault();

  // Save form reference before await.
  const form = event.currentTarget;

  if (!form) return;

  const button = form.querySelector(
    'button[type="submit"]'
  );

  const nameInput = $("registerName");
  const emailInput = $("registerEmail");
  const passwordInput = $("registerPassword");

  if (!button || !nameInput || !emailInput || !passwordInput) {
    setStatus(
      $("authStatus"),
      "Registration form is incomplete. Check the HTML element IDs.",
      true
    );
    return;
  }

  const displayName = nameInput.value.trim();
  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (!displayName || !email || !password) {
    setStatus(
      $("authStatus"),
      "Please complete all registration fields.",
      true
    );
    return;
  }

  if (password.length < 8) {
    setStatus(
      $("authStatus"),
      "Use a password with at least 8 characters.",
      true
    );
    return;
  }

  const originalText = button.textContent;

  button.disabled = true;
  button.textContent = "Creating account...";

  setStatus($("authStatus"), "");

  try {
    await apiRequest(
      "/api/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          display_name: displayName,
          email,
          password
        })
      }
    );

    form.reset();

    openAuth("login");

    const loginEmail = $("loginEmail");

    if (loginEmail) {
      loginEmail.value = email;
    }

    setStatus(
      $("authStatus"),
      "Account created successfully. Log in with your new details."
    );

  } catch (error) {
    console.error("TESTIMONY REGISTRATION FAILED:", error);

    setStatus(
      $("authStatus"),
      error.message || "Registration failed.",
      true
    );

  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

/* -------------------- SESSION RESTORATION -------------------- */

async function restoreSession() {
  try {
    const result = await apiRequest("/api/auth/me");

    state.user = result.user || null;

    updateIdentity();

    if (state.user) {
      await afterAuthentication();
    }

  } catch (error) {
    // HTTP 401 here is normal for a visitor who is not signed in.
    state.user = null;
    updateIdentity();

    console.info(
      "TESTIMONY: No active login session."
    );
  }
}

async function afterAuthentication() {
  updateIdentity();

  await loadProfile();

  await Promise.allSettled([
    loadPosts(),
    loadSaved(),
    loadProfilePosts(),
    refreshChats()
  ]);

  connectChatSocket();
}

/* -------------------- LOGOUT -------------------- */

async function logoutUser() {
  try {
    await apiRequest(
      "/api/auth/logout",
      { method: "POST" }
    );
  } catch (error) {
    console.warn(
      "TESTIMONY logout request:",
      error.message
    );
  }

  disconnectChatSocket();

  finishCall(false);

  state.user = null;
  state.activeChat = null;
  state.saved = [];
  state.chats = [];

  updateIdentity();

  navigate("home");

  toast("You have signed out.");
}

/* -------------------- IDENTITY -------------------- */

function updateIdentity() {
  const user = state.user;

  const name =
    user?.display_name ||
    user?.name ||
    "Welcome";

  const username = user?.username
    ? `@${user.username}`
    : (
        user
          ? "TESTIMONY member"
          : "Your community space"
      );

  const sidebarName = $("sidebarName");
  const sidebarHandle = $("sidebarHandle");
  const composerName = $("composerName");
  const accountLabel = $("accountButtonLabel");

  if (sidebarName) sidebarName.textContent = name;
  if (sidebarHandle) sidebarHandle.textContent = username;

  if (composerName) {
    composerName.textContent = user
      ? name
      : "Community member";
  }

  if (accountLabel) {
    accountLabel.textContent = user
      ? name.split(" ")[0]
      : "Sign in";
  }

  setAvatarElement(
    $("headerAvatar"),
    user?.avatar_url,
    name
  );

  setAvatarElement(
    $("sidebarAvatar"),
    user?.avatar_url,
    name
  );

  setAvatarElement(
    $("composerAvatar"),
    user?.avatar_url,
    name
  );

  const accountStatus = $("profileAccountStatus");

  if (accountStatus) {
    accountStatus.textContent = user
      ? "SIGNED IN"
      : "GUEST";
  }

  const logoutButton = $("logoutButton");

  if (logoutButton) {
    logoutButton.hidden = !user;
  }
}

function setAvatarElement(element, imageUrl, name) {
  if (!element) return;

  element.replaceChildren();

  const url = safeUrl(imageUrl);

  if (url) {
    const image = document.createElement("img");

    image.src = url;
    image.alt = `${name || "Member"} profile picture`;

    element.appendChild(image);

  } else {
    element.textContent = initials(name);
  }
}

/* ==========================================================
   PROFILE
   ========================================================== */

function initProfileEditor() {
  $("profileForm")?.addEventListener(
    "submit",
    saveProfile
  );

  $("profilePictureInput")?.addEventListener(
    "change",
    uploadProfilePicture
  );

  $("profileBioInput")?.addEventListener("input", () => {
    const counter = $("bioCount");
    const input = $("profileBioInput");

    if (counter && input) {
      counter.textContent = String(input.value.length);
    }
  });

  $("logoutButton")?.addEventListener(
    "click",
    logoutUser
  );
}

async function loadProfile() {
  if (!state.user) return;

  try {
    const result = await apiRequest("/api/profile/me");

    state.user = {
      ...state.user,
      ...(result.user || result)
    };

    updateIdentity();
    fillProfileForm();

  } catch (error) {
    console.warn(
      "TESTIMONY profile could not be loaded:",
      error.message
    );
  }
}

function fillProfileForm() {
  const user = state.user;

  if (!user) return;

  const displayName = $("profileDisplayName");
  const username = $("profileUsernameInput");
  const bio = $("profileBioInput");
  const bioCount = $("bioCount");

  if (displayName) {
    displayName.value =
      user.display_name || user.name || "";
  }

  if (username) {
    username.value = user.username || "";
  }

  if (bio) {
    bio.value = user.bio || "";
  }

  if (bioCount) {
    bioCount.textContent = String(
      (user.bio || "").length
    );
  }

  const profileName = $("profileName");
  const profileUsername = $("profileUsername");
  const profileBio = $("profileBio");

  if (profileName) {
    profileName.textContent =
      user.display_name ||
      user.name ||
      "TESTIMONY Member";
  }

  if (profileUsername) {
    profileUsername.textContent = user.username
      ? `@${user.username}`
      : "Add a username";
  }

  if (profileBio) {
    profileBio.textContent =
      user.bio ||
      "Tell the community a little about yourself.";
  }

  const joinedElement = $("profileJoined");

  if (joinedElement) {
    const joined = user.created_at
      ? new Date(user.created_at)
      : null;

    joinedElement.textContent =
      joined && !Number.isNaN(joined.getTime())
        ? String(joined.getFullYear())
        : "Member";
  }

  setAvatarElement(
    $("profileAvatar"),
    user.avatar_url,
    user.display_name || user.name
  );

  setAvatarElement(
    $("profileEditAvatar"),
    user.avatar_url,
    user.display_name || user.name
  );

  updateIdentity();
}

async function saveProfile(event) {
  event.preventDefault();

  if (!requireLogin()) return;

  const form = event.currentTarget;

  const button = form?.querySelector(
    'button[type="submit"]'
  );

  if (!button) return;

  const originalText = button.textContent;

  button.disabled = true;
  button.textContent = "Saving...";

  try {
    const result = await apiRequest(
      "/api/profile",
      {
        method: "PATCH",
        body: JSON.stringify({
          display_name:
            $("profileDisplayName")?.value.trim() || "",

          username:
            $("profileUsernameInput")?.value
              .trim()
              .replace(/^@/, "") || "",

          bio:
            $("profileBioInput")?.value.trim() || ""
        })
      }
    );

    state.user = {
      ...state.user,
      ...(result.user || {})
    };

    fillProfileForm();

    setStatus(
      $("profileFormStatus"),
      "Your profile has been updated."
    );

    toast("Profile saved.");

  } catch (error) {
    setStatus(
      $("profileFormStatus"),
      error.message,
      true
    );

  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

async function uploadProfilePicture(event) {
  if (!requireLogin()) {
    event.target.value = "";
    return;
  }

  const file = event.target.files?.[0];

  if (!file) return;

  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    setStatus(
      $("avatarUploadStatus"),
      "Choose a JPG, PNG or WebP image.",
      true
    );

    event.target.value = "";
    return;
  }

  if (file.size > CONFIG.maxAvatarBytes) {
    setStatus(
      $("avatarUploadStatus"),
      "Image must be 2 MB or smaller.",
      true
    );

    event.target.value = "";
    return;
  }

  const previewUrl = URL.createObjectURL(file);

  setAvatarElement(
    $("profileEditAvatar"),
    previewUrl,
    "Preview"
  );

  setStatus(
    $("avatarUploadStatus"),
    "Uploading picture..."
  );

  const form = new FormData();

  form.append("file", file, file.name);

  try {
    const result = await apiRequest(
      "/api/profile/avatar",
      {
        method: "POST",
        body: form
      }
    );

    state.user = {
      ...state.user,
      ...(result.user || {}),
      avatar_url:
        result.avatar_url ||
        result.user?.avatar_url
    };

    fillProfileForm();

    setStatus(
      $("avatarUploadStatus"),
      "Profile picture uploaded successfully."
    );

    toast("Profile picture updated.");

  } catch (error) {
    setAvatarElement(
      $("profileEditAvatar"),
      state.user?.avatar_url,
      state.user?.display_name || state.user?.name
    );

    setStatus(
      $("avatarUploadStatus"),
      error.message,
      true
    );

  } finally {
    URL.revokeObjectURL(previewUrl);
    event.target.value = "";
  }
}

async function refreshProfilePage() {
  if (!requireLogin()) return;

  await Promise.allSettled([
    loadProfile(),
    loadProfilePosts(),
    loadSaved()
  ]);
}

async function loadProfilePosts() {
  const container = $("profilePostsContainer");

  if (!container || !state.user) return;

  try {
    const result = await apiRequest(
      "/api/posts?limit=100"
    );

    const posts = result.posts || [];

    const mine = posts.filter(
      post =>
        Number(post.user_id) ===
        Number(state.user.id)
    );

    const count = $("profilePostCount");

    if (count) {
      count.textContent = String(mine.length);
    }

    renderPostList(
      container,
      mine,
      "You have not published any posts yet."
    );

  } catch (error) {
    container.replaceChildren(
      make("div", "empty-state", error.message)
    );
  }
}

/* ==========================================================
   POST COMPOSER
   ========================================================== */

function initComposer() {
  $("postForm")?.addEventListener(
    "submit",
    publishPost
  );

  $("postMedia")?.addEventListener(
    "change",
    previewPostMedia
  );
}

function previewPostMedia(event) {
  const file = event.target.files?.[0];
  const box = $("postMediaPreview");

  if (!box) return;

  box.replaceChildren();

  if (!file) {
    box.hidden = true;
    return;
  }

  const url = URL.createObjectURL(file);

  if (file.type.startsWith("image/")) {
    const image = document.createElement("img");

    image.src = url;
    image.alt = "Upload preview";

    box.appendChild(image);

  } else if (file.type.startsWith("video/")) {
    const video = document.createElement("video");

    video.src = url;
    video.controls = true;

    box.appendChild(video);

  } else {
    box.appendChild(
      make("span", "muted-text", file.name)
    );
  }

  box.hidden = false;
}

async function publishPost(event) {
  event.preventDefault();

  if (!requireLogin()) return;

  const form = event.currentTarget;

  const textInput = $("postText");
  const mediaInput = $("postMedia");

  if (!form || !textInput || !mediaInput) return;

  const content = textInput.value.trim();
  const file = mediaInput.files?.[0];

  if (!content && !file) {
    setStatus(
      $("postFormStatus"),
      "Write something or choose media.",
      true
    );
    return;
  }

  if (content.length > CONFIG.maxPostLength) {
    setStatus(
      $("postFormStatus"),
      "Your text is too long.",
      true
    );
    return;
  }

  const button = form.querySelector(
    'button[type="submit"]'
  );

  if (!button) return;

  const originalText = button.textContent;

  button.disabled = true;
  button.textContent = "Publishing...";

  const body = new FormData();

  body.append("content", content);

  if (file) {
    body.append("file", file, file.name);
  }

  try {
    const result = await apiRequest(
      "/api/posts",
      {
        method: "POST",
        body
      }
    );

    if (result.post) {
      state.posts.unshift(result.post);
    }

    form.reset();

    const preview = $("postMediaPreview");

    if (preview) {
      preview.replaceChildren();
      preview.hidden = true;
    }

    setStatus(
      $("postFormStatus"),
      "Your post has been published."
    );

    await loadPosts();
    await loadProfilePosts();

    toast("Published to the community feed.");

  } catch (error) {
    setStatus(
      $("postFormStatus"),
      error.message,
      true
    );

  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

/* ==========================================================
   HOME FEED
   ========================================================== */

async function loadPosts() {
  const container = $("postsContainer");

  if (!container) return;

  container.replaceChildren(
    make("div", "empty-state", "Loading community stories...")
  );

  try {
    const result = await apiRequest(
      "/api/posts?limit=60"
    );

    state.posts = Array.isArray(result.posts)
      ? result.posts
      : [];

    renderPostList(
      container,
      state.posts,
      "No stories have been shared yet. Be the first to connect beyond."
    );

    if (state.user) {
      loadProfilePosts();
    }

  } catch (error) {
    container.replaceChildren(
      make(
        "div",
        "empty-state",
        `Community feed unavailable: ${error.message}`
      )
    );
  }
}

function renderPostList(container, posts, emptyMessage) {
  if (!container) return;

  container.replaceChildren();

  if (!posts.length) {
    container.appendChild(
      make("div", "empty-state", emptyMessage)
    );
    return;
  }

  posts.forEach(post => {
    container.appendChild(createPostCard(post));
  });
}

function createPostCard(post) {
  const card = make("article", "post-card");

  card.dataset.postId = String(post.id);

  const header = make("div", "post-header");
  const avatar = make("div", "avatar");

  setAvatarElement(
    avatar,
    post.user_avatar,
    post.author || post.user_name
  );

  const info = make("div", "author-info");

  info.append(
    make(
      "h3",
      "",
      post.author || post.user_name || "Community member"
    )
  );

  info.append(
    make("span", "", formatDate(post.created_at))
  );

  header.append(avatar, info);

  const content = make(
    "div",
    "post-content",
    post.content || post.caption || ""
  );

  const mediaUrl = safeUrl(
    post.video_url || post.media_url
  );

  if (mediaUrl) {
    const type = String(
      post.media_type || ""
    ).toLowerCase();

    if (
      type.startsWith("video/") ||
      /\.(mp4|webm|mov|m4v)(\?|$)/i.test(mediaUrl)
    ) {
      const video = document.createElement("video");

      video.src = mediaUrl;
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.className = "post-media";

      content.appendChild(video);

    } else if (
      type.startsWith("image/") ||
      /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(mediaUrl)
    ) {
      const image = document.createElement("img");

      image.src = mediaUrl;
      image.alt = "Community post media";
      image.loading = "lazy";
      image.className = "post-media";

      content.appendChild(image);

    } else {
      const link = make(
        "a",
        "post-action",
        "Open attachment"
      );

      link.href = mediaUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";

      content.appendChild(link);
    }
  }

  const actions = make("div", "post-actions");

  const like = make(
    "button",
    `post-action like-action${post.liked ? " liked" : ""}`,
    `♡ ${Number(post.likes || 0)} Likes`
  );

  like.type = "button";
  like.dataset.action = "like";
  like.dataset.postId = String(post.id);

  const saved = Boolean(
    post.saved ||
    state.saved.some(
      item => Number(item.id) === Number(post.id)
    )
  );

  const save = make(
    "button",
    `post-action save-action${saved ? " saved" : ""}`,
    saved ? "▣ Saved" : "▣ Save"
  );

  save.type = "button";
  save.dataset.action = "save";
  save.dataset.postId = String(post.id);

  const share = make(
    "button",
    "post-action",
    "↗ Share"
  );

  share.type = "button";
  share.dataset.action = "share";
  share.dataset.postId = String(post.id);

  actions.append(
    like,
    save,
    share,
    make(
      "span",
      "post-owner",
      post.video_url ||
      String(post.media_type || "").startsWith("video/")
        ? "MEDIA / REEL"
        : "COMMUNITY"
    )
  );

  card.append(header, content, actions);

  return card;
}

/* ==========================================================
   POST ACTIONS — LIKE / SAVE / SHARE
   ========================================================== */

document.addEventListener(
  "click",
  handlePostAction
);

async function handlePostAction(event) {
  const target = event.target;

  if (!(target instanceof Element)) return;

  const button = target.closest("[data-action]");

  if (!button) return;

  const action = button.dataset.action;

  if (!["like", "save", "share"].includes(action)) {
    return;
  }

  const id = Number(button.dataset.postId);

  if (!Number.isFinite(id) || id <= 0) return;

  const post =
    state.posts.find(
      item => Number(item.id) === id
    ) || {
      id,
      content: ""
    };

  if (action !== "share" && !requireLogin()) {
    return;
  }

  if (action === "like") {
    button.disabled = true;

    try {
      const result = await apiRequest(
        `/api/posts/${id}/like`,
        { method: "POST" }
      );

      const count =
        result.post?.likes ??
        result.likes;

      if (count !== undefined) {
        button.textContent = `♥ ${count} Likes`;
      }

      button.classList.add("liked");

      toast("You liked this post.");

    } catch (error) {
      toast(error.message);

    } finally {
      button.disabled = false;
    }

    return;
  }

  if (action === "save") {
    button.disabled = true;

    try {
      const currentlySaved =
        button.classList.contains("saved");

      if (currentlySaved) {
        await apiRequest(
          `/api/posts/${id}/save`,
          { method: "DELETE" }
        );

        state.saved = state.saved.filter(
          item => Number(item.id) !== id
        );

        button.classList.remove("saved");
        button.textContent = "▣ Save";

        toast("Removed from your saved library.");

      } else {
        await apiRequest(
          `/api/posts/${id}/save`,
          { method: "POST" }
        );

        button.classList.add("saved");
        button.textContent = "▣ Saved";

        toast("Saved to your library.");
      }

      await loadSaved();

    } catch (error) {
      toast(error.message);

    } finally {
      button.disabled = false;
    }

    return;
  }

  if (action === "share") {
    const shareUrl =
      `${location.origin}/#post-${id}`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: "TESTIMONY",
          text: post.content || "A post on TESTIMONY",
          url: shareUrl
        });

      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        toast("Post link copied.");

      } else {
        toast("Sharing is not supported by this browser.");
      }

    } catch (error) {
      // The user may cancel the share dialog.
      console.info("Share cancelled or unavailable.");
    }
  }
}

/* ==========================================================
   SAVED POSTS AND REELS
   ========================================================== */

async function loadSaved() {
  if (!state.user) return;

  try {
    const result = await apiRequest(
      `/api/saved?kind=${encodeURIComponent(state.savedFilter)}`
    );

    state.saved = Array.isArray(result.items)
      ? result.items
      : [];

    const count = $("profileSavedCount");

    if (count) {
      count.textContent = String(
        result.count ?? state.saved.length
      );
    }

    renderSavedItems();

  } catch (error) {
    const box = $("savedItemsContainer");

    if (box) {
      box.replaceChildren(
        make("div", "empty-state", error.message)
      );
    }
  }
}

function renderSavedItems() {
  const box = $("savedItemsContainer");

  if (!box) return;

  box.replaceChildren();

  if (!state.saved.length) {
    const message =
      state.savedFilter === "reel"
        ? "No saved reels yet."
        : "No saved posts yet. Save a community post to keep it here.";

    box.appendChild(
      make("div", "empty-state", message)
    );

    return;
  }

  state.saved.forEach(item => {
    const card = make("article", "saved-card");

    const type = String(item.type || "post");

    card.append(
      make(
        "strong",
        "",
        type === "reel" ? "Saved Reel" : "Saved Post"
      )
    );

    const mediaUrl = safeUrl(
      item.video_url || item.media_url
    );

    if (
      mediaUrl &&
      (
        type === "reel" ||
        String(item.media_type || "").startsWith("video/")
      )
    ) {
      const video = document.createElement("video");

      video.src = mediaUrl;
      video.controls = true;
      video.playsInline = true;

      card.appendChild(video);

    } else if (
      mediaUrl &&
      String(item.media_type || "").startsWith("image/")
    ) {
      const image = document.createElement("img");

      image.src = mediaUrl;
      image.alt = "Saved post media";
      image.className = "post-media";

      card.appendChild(image);
    }

    card.append(
      make(
        "p",
        "",
        item.content || item.caption || "Media post"
      )
    );

    card.append(
      make(
        "small",
        "",
        `By ${item.author || item.user_name || "Community member"} · Saved ${formatDate(item.saved_at)}`
      )
    );

    const remove = make(
      "button",
      "",
      "Remove from saved"
    );

    remove.type = "button";

    remove.addEventListener("click", async () => {
      remove.disabled = true;

      try {
        await apiRequest(
          `/api/posts/${Number(item.id)}/save`,
          { method: "DELETE" }
        );

        await loadSaved();

        toast("Removed from saved items.");

      } catch (error) {
        toast(error.message);
        remove.disabled = false;
      }
    });

    card.appendChild(remove);
    box.appendChild(card);
  });
}

/* ==========================================================
   DISCOVERY
   ========================================================== */

function initDiscovery() {
  document.querySelectorAll("[data-module]").forEach(button => {
    button.addEventListener("click", () => {
      openDiscoveryModule(button.dataset.module);
    });
  });

  $("councilForm")?.addEventListener(
    "submit",
    askCouncil
  );

  $("peopleSearch")?.addEventListener(
    "input",
    debounce(searchPeople, 300)
  );

  document.querySelectorAll("[data-saved-filter]").forEach(button => {
    button.addEventListener("click", () => {
      state.savedFilter = button.dataset.savedFilter;

      document.querySelectorAll(
        "[data-saved-filter]"
      ).forEach(item => {
        item.classList.toggle(
          "active",
          item === button
        );
      });

      loadSaved();
    });
  });

  $("storyComingSoon")?.addEventListener("click", () => {
    toast("Stories will be activated in a later media update.");
  });
}

function debounce(fn, wait) {
  let timer;

  return (...args) => {
    clearTimeout(timer);

    timer = setTimeout(() => {
      fn(...args);
    }, wait);
  };
}

/* ==========================================================
   AI COUNCIL
   ========================================================== */

async function askCouncil(event) {
  event.preventDefault();

  const form = event.currentTarget;

  const questionInput = $("councilQuestion");
  const output = $("councilOutput");

  if (!questionInput || !output || !form) return;

  const question = questionInput.value.trim();

  if (question.length < 3) {
    setStatus(
      $("councilStatus"),
      "Enter a longer question.",
      true
    );
    return;
  }

  const button = form.querySelector(
    'button[type="submit"]'
  );

  if (!button) return;

  const originalText = button.textContent;

  button.disabled = true;
  button.textContent = "Council thinking...";

  output.replaceChildren(
    make(
      "div",
      "empty-state",
      "The Council is examining your question..."
    )
  );

  try {
    const result = await apiRequest(
      "/api/council",
      {
        method: "POST",
        body: JSON.stringify({ question })
      }
    );

    renderCouncil(result);

    questionInput.value = "";

    setStatus(
      $("councilStatus"),
      "Council session complete. This is a prototype response."
    );

  } catch (error) {
    output.replaceChildren(
      make("div", "empty-state", error.message)
    );

    setStatus(
      $("councilStatus"),
      error.message,
      true
    );

  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

function renderCouncil(data) {
  const output = $("councilOutput");

  if (!output) return;

  output.replaceChildren();

  output.append(
    make("h3", "", data.topic || "AI Council session")
  );

  output.append(
    make("p", "muted-text", data.question || "")
  );

  (data.members || []).forEach(member => {
    const card = make(
      "div",
      "council-member-response"
    );

    card.append(
      make(
        "h4",
        "",
        `${member.name || "Council member"} · ${member.role || "Perspective"}`
      )
    );

    card.append(
      make(
        "p",
        "",
        member.analysis || "No response."
      )
    );

    output.appendChild(card);
  });

  const summary = make(
    "div",
    "council-member-response"
  );

  summary.append(
    make("h4", "", "Council summary")
  );

  summary.append(
    make(
      "p",
      "",
      data.summary || "No summary returned."
    )
  );

  output.appendChild(summary);
}

/* ==========================================================
   PEOPLE SEARCH
   ========================================================== */

async function searchPeople() {
  const searchInput = $("peopleSearch");
  const results = $("peopleResults");

  if (!searchInput || !results) return;

  const term = searchInput.value.trim();

  if (!term) {
    results.replaceChildren(
      make(
        "div",
        "empty-state",
        "Search for members to connect with."
      )
    );
    return;
  }

  if (!requireLogin()) return;

  results.replaceChildren(
    make("div", "empty-state", "Searching members...")
  );

  try {
    const data = await apiRequest(
      `/api/discover/people?q=${encodeURIComponent(term)}`
    );

    renderPeople(data.users || [], results);

  } catch (error) {
    results.replaceChildren(
      make("div", "empty-state", error.message)
    );
  }
}

function renderPeople(users, container) {
  if (!container) return;

  container.replaceChildren();

  if (!users.length) {
    container.appendChild(
      make(
        "div",
        "empty-state",
        "No matching members found."
      )
    );
    return;
  }

  users.forEach(user => {
    const card = make("article", "person-card");
    const avatar = make("div", "person-avatar");

    setAvatarElement(
      avatar,
      user.avatar_url,
      user.display_name || user.name
    );

    const info = make("div", "person-info");

    info.append(
      make(
        "strong",
        "",
        user.display_name || user.name || "Member"
      )
    );

    info.append(
      make(
        "small",
        "",
        `${user.username ? "@" + user.username + " · " : ""}${user.online ? "Online" : "Member"}`
      )
    );

    const button = make("button", "", "Message");

    button.type = "button";

    button.addEventListener("click", () => {
      openConversation(user);
    });

    card.append(avatar, info, button);

    container.appendChild(card);
  });
}

/* ==========================================================
   REELS
   ========================================================== */

async function loadReels() {
  const box = $("reelsContainer");

  if (!box) return;

  const reels = state.posts.filter(post => {
    return (
      String(post.media_type || "").startsWith("video/") ||
      Boolean(post.video_url)
    );
  });

  box.replaceChildren();

  if (!reels.length) {
    box.appendChild(
      make(
        "div",
        "empty-state",
        "No video posts yet. Share a video from Home to start the community reel feed."
      )
    );
    return;
  }

  reels.forEach(post => {
    const card = make("article", "reel-card");

    const url = safeUrl(
      post.video_url || post.media_url
    );

    if (url) {
      const video = document.createElement("video");

      video.src = url;
      video.controls = true;
      video.playsInline = true;

      card.appendChild(video);
    }

    card.append(
      make(
        "strong",
        "",
        post.author || post.user_name || "Member"
      )
    );

    card.append(
      make(
        "p",
        "",
        post.content || post.caption || ""
      )
    );

    const save = make(
      "button",
      "",
      "Save reel"
    );

    save.type = "button";

    save.addEventListener("click", async () => {
      if (!requireLogin()) return;

      save.disabled = true;

      try {
        await apiRequest(
          `/api/posts/${Number(post.id)}/save`,
          { method: "POST" }
        );

        await loadSaved();

        toast("Reel saved to your profile.");

      } catch (error) {
        toast(error.message);

      } finally {
        save.disabled = false;
      }
    });

    card.appendChild(save);
    box.appendChild(card);
  });
}

/* ==========================================================
   SEARCH
   ========================================================== */

function initSearch() {
  $("feedSearch")?.addEventListener("input", event => {
    const term = event.target.value.toLowerCase().trim();

    $("postsContainer")
      ?.querySelectorAll(".post-card")
      .forEach(card => {
        card.hidden = !card.textContent
          .toLowerCase()
          .includes(term);
      });
  });

  $("globalSearch")?.addEventListener(
    "keydown",
    event => {
      if (event.key !== "Enter") return;

      const term = event.currentTarget.value.trim();

      navigate("discovery");

      const peopleSearch = $("peopleSearch");

      if (peopleSearch) {
        peopleSearch.value = term;
        searchPeople();
      }
    }
  );
}

/* ==========================================================
   CHAT INITIALIZATION
   ========================================================== */

function initChats() {
  $("chatSearch")?.addEventListener(
    "input",
    filterChatList
  );

  $("chatPeopleSearch")?.addEventListener(
    "input",
    debounce(searchChatPeople, 300)
  );

  $("newChatButton")?.addEventListener("click", () => {
    $("chatPeopleSearch")?.focus();
  });

  $("chatForm")?.addEventListener(
    "submit",
    sendChatMessage
  );

  $("chatMessageInput")?.addEventListener(
    "input",
    sendTyping
  );
}

/* ==========================================================
   CHAT LIST
   ========================================================== */

async function refreshChats() {
  if (!state.user) return;

  try {
    const result = await apiRequest("/api/chats");

    state.chats = result.chats || [];

    renderChatList();

  } catch (error) {
    $("chatList")?.replaceChildren(
      make("div", "empty-state", error.message)
    );
  }
}

function renderChatList() {
  const box = $("chatList");

  if (!box) return;

  box.replaceChildren();

  if (!state.chats.length) {
    box.appendChild(
      make(
        "div",
        "empty-state",
        "No conversations yet. Search for a member below to start one."
      )
    );

    return;
  }

  state.chats.forEach(chat => {
    const row = make(
      "button",
      `chat-person-item${
        Number(state.activeChat?.id) === Number(chat.id)
          ? " active"
          : ""
      }`
    );

    row.type = "button";

    const avatar = make(
      "div",
      "chat-person-avatar"
    );

    setAvatarElement(
      avatar,
      chat.avatar_url,
      chat.display_name || chat.name
    );

    const copy = make(
      "div",
      "chat-person-copy"
    );

    copy.append(
      make(
        "strong",
        "",
        chat.display_name || chat.name || "Member"
      )
    );

    copy.append(
      make(
        "small",
        "",
        chat.last_message || "Start a conversation"
      )
    );

    row.append(avatar, copy);

    if (chat.online) {
      row.appendChild(
        make("span", "online-dot")
      );
    }

    row.addEventListener("click", () => {
      openConversation(chat);
    });

    box.appendChild(row);
  });

  const unreadTotal = state.chats.reduce(
    (total, chat) =>
      total + Number(chat.unread_count || 0),
    0
  );

  const badge = $("chatUnreadBadge");

  if (badge) {
    badge.hidden = unreadTotal < 1;

    badge.textContent =
      unreadTotal > 99
        ? "99+"
        : String(unreadTotal);
  }
}

function filterChatList() {
  const search = $("chatSearch");
  const box = $("chatList");

  if (!search || !box) return;

  const term = search.value.toLowerCase().trim();

  box.querySelectorAll(".chat-person-item").forEach(row => {
    row.hidden = !row.textContent
      .toLowerCase()
      .includes(term);
  });
}

/* ==========================================================
   SEARCH PEOPLE FOR CHATS
   ========================================================== */

async function searchChatPeople() {
  const search = $("chatPeopleSearch");
  const box = $("chatPeopleResults");

  if (!search || !box) return;

  const term = search.value.trim();

  box.replaceChildren();

  if (!term) return;

  if (!requireLogin()) return;

  try {
    const result = await apiRequest(
      `/api/discover/people?q=${encodeURIComponent(term)}`
    );

    const users = result.users || [];

    if (!users.length) {
      box.appendChild(
        make("small", "muted-text", "No matching members.")
      );
      return;
    }

    users.forEach(user => {
      const row = make(
        "button",
        "chat-person-item"
      );

      row.type = "button";

      const avatar = make(
        "div",
        "chat-person-avatar"
      );

      setAvatarElement(
        avatar,
        user.avatar_url,
        user.display_name || user.name
      );

      const copy = make(
        "div",
        "chat-person-copy"
      );

      copy.append(
        make(
          "strong",
          "",
          user.display_name || user.name || "Member"
        )
      );

      copy.append(
        make(
          "small",
          "",
          user.online ? "Online" : "Member"
        )
      );

      row.append(avatar, copy);

      row.addEventListener("click", () => {
        openConversation(user);
      });

      box.appendChild(row);
    });

  } catch (error) {
    box.appendChild(
      make("small", "muted-text", error.message)
    );
  }
}

/* ==========================================================
   OPEN CONVERSATION
   ========================================================== */

async function openConversation(person) {
  if (!requireLogin()) return;

  if (!person || !person.id) {
    toast("This member could not be opened.");
    return;
  }

  state.activeChat = {
    id: Number(person.id),
    name:
      person.display_name ||
      person.name ||
      "Member",

    avatar_url: person.avatar_url || null,
    online: Boolean(person.online)
  };

  const empty = $("chatEmpty");
  const active = $("chatActive");

  if (empty) empty.hidden = true;
  if (active) active.hidden = false;

  const headerName = $("chatHeaderName");
  const presence = $("chatPresence");

  if (headerName) {
    headerName.textContent = state.activeChat.name;
  }

  if (presence) {
    presence.textContent =
      state.activeChat.online
        ? "online"
        : "offline";
  }

  setAvatarElement(
    $("chatHeaderAvatar"),
    state.activeChat.avatar_url,
    state.activeChat.name
  );

  $("chatMessages")?.replaceChildren(
    make("div", "empty-state", "Loading messages...")
  );

  navigate("chats");

  try {
    const result = await apiRequest(
      `/api/messages/${state.activeChat.id}?limit=100`
    );

    renderMessages(result.messages || []);

    await refreshChats();

  } catch (error) {
    $("chatMessages")?.replaceChildren(
      make("div", "empty-state", error.message)
    );
  }
}

/* ==========================================================
   MESSAGE DISPLAY
   ========================================================== */

function renderMessages(messages) {
  const box = $("chatMessages");

  if (!box) return;

  box.replaceChildren();

  if (!messages.length) {
    box.appendChild(
      make(
        "div",
        "empty-state",
        "No messages yet. Say hello to start the conversation."
      )
    );
  }

  messages.forEach(addMessageToView);

  box.scrollTop = box.scrollHeight;
}

function addMessageToView(message) {
  if (!state.activeChat || !message) return;

  const box = $("chatMessages");

  if (!box) return;

  const placeholder = box.querySelector(".empty-state");

  if (placeholder) {
    placeholder.remove();
  }

  const mine =
    Number(message.sender_id) ===
    Number(state.user?.id);

  const row = make(
    "article",
    `message-row${mine ? " mine" : ""}`
  );

  row.dataset.messageId = String(
    message.id || ""
  );

  row.append(
    make("p", "", message.text || "")
  );

  const status = mine
    ? (message.read_at ? "Seen" : "Sent")
    : formatDate(message.created_at);

  row.append(
    make(
      "small",
      "",
      mine
        ? `${formatDate(message.created_at)} · ${status}`
        : formatDate(message.created_at)
    )
  );

  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

/* ==========================================================
   SEND CHAT MESSAGE
   ========================================================== */

async function sendChatMessage(event) {
  event.preventDefault();

  if (!requireLogin() || !state.activeChat) {
    return;
  }

  const input = $("chatMessageInput");

  if (!input) return;

  const messageText = input.value.trim();

  if (!messageText) return;

  const form = event.currentTarget;

  const button = form?.querySelector(
    'button[type="submit"]'
  );

  if (button) button.disabled = true;

  try {
    const socket = state.chatSocket;

    if (
      socket &&
      socket.readyState === WebSocket.OPEN
    ) {
      socket.send(
        JSON.stringify({
          type: "message",
          to: state.activeChat.id,
          text: messageText
        })
      );

    } else {
      const result = await apiRequest(
        "/api/messages",
        {
          method: "POST",
          body: JSON.stringify({
            receiver_id: state.activeChat.id,
            text: messageText
          })
        }
      );

      addMessageToView(result.message);

      await refreshChats();
    }

    input.value = "";

    sendTyping(true);

  } catch (error) {
    setStatus(
      $("chatStatus"),
      error.message,
      true
    );

  } finally {
    if (button) button.disabled = false;

    input.focus();
  }
}

/* ==========================================================
   TYPING INDICATOR
   ========================================================== */

function sendTyping(forceStop = false) {
  if (
    !state.activeChat ||
    !state.chatSocket ||
    state.chatSocket.readyState !== WebSocket.OPEN
  ) {
    return;
  }

  const input = $("chatMessageInput");

  if (!input) return;

  const typing =
    !forceStop &&
    input.value.trim().length > 0;

  state.chatSocket.send(
    JSON.stringify({
      type: "typing",
      to: state.activeChat.id,
      typing
    })
  );

  clearTimeout(state.typingTimer);

  if (typing) {
    state.typingTimer = setTimeout(() => {
      if (
        state.chatSocket?.readyState === WebSocket.OPEN
      ) {
        state.chatSocket.send(
          JSON.stringify({
            type: "typing",
            to: state.activeChat.id,
            typing: false
          })
        );
      }
    }, 1100);
  }
}

/* ==========================================================
   WEBSOCKET CONNECTION
   ========================================================== */

function connectChatSocket() {
  if (!state.user) return;

  if (!("WebSocket" in window)) {
    console.warn("WebSocket is not supported.");
    return;
  }

  disconnectChatSocket();

  const protocol =
    location.protocol === "https:"
      ? "wss:"
      : "ws:";

  const socketUrl =
    `${protocol}//${location.host}${CONFIG.websocketPath}`;

  let socket;

  try {
    socket = new WebSocket(socketUrl);
  } catch (error) {
    console.error("WebSocket creation failed:", error);
    scheduleSocketReconnect();
    return;
  }

  state.chatSocket = socket;

  socket.addEventListener("open", () => {
    console.info(
      "TESTIMONY Connect websocket connected."
    );
  });

  socket.addEventListener("message", event => {
    let data;

    try {
      data = JSON.parse(event.data);
    } catch (error) {
      console.warn("Invalid WebSocket message.");
      return;
    }

    handleSocketEvent(data);
  });

  socket.addEventListener("close", event => {
    if (state.chatSocket === socket) {
      state.chatSocket = null;
    }

    if (event.code === 4401) {
      console.warn(
        "WebSocket authentication failed."
      );
      return;
    }

    if (state.user) {
      scheduleSocketReconnect();
    }
  });

  socket.addEventListener("error", error => {
    console.warn(
      "TESTIMONY WebSocket connection issue.",
      error
    );
  });
}

function scheduleSocketReconnect() {
  clearTimeout(state.wsReconnectTimer);

  if (!state.user) return;

  state.wsReconnectTimer = setTimeout(() => {
    if (state.user && !state.chatSocket) {
      connectChatSocket();
    }
  }, 4500);
}

function disconnectChatSocket() {
  clearTimeout(state.wsReconnectTimer);

  if (state.chatSocket) {
    const socket = state.chatSocket;

    state.chatSocket = null;

    try {
      socket.close();
    } catch (error) {
      console.warn("WebSocket close error:", error);
    }
  }
}

/* ==========================================================
   WEBSOCKET EVENT HANDLER
   ========================================================== */

async function handleSocketEvent(data) {
  if (!data || !data.type) return;

  if (data.type === "message") {
    const message = data.message;

    if (!message) return;

    if (
      state.activeChat &&
      [
        Number(message.sender_id),
        Number(message.receiver_id)
      ].includes(Number(state.activeChat.id))
    ) {
      if (
        Number(message.sender_id) ===
        Number(state.activeChat.id)
      ) {
        try {
          const history = await apiRequest(
            `/api/messages/${state.activeChat.id}?limit=100`
          );

          renderMessages(history.messages || []);

        } catch (error) {
          addMessageToView(message);
        }

      } else {
        addMessageToView(message);
      }
    }

    refreshChats();
    return;
  }

  if (data.type === "read_receipt") {
    if (
      state.activeChat &&
      Number(data.reader_id) ===
      Number(state.activeChat.id)
    ) {
      $("chatMessages")
        ?.querySelectorAll(".message-row.mine small")
        .forEach(node => {
          if (!node.textContent.includes("Seen")) {
            node.textContent =
              `${node.textContent} · Seen`;
          }
        });
    }

    return;
  }

  if (data.type === "typing") {
    if (
      state.activeChat &&
      Number(data.user_id) ===
      Number(state.activeChat.id)
    ) {
      const indicator = $("typingIndicator");

      if (indicator) {
        indicator.textContent = data.typing
          ? `${state.activeChat.name} is typing…`
          : "";
      }
    }

    return;
  }

  if (data.type === "presence") {
    const chat = state.chats.find(
      item =>
        Number(item.id) === Number(data.user_id)
    );

    if (chat) {
      chat.online = Boolean(data.online);
      renderChatList();
    }

    if (
      state.activeChat &&
      Number(state.activeChat.id) ===
      Number(data.user_id)
    ) {
      const presence = $("chatPresence");

      if (presence) {
        presence.textContent =
          data.online ? "online" : "offline";
      }

      state.activeChat.online =
        Boolean(data.online);
    }

    return;
  }

  if (data.type === "call_offer") {
    receiveCallOffer(data);
    return;
  }

  if (data.type === "call_answer") {
    receiveCallAnswer(data);
    return;
  }

  if (data.type === "ice_candidate") {
    receiveIceCandidate(data);
    return;
  }

  if (
    data.type === "call_end" ||
    data.type === "call_decline"
  ) {
    toast(
      data.type === "call_end"
        ? "The call ended."
        : "The call was declined."
    );

    finishCall(false);
  }
}

/* ==========================================================
   VOICE AND VIDEO CALLS
   ========================================================== */

function initCalls() {
  const phoneIcon = `
    <svg viewBox="0 0 24 24" fill="none"
         stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round"
         aria-hidden="true">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2
      19.79 19.79 0 0 1-8.63-3.07
      19.5 19.5 0 0 1-6-6
      A19.79 19.79 0 0 1 2.12 4.2
      2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72
      c.12.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.11L8.09 9.91
      a16 16 0 0 0 6 6l1.27-1.27
      a2 2 0 0 1 2.11-.45c.9.34 1.84.58 2.8.7
      a2 2 0 0 1 1.73 2.03z"/>
    </svg>`;

  const videoIcon = `
    <svg viewBox="0 0 24 24" fill="none"
         stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round"
         aria-hidden="true">
      <rect x="2" y="6" width="14" height="12" rx="2"/>
      <path d="m16 10 6-4v12l-6-4z"/>
    </svg>`;

  function configureButton(id, label, icon) {
    const button = $(id);

    if (!button) return;

    button.type = "button";
    button.classList.add("call-action-button");
    button.setAttribute("aria-label", label);
    button.title = label;

    button.innerHTML = `
      <span class="call-action-icon">${icon}</span>
      <span class="call-action-label">${label}</span>
    `;
  }

  configureButton(
    "voiceCallButton",
    "Audio Call",
    phoneIcon
  );

  configureButton(
    "videoCallButton",
    "Video Call",
    videoIcon
  );

  $("voiceCallButton")?.addEventListener(
    "click",
    () => startCall("audio")
  );

  $("videoCallButton")?.addEventListener(
    "click",
    () => startCall("video")
  );

  $("acceptCallButton")?.addEventListener(
    "click",
    acceptIncomingCall
  );

  $("declineCallButton")?.addEventListener(
    "click",
    declineOrEndCall
  );

  $("muteCallButton")?.addEventListener(
    "click",
    toggleCallMic
  );

  $("cameraCallButton")?.addEventListener(
    "click",
    toggleCallCamera
  );
}

/* ==========================================================
   CALL SIGNALING
   ========================================================== */

function sendSignal(type, fields = {}) {
  if (
    !state.chatSocket ||
    state.chatSocket.readyState !== WebSocket.OPEN
  ) {
    toast(
      "Connect is offline. Reconnect before starting a call."
    );

    return false;
  }

  state.chatSocket.send(
    JSON.stringify({
      type,
      to: state.call.partnerId,
      mode: state.call.mode,
      ...fields
    })
  );

  return true;
}

function sendSignalTo(userId, type, fields = {}) {
  if (
    !state.chatSocket ||
    state.chatSocket.readyState !== WebSocket.OPEN
  ) {
    return;
  }

  state.chatSocket.send(
    JSON.stringify({
      type,
      to: Number(userId),
      ...fields
    })
  );
}

/* ==========================================================
   CREATE WEBRTC CONNECTION
   ========================================================== */

async function createPeerConnection() {
  const peer = new RTCPeerConnection({
    iceServers: [
      {
        urls: "stun:stun.l.google.com:19302"
      }
    ]
  });

  state.call.peer = peer;

  peer.onicecandidate = event => {
    if (event.candidate) {
      sendSignal(
        "ice_candidate",
        { candidate: event.candidate }
      );
    }
  };

  peer.ontrack = event => {
    const stream = event.streams?.[0];

    if (!stream) return;

    state.call.remoteStream = stream;

    const remoteVideo = $("remoteVideo");

    if (remoteVideo) {
      remoteVideo.srcObject = stream;
      remoteVideo.muted = false;
      remoteVideo.play().catch(() => {});
    }

    const audioOnly = $("callAudioOnly");

    if (audioOnly) {
      audioOnly.hidden = state.call.mode === "video";
    }
  };

  peer.onconnectionstatechange = () => {
    const callState = $("callState");

    if (!callState) return;

    if (peer.connectionState === "connected") {
      callState.textContent = "Connected";
    }

    if (
      ["failed", "disconnected"].includes(
        peer.connectionState
      )
    ) {
      callState.textContent =
        "Connection interrupted. Check network or TURN settings.";
    }
  };

  return peer;
}

/* ==========================================================
   LOCAL MICROPHONE AND CAMERA
   ========================================================== */

async function getLocalMedia(mode) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      "Microphone/camera access needs HTTPS and a supported browser."
    );
  }

  const constraints =
    mode === "video"
      ? {
          audio: true,
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 }
          }
        }
      : {
          audio: true,
          video: false
        };

  const stream =
    await navigator.mediaDevices.getUserMedia(
      constraints
    );

  state.call.stream = stream;

  const localVideo = $("localVideo");

  if (localVideo) {
    localVideo.srcObject = stream;
    localVideo.hidden = mode !== "video";
  }

  const audioOnly = $("callAudioOnly");

  if (audioOnly) {
    audioOnly.hidden = mode === "video";
  }

  return stream;
}

/* ==========================================================
   START CALL
   ========================================================== */

async function startCall(mode) {
  if (!requireLogin() || !state.activeChat) {
    return;
  }

  if (
    !state.chatSocket ||
    state.chatSocket.readyState !== WebSocket.OPEN
  ) {
    toast(
      "Chat connection is not ready. Try again in a moment."
    );

    return;
  }

  state.call.partnerId = state.activeChat.id;
  state.call.partnerName = state.activeChat.name;
  state.call.mode = mode;

  const title = $("callTitle");
  const callState = $("callState");
  const acceptButton = $("acceptCallButton");
  const modal = $("callModal");

  if (title) {
    title.textContent =
      `${mode === "video" ? "Video" : "Voice"} call · ${state.call.partnerName}`;
  }

  if (callState) {
    callState.textContent =
      "Waiting for the other member to answer...";
  }

  if (acceptButton) {
    acceptButton.hidden = true;
  }

  if (modal) {
    modal.hidden = false;
  }

  try {
    const stream = await getLocalMedia(mode);

    const peer = await createPeerConnection();

    stream.getTracks().forEach(track => {
      peer.addTrack(track, stream);
    });

    const offer = await peer.createOffer();

    await peer.setLocalDescription(offer);

    const sent = sendSignal(
      "call_offer",
      { description: peer.localDescription }
    );

    if (!sent) {
      finishCall(false);
    }

  } catch (error) {
    toast(
      error.message || "Could not start the call."
    );

    finishCall(false);
  }
}

/* ==========================================================
   RECEIVE INCOMING CALL
   ========================================================== */

function receiveCallOffer(data) {
  if (!state.user) return;

  if (state.call.peer || state.call.pendingOffer) {
    sendSignalTo(
      data.from,
      "call_decline",
      { mode: data.mode }
    );

    return;
  }

  state.call.partnerId = Number(data.from);

  state.call.partnerName =
    data.from_name || "TESTIMONY member";

  state.call.mode =
    data.mode === "video"
      ? "video"
      : "audio";

  state.call.pendingOffer = data.description;

  const title = $("callTitle");
  const callState = $("callState");
  const acceptButton = $("acceptCallButton");
  const modal = $("callModal");

  if (title) {
    title.textContent =
      `Incoming ${state.call.mode} call`;
  }

  if (callState) {
    callState.textContent =
      `${state.call.partnerName} is calling you.`;
  }

  if (acceptButton) {
    acceptButton.hidden = false;
  }

  if (modal) {
    modal.hidden = false;
  }
}

/* ==========================================================
   ACCEPT CALL
   ========================================================== */

async function acceptIncomingCall() {
  if (!state.call.pendingOffer) return;

  const acceptButton = $("acceptCallButton");

  if (acceptButton) {
    acceptButton.disabled = true;
  }

  try {
    const stream = await getLocalMedia(
      state.call.mode
    );

    const peer = await createPeerConnection();

    stream.getTracks().forEach(track => {
      peer.addTrack(track, stream);
    });

    await peer.setRemoteDescription(
      new RTCSessionDescription(
        state.call.pendingOffer
      )
    );

    for (
      const candidate of
      state.call.pendingCandidates.splice(0)
    ) {
      try {
        await peer.addIceCandidate(
          new RTCIceCandidate(candidate)
        );
      } catch (error) {
        console.warn(
          "Queued incoming ICE candidate error:",
          error
        );
      }
    }

    const answer = await peer.createAnswer();

    await peer.setLocalDescription(answer);

    sendSignal(
      "call_answer",
      { description: peer.localDescription }
    );

    state.call.pendingOffer = null;

    if (acceptButton) {
      acceptButton.hidden = true;
    }

    const callState = $("callState");

    if (callState) {
      callState.textContent = "Connecting...";
    }

  } catch (error) {
    toast(
      error.message || "Could not accept the call."
    );

    finishCall(false);

  } finally {
    if (acceptButton) {
      acceptButton.disabled = false;
    }
  }
}

/* ==========================================================
   RECEIVE CALL ANSWER
   ========================================================== */

async function receiveCallAnswer(data) {
  if (!state.call.peer || !data.description) {
    return;
  }

  try {
    await state.call.peer.setRemoteDescription(
      new RTCSessionDescription(data.description)
    );

    for (
      const candidate of
      state.call.pendingCandidates.splice(0)
    ) {
      try {
        await state.call.peer.addIceCandidate(
          new RTCIceCandidate(candidate)
        );
      } catch (error) {
        console.warn(
          "Queued ICE candidate error:",
          error
        );
      }
    }

    const callState = $("callState");

    if (callState) {
      callState.textContent = "Connecting...";
    }

  } catch (error) {
    console.warn("Call answer error:", error);
  }
}

/* ==========================================================
   RECEIVE ICE CANDIDATE
   ========================================================== */

async function receiveIceCandidate(data) {
  if (!data.candidate) return;

  if (
    !state.call.peer ||
    !state.call.peer.remoteDescription
  ) {
    state.call.pendingCandidates.push(
      data.candidate
    );

    return;
  }

  try {
    await state.call.peer.addIceCandidate(
      new RTCIceCandidate(data.candidate)
    );

  } catch (error) {
    console.warn("ICE candidate error:", error);
  }
}

/* ==========================================================
   CALL CONTROLS
   ========================================================== */

function toggleCallMic() {
  if (!state.call.stream) return;

  state.call.muted = !state.call.muted;

  state.call.stream
    .getAudioTracks()
    .forEach(track => {
      track.enabled = !state.call.muted;
    });

  const button = $("muteCallButton");

  if (button) {
    button.textContent =
      state.call.muted
        ? "Mic off"
        : "Mic on";
  }
}

function toggleCallCamera() {
  if (
    !state.call.stream ||
    state.call.mode !== "video"
  ) {
    return;
  }

  state.call.cameraOff = !state.call.cameraOff;

  state.call.stream
    .getVideoTracks()
    .forEach(track => {
      track.enabled = !state.call.cameraOff;
    });

  const button = $("cameraCallButton");

  if (button) {
    button.textContent =
      state.call.cameraOff
        ? "Camera off"
        : "Camera on";
  }
}

/* ==========================================================
   DECLINE OR END CALL
   ========================================================== */

function declineOrEndCall() {
  if (
    state.call.partnerId &&
    !state.call.pendingOffer
  ) {
    sendSignal("call_end");

  } else if (state.call.partnerId) {
    sendSignal("call_decline");
  }

  finishCall(false);
}

/* ==========================================================
   CLEAN UP CALL
   ========================================================== */

function finishCall(notify = false) {
  if (
    notify &&
    state.call.partnerId
  ) {
    sendSignal("call_end");
  }

  if (state.call.peer) {
    try {
      state.call.peer.close();
    } catch (error) {
      console.warn("Peer cleanup error:", error);
    }
  }

  if (state.call.stream) {
    state.call.stream
      .getTracks()
      .forEach(track => track.stop());
  }

  state.call.peer = null;
  state.call.stream = null;
  state.call.remoteStream = null;
  state.call.pendingOffer = null;
  state.call.pendingCandidates = [];
  state.call.partnerId = null;
  state.call.partnerName = "";
  state.call.muted = false;
  state.call.cameraOff = false;

  const remoteVideo = $("remoteVideo");
  const localVideo = $("localVideo");
  const modal = $("callModal");
  const acceptButton = $("acceptCallButton");

  if (remoteVideo) {
    remoteVideo.srcObject = null;
  }

  if (localVideo) {
    localVideo.srcObject = null;
    localVideo.hidden = true;
  }

  if (modal) {
    modal.hidden = true;
  }

  if (acceptButton) {
    acceptButton.hidden = true;
  }
}

/* ==========================================================
   SMALL ACTIONS
   ========================================================== */

function initSmallActions() {
  const joined = $("profileJoined");

  if (joined && !joined.textContent.trim()) {
    joined.textContent = "Member";
  }
}

/* ==========================================================
   END OF TESTIMONY APP.JS
   ========================================================== */

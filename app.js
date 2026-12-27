/* ==========================================================
   TESTIMONY — CONNECT BEYOND
   Frontend release 1.2.0
   Home · Discovery · Chats · Profile
   Secure session auth · Email password recovery
   Profile-picture uploads · Posts · Saved media
   Messaging · Presence · Typing · Voice/video signaling
   ========================================================== */
"use strict";

const CONFIG = {
  version: "1.2.0",
  themeKey: "testimony-theme",
  musicVolume: 0.30,
  splashDuration: 1500,
  maxPostLength: 2000,
  maxAvatarBytes: 2 * 1024 * 1024,
  websocketPath: "/ws/chat"
};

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

const $ = (id) => document.getElementById(id);

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value == null ? "" : String(value);
}

function toast(message) {
  const box = $("toast");
  if (!box) return;
  box.textContent = String(message);
  box.classList.add("show");
  clearTimeout(window.__testimonyToastTimer);
  window.__testimonyToastTimer = setTimeout(() => {
    box.classList.remove("show");
  }, 3000);
}

function setStatus(element, message, error = false) {
  if (!element) return;
  element.textContent = message || "";
  element.classList.toggle("status-error", Boolean(error));
  element.classList.toggle("status-success", Boolean(message) && !error);
}

async function apiRequest(path, options = {}) {
  const headers = {
    Accept: "application/json",
    ...(options.headers || {})
  };

  const isFormData = options.body instanceof FormData;

  if (options.body && !isFormData && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  let response;

  try {
    response = await fetch(path, {
      ...options,
      headers,
      credentials: "same-origin",
      cache: options.cache || "no-store"
    });
  } catch (_) {
    throw new Error(
      "Could not reach TESTIMONY. Check your connection and server status."
    );
  }

  const contentType = response.headers.get("content-type") || "";
  let data;

  if (contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch (_) {
      data = {};
    }
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    let message = `Request failed (HTTP ${response.status}).`;

    if (typeof data === "string" && data.trim()) {
      message = data.trim().slice(0, 300);
    } else if (data && typeof data === "object") {
      const detail = data.detail || data.message || data.error;

      if (typeof detail === "string") {
        message = detail;
      } else if (Array.isArray(detail)) {
        message = detail.map(item => item.msg || "Invalid input").join("; ");
      }
    }

    throw new Error(message);
  }

  return data;
}

function initials(value) {
  const name = String(value || "T").trim();

  return name
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0] || "")
    .join("")
    .toUpperCase() || "T";
}

function safeUrl(value) {
  if (!value || typeof value !== "string") return "";

  try {
    const url = new URL(value, window.location.origin);

    return ["https:", "http:"].includes(url.protocol)
      ? url.href
      : "";
  } catch (_) {
    return "";
  }
}

function formatDate(value) {
  if (!value) return "Just now";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Recently";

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

// ==========================================================
// INITIALIZATION
// ==========================================================

document.addEventListener("DOMContentLoaded", initTestimony, {
  once: true
});

async function initTestimony() {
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

  await restoreSession();
  await loadPosts();

  console.info(
    `TESTIMONY ${CONFIG.version} initialized — CONNECT BEYOND`
  );
}

// ==========================================================
// SPLASH / THEME / AMBIENT MUSIC
// ==========================================================

function initSplash() {
  const splash = $("splashScreen");

  if (!splash) return;

  setTimeout(() => {
    splash.classList.add("splash-hidden");

    setTimeout(() => splash.remove(), 800);
  }, CONFIG.splashDuration);
}

function initTheme() {
  let theme = "dark";

  try {
    const saved = localStorage.getItem(CONFIG.themeKey);

    if (saved === "dark" || saved === "light") {
      theme = saved;
    }
  } catch (_) {}

  applyTheme(theme);

  $("themeToggle")?.addEventListener("click", () => {
    const next =
      document.documentElement.dataset.theme === "dark"
        ? "light"
        : "dark";

    applyTheme(next);

    try {
      localStorage.setItem(CONFIG.themeKey, next);
    } catch (_) {}
  });
}

function applyTheme(theme) {
  document.documentElement.dataset.theme =
    theme === "light" ? "light" : "dark";

  setText("themeIcon", theme === "light" ? "☾" : "☀");

  const meta = document.querySelector(
    'meta[name="theme-color"]'
  );

  if (meta) {
    meta.content =
      theme === "light" ? "#f2f6fc" : "#071126";
  }
}

function initMusic() {
  const audio = $("backgroundMusic");
  const button = $("musicToggle");

  if (!audio || !button) return;

  audio.loop = true;
  audio.volume = CONFIG.musicVolume;

  const update = () => {
    button.textContent = "♫";
    button.title = audio.paused
      ? "Enable ambient piano"
      : "Pause ambient piano";

    button.setAttribute(
      "aria-pressed",
      String(!audio.paused)
    );
  };

  button.addEventListener("click", async () => {
    if (audio.paused) {
      try {
        await audio.play();
      } catch (_) {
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

  // Autoplay can be blocked by the browser.
  audio.play().catch(update);
}

// ==========================================================
// NAVIGATION
// ==========================================================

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

  if (page === "profile") refreshProfilePage();
  if (page === "chats") refreshChats();
  if (page === "discovery") loadReels();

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

// ==========================================================
// AUTHENTICATION / FORGOT PASSWORD
// ==========================================================

function initAuth() {
  $("accountButton")?.addEventListener("click", () => {
    if (state.user) {
      navigate("profile");
    } else {
      openAuth("login");
    }
  });

  $("closeAuthModal")?.addEventListener("click", closeAuth);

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

  $("loginForm")?.addEventListener("submit", loginUser);
  $("registerForm")?.addEventListener("submit", registerUser);

  $("forgotPasswordLink")?.addEventListener(
    "click",
    openForgotPassword
  );

  $("backToLoginButton")?.addEventListener(
    "click",
    () => openAuth("login")
  );

  $("sendResetCodeButton")?.addEventListener(
    "click",
    sendPasswordResetCode
  );

  $("forgotPasswordForm")?.addEventListener(
    "submit",
    completePasswordReset
  );
}

function openAuth(mode = "login") {
  const modal = $("authModal");

  if (!modal) return;

  modal.hidden = false;

  const register = mode === "register";

  $("loginForm").hidden = register;
  $("registerForm").hidden = !register;

  if ($("forgotPasswordPanel")) {
    $("forgotPasswordPanel").hidden = true;
  }

  $("showLogin").hidden = false;
  $("showRegister").hidden = false;

  $("showLogin").classList.toggle("active", !register);
  $("showRegister").classList.toggle("active", register);

  setText(
    "authTitle",
    register ? "Create your account." : "Welcome back."
  );

  setStatus($("authStatus"), "");
  setStatus($("passwordResetStatus"), "");
}

function closeAuth() {
  if ($("authModal")) {
    $("authModal").hidden = true;
  }
}

async function loginUser(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');

  const original = button.textContent;

  button.disabled = true;
  button.textContent = "Signing in...";

  try {
    const result = await apiRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: $("loginEmail").value.trim(),
        password: $("loginPassword").value
      })
    });

    state.user = result.user || null;

    if (!state.user) {
      throw new Error(
        "The server did not return an account profile."
      );
    }

    closeAuth();
    updateIdentity();

    await afterAuthentication();

    toast("Welcome to TESTIMONY.");
    form.reset();

  } catch (error) {
    setStatus($("authStatus"), error.message, true);

  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

async function registerUser(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');

  const original = button.textContent;

  const displayName = $("registerName").value.trim();
  const email = $("registerEmail").value.trim();
  const password = $("registerPassword").value;

  if (password.length < 8) {
    setStatus(
      $("authStatus"),
      "Use a password with at least 8 characters.",
      true
    );
    return;
  }

  button.disabled = true;
  button.textContent = "Creating account...";

  try {
    await apiRequest("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        display_name: displayName,
        email,
        password
      })
    });

    form.reset();

    openAuth("login");

    $("loginEmail").value = email;

    setStatus(
      $("authStatus"),
      "Account created. Sign in with your new details."
    );

  } catch (error) {
    setStatus($("authStatus"), error.message, true);

  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function openForgotPassword() {
  $("loginForm").hidden = true;
  $("registerForm").hidden = true;
  $("forgotPasswordPanel").hidden = false;

  $("showLogin").hidden = true;
  $("showRegister").hidden = true;

  setText("authTitle", "Reset your password.");

  $("resetEmail").value =
    $("loginEmail").value.trim();

  $("resetCodeFields").hidden = true;
  $("forgotPasswordForm").reset();

  setStatus($("passwordResetStatus"), "");
}

async function sendPasswordResetCode() {
  const email = $("resetEmail").value.trim();

  if (!email) {
    setStatus(
      $("passwordResetStatus"),
      "Enter your email address.",
      true
    );
    return;
  }

  const button = $("sendResetCodeButton");
  const original = button.textContent;

  button.disabled = true;
  button.textContent = "Sending code...";

  try {
    await apiRequest("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email })
    });

    $("resetCodeFields").hidden = false;

    setStatus(
      $("passwordResetStatus"),
      "If this email is registered, a verification code has been sent. Check Inbox and Spam."
    );

    $("resetCode").focus();

  } catch (error) {
    setStatus(
      $("passwordResetStatus"),
      error.message,
      true
    );

  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

async function completePasswordReset(event) {
  event.preventDefault();

  const form = event.currentTarget;

  const email = $("resetEmail").value.trim();
  const code = $("resetCode").value.trim();
  const password = $("resetNewPassword").value;
  const confirmation = $("resetConfirmPassword").value;

  if (!/^\d{6}$/.test(code)) {
    setStatus(
      $("passwordResetStatus"),
      "Enter the six-digit verification code.",
      true
    );
    return;
  }

  if (password.length < 8) {
    setStatus(
      $("passwordResetStatus"),
      "Your new password must contain at least 8 characters.",
      true
    );
    return;
  }

  if (password !== confirmation) {
    setStatus(
      $("passwordResetStatus"),
      "The passwords do not match.",
      true
    );
    return;
  }

  const button = form.querySelector('button[type="submit"]');
  const original = button.textContent;

  button.disabled = true;
  button.textContent = "Verifying...";

  try {
    await apiRequest("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({
        email,
        code,
        new_password: password
      })
    });

    form.reset();

    $("resetCodeFields").hidden = true;

    openAuth("login");

    $("loginEmail").value = email;

    setStatus(
      $("authStatus"),
      "Password reset successfully. Sign in with your new password."
    );

  } catch (error) {
    setStatus(
      $("passwordResetStatus"),
      error.message,
      true
    );

  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

async function restoreSession() {
  try {
    const result = await apiRequest("/api/auth/me");

    state.user = result.user || null;

    updateIdentity();

    if (state.user) {
      await afterAuthentication();
    }

  } catch (_) {
    state.user = null;
    updateIdentity();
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

async function logoutUser() {
  try {
    await apiRequest("/api/auth/logout", {
      method: "POST"
    });
  } catch (error) {
    console.warn("Logout request:", error.message);
  }

  disconnectChatSocket();
  finishCall(false);

  state.user = null;
  state.activeChat = null;
  state.chats = [];

  updateIdentity();
  navigate("home");

  toast("You have signed out.");
}

function updateIdentity() {
  const user = state.user;

  const name =
    user?.display_name ||
    user?.name ||
    "Welcome";

  const username = user?.username
    ? `@${user.username}`
    : (user ? "TESTIMONY member" : "Your community space");

  setText("sidebarName", name);
  setText("sidebarHandle", username);
  setText("composerName", user ? name : "Community member");
  setText(
    "accountButtonLabel",
    user ? name.split(" ")[0] : "Sign in"
  );

  setAvatarElement($("headerAvatar"), user?.avatar_url, name);
  setAvatarElement($("sidebarAvatar"), user?.avatar_url, name);
  setAvatarElement($("composerAvatar"), user?.avatar_url, name);

  setText(
    "profileAccountStatus",
    user ? "SIGNED IN" : "GUEST"
  );

  if ($("logoutButton")) {
    $("logoutButton").hidden = !user;
  }

  if ($("profileName") && user) {
    $("profileName").textContent = name;
  }
}

function setAvatarElement(element, imageUrl, name) {
  if (!element) return;

  element.replaceChildren();

  const url = safeUrl(imageUrl);

  if (url) {
    const img = document.createElement("img");

    img.src = url;
    img.alt = `${name || "Member"} profile picture`;
    img.loading = "lazy";

    element.appendChild(img);

  } else {
    element.textContent = initials(name);
  }
}

// ==========================================================
// PROFILE / PICTURE UPLOAD
// ==========================================================

function initProfileEditor() {
  $("profileForm")?.addEventListener(
    "submit",
    saveProfile
  );

  $("profilePictureInput")?.addEventListener(
    "change",
    uploadProfilePicture
  );

  $("profileEditAvatar")?.addEventListener("click", () => {
    if (requireLogin()) {
      $("profilePictureInput")?.click();
    }
  });

  $("profileBioInput")?.addEventListener("input", () => {
    setText(
      "bioCount",
      String($("profileBioInput").value.length)
    );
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
      "Profile could not be loaded:",
      error.message
    );
  }
}

function fillProfileForm() {
  const user = state.user;

  if (!user) return;

  if ($("profileDisplayName")) {
    $("profileDisplayName").value =
      user.display_name || user.name || "";
  }

  if ($("profileUsernameInput")) {
    $("profileUsernameInput").value =
      user.username || "";
  }

  if ($("profileBioInput")) {
    $("profileBioInput").value =
      user.bio || "";
  }

  setText(
    "bioCount",
    String((user.bio || "").length)
  );

  setText(
    "profileName",
    user.display_name || user.name || "TESTIMONY Member"
  );

  setText(
    "profileUsername",
    user.username ? `@${user.username}` : "Add a username"
  );

  setText(
    "profileBio",
    user.bio || "Tell the community a little about yourself."
  );

  if ($("profileJoined")) {
    const joined = user.created_at
      ? new Date(user.created_at)
      : null;

    $("profileJoined").textContent =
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
  const button = form.querySelector('button[type="submit"]');
  const original = button.textContent;

  button.disabled = true;
  button.textContent = "Saving...";

  try {
    const result = await apiRequest("/api/profile", {
      method: "PATCH",
      body: JSON.stringify({
        display_name: $("profileDisplayName").value.trim(),
        username: $("profileUsernameInput").value
          .trim()
          .replace(/^@/, ""),
        bio: $("profileBioInput").value.trim()
      })
    });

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
    button.textContent = original;
  }
}

async function uploadProfilePicture(event) {
  if (!requireLogin()) {
    event.target.value = "";
    return;
  }

  const file = event.target.files?.[0];

  if (!file) return;

  if (![
    "image/jpeg",
    "image/png",
    "image/webp"
  ].includes(file.type)) {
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
  const previewBox = $("profileEditAvatar");

  if (previewBox) {
    previewBox.replaceChildren();

    const preview = document.createElement("img");

    preview.src = previewUrl;
    preview.alt = "Selected profile picture preview";

    previewBox.appendChild(preview);
  }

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
        result.avatar_url || result.user?.avatar_url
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
    const result = await apiRequest("/api/posts?limit=100");
    const posts = result.posts || [];

    const mine = posts.filter(post =>
      Number(post.user_id) === Number(state.user.id)
    );

    setText("profilePostCount", String(mine.length));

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

// ==========================================================
// HOME FEED / POSTS / LIKES / SAVES
// ==========================================================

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
    const img = document.createElement("img");

    img.src = url;
    img.alt = "Upload preview";

    box.appendChild(img);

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

  const content = $("postText").value.trim();
  const file = $("postMedia").files?.[0];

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

  const button = form.querySelector('button[type="submit"]');
  const original = button.textContent;

  button.disabled = true;
  button.textContent = "Publishing...";

  const body = new FormData();

  body.append("content", content);

  if (file) {
    body.append("file", file, file.name);
  }

  try {
    await apiRequest("/api/posts", {
      method: "POST",
      body
    });

    form.reset();

    $("postMediaPreview").replaceChildren();
    $("postMediaPreview").hidden = true;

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
    button.textContent = original;
  }
}

async function loadPosts() {
  const container = $("postsContainer");

  if (!container) return;

  container.replaceChildren(
    make("div", "empty-state", "Loading community stories...")
  );

  try {
    const result = await apiRequest("/api/posts?limit=60");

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

    if ($("reelsContainer")) {
      loadReels();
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

  const liked = Boolean(post.liked);

  const like = make(
    "button",
    `post-action like-action${liked ? " liked" : ""}`,
    `${liked ? "♥" : "♡"} ${Number(post.likes || 0)} Likes`
  );

  like.type = "button";
  like.dataset.action = "like";
  like.dataset.postId = String(post.id);

  const saved = Boolean(
    post.saved ||
    state.saved.some(item => Number(item.id) === Number(post.id))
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

  actions.append(like, save, share);

  card.append(header, content, actions);

  return card;
}

document.addEventListener("click", handlePostAction);

async function handlePostAction(event) {
  const button = event.target.closest?.("[data-action]");

  if (!button) return;

  const action = button.dataset.action;

  if (!["like", "save", "share"].includes(action)) {
    return;
  }

  const id = Number(button.dataset.postId);

  const post =
    state.posts.find(item => Number(item.id) === id) ||
    { id, content: "" };

  if (action !== "share" && !requireLogin()) {
    return;
  }

  if (action === "like") {
    button.disabled = true;

    try {
      const currentlyLiked =
        button.classList.contains("liked");

      const result = await apiRequest(
        `/api/posts/${id}/like`,
        {
          method: currentlyLiked ? "DELETE" : "POST"
        }
      );

      const updated = result.post;

      if (updated) {
        const index = state.posts.findIndex(
          item => Number(item.id) === id
        );

        if (index >= 0) {
          state.posts[index] = {
            ...state.posts[index],
            ...updated
          };
        }

        button.classList.toggle(
          "liked",
          Boolean(result.liked)
        );

        button.textContent =
          `${result.liked ? "♥" : "♡"} ${Number(updated.likes || 0)} Likes`;
      }

    } catch (error) {
      toast(error.message);

    } finally {
      button.disabled = false;
    }

  } else if (action === "save") {
    button.disabled = true;

    try {
      const currentlySaved =
        button.classList.contains("saved");

      if (currentlySaved) {
        await apiRequest(
          `/api/posts/${id}/save`,
          { method: "DELETE" }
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

  } else {
    const shareUrl =
      `${location.origin}/#post-${id}`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: "TESTIMONY",
          text: post.content || "A post on TESTIMONY",
          url: shareUrl
        });

      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        toast("Post link copied.");

      } else {
        toast(shareUrl);
      }

    } catch (_) {
      // The share sheet may be dismissed by the user.
    }
  }
}

async function loadSaved() {
  if (!state.user) return;

  try {
    const result = await apiRequest(
      `/api/saved?kind=${encodeURIComponent(state.savedFilter)}`
    );

    state.saved = Array.isArray(result.items)
      ? result.items
      : [];

    setText(
      "profileSavedCount",
      String(result.count ?? state.saved.length)
    );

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
    box.appendChild(
      make(
        "div",
        "empty-state",
        state.savedFilter === "reel"
          ? "No saved reels yet."
          : "No saved posts yet. Save a community post to keep it here."
      )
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
        "muted-text",
        `By ${item.author || item.user_name || "Community member"} · Saved ${formatDate(item.saved_at)}`
      )
    );

    const remove = make(
      "button",
      "btn btn-small",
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

// ==========================================================
// DISCOVERY / AI COUNCIL / PEOPLE / REELS
// ==========================================================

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

      document.querySelectorAll("[data-saved-filter]").forEach(item => {
        item.classList.toggle("active", item === button);
      });

      loadSaved();
    });
  });
}

function debounce(fn, wait) {
  let timer;

  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

async function askCouncil(event) {
  event.preventDefault();

  const question = $("councilQuestion").value.trim();

  if (question.length < 3) {
    setStatus(
      $("councilStatus"),
      "Enter a longer question.",
      true
    );
    return;
  }

  const button =
    event.currentTarget.querySelector('button[type="submit"]');

  const original = button.textContent;

  button.disabled = true;
  button.textContent = "Council thinking...";

  $("councilOutput").replaceChildren(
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

    $("councilQuestion").value = "";

    setStatus(
      $("councilStatus"),
      "Council session complete. This is a prototype response."
    );

  } catch (error) {
    $("councilOutput").replaceChildren(
      make("div", "empty-state", error.message)
    );

    setStatus(
      $("councilStatus"),
      error.message,
      true
    );

  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function renderCouncil(data) {
  const output = $("councilOutput");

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
      make("p", "", member.analysis || "No response.")
    );

    output.appendChild(card);
  });

  const summary = make(
    "div",
    "council-member-response"
  );

  summary.append(
    make("h4", "", "Council summary"),
    make("p", "", data.summary || "No summary returned.")
  );

  output.appendChild(summary);
}

async function searchPeople() {
  const term = $("peopleSearch").value.trim();
  const results = $("peopleResults");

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

    const button = make(
      "button",
      "btn btn-small btn-primary",
      "Message"
    );

    button.type = "button";

    button.addEventListener("click", () => {
      openConversation(user);
    });

    card.append(avatar, info, button);

    container.appendChild(card);
  });
}

function loadReels() {
  const box = $("reelsContainer");

  if (!box) return;

  const reels = state.posts.filter(post =>
    String(post.media_type || "").startsWith("video/") ||
    post.video_url
  );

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
      make("p", "", post.content || post.caption || "")
    );

    const save = make(
      "button",
      "btn btn-small",
      "Save reel"
    );

    save.type = "button";

    save.addEventListener("click", async () => {
      if (!requireLogin()) return;

      try {
        await apiRequest(
          `/api/posts/${Number(post.id)}/save`,
          { method: "POST" }
        );

        await loadSaved();

        toast("Reel saved to your profile.");

      } catch (error) {
        toast(error.message);
      }
    });

    card.appendChild(save);
    box.appendChild(card);
  });
}

// ==========================================================
// GLOBAL SEARCH
// ==========================================================

function initSearch() {
  $("feedSearch")?.addEventListener("input", event => {
    const term = event.target.value.toLowerCase().trim();

    $("postsContainer")?.querySelectorAll(".post-card").forEach(card => {
      card.hidden = !card.textContent.toLowerCase().includes(term);
    });
  });

  $("globalSearch")?.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;

    const term = event.currentTarget.value.trim();

    navigate("discovery");

    $("peopleSearch").value = term;

    searchPeople();
  });
}

// ==========================================================
// CHATS / MESSAGE HISTORY / PRESENCE / TYPING
// ==========================================================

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

  } else {
    state.chats.forEach(chat => {
      const row = make(
        "button",
        `chat-person-item${Number(state.activeChat?.id) === Number(chat.id) ? " active" : ""}`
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
        row.appendChild(make("span", "online-dot"));
      }

      row.addEventListener("click", () => {
        openConversation(chat);
      });

      box.appendChild(row);
    });
  }

  const unreadTotal = state.chats.reduce(
    (total, chat) => total + Number(chat.unread_count || 0),
    0
  );

  const badge = $("chatUnreadBadge");

  if (badge) {
    badge.hidden = unreadTotal < 1;
    badge.textContent =
      unreadTotal > 99 ? "99+" : String(unreadTotal);
  }
}

function filterChatList() {
  const term = $("chatSearch").value.toLowerCase().trim();

  $("chatList")?.querySelectorAll(".chat-person-item").forEach(row => {
    row.hidden = !row.textContent.toLowerCase().includes(term);
  });
}

async function searchChatPeople() {
  const term = $("chatPeopleSearch").value.trim();
  const box = $("chatPeopleResults");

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

async function openConversation(person) {
  if (!requireLogin()) return;

  state.activeChat = {
    id: Number(person.id),
    name: person.display_name || person.name || "Member",
    avatar_url: person.avatar_url || null,
    online: Boolean(person.online)
  };

  $("chatEmpty").hidden = true;
  $("chatActive").hidden = false;

  setText(
    "chatHeaderName",
    state.activeChat.name
  );

  setText(
    "chatPresence",
    state.activeChat.online ? "online" : "offline"
  );

  setAvatarElement(
    $("chatHeaderAvatar"),
    state.activeChat.avatar_url,
    state.activeChat.name
  );

  $("chatMessages").replaceChildren(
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
    $("chatMessages").replaceChildren(
      make("div", "empty-state", error.message)
    );
  }
}

function renderMessages(messages) {
  const box = $("chatMessages");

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

  if (
    message.id &&
    box.querySelector(
      `[data-message-id="${CSS.escape(String(message.id))}"]`
    )
  ) {
    return;
  }

  box.querySelector(".empty-state")?.remove();

  const mine =
    Number(message.sender_id) === Number(state.user?.id);

  const row = make(
    "article",
    `message-row${mine ? " mine" : ""}`
  );

  row.dataset.messageId = String(message.id || "");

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

async function sendChatMessage(event) {
  event.preventDefault();

  if (!requireLogin() || !state.activeChat) return;

  const input = $("chatMessageInput");
  const messageText = input.value.trim();

  if (!messageText) return;

  const button =
    event.currentTarget.querySelector('button[type="submit"]');

  button.disabled = true;

  try {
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

    input.value = "";

    sendTyping(true);

    await refreshChats();

  } catch (error) {
    setStatus(
      $("chatStatus"),
      error.message,
      true
    );

  } finally {
    button.disabled = false;
    input.focus();
  }
}

function sendTyping(forceStop = false) {
  if (
    !state.activeChat ||
    !state.chatSocket ||
    state.chatSocket.readyState !== WebSocket.OPEN
  ) {
    return;
  }

  const typing =
    !forceStop &&
    $("chatMessageInput").value.trim().length > 0;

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
        state.chatSocket?.readyState === WebSocket.OPEN &&
        state.activeChat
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

function connectChatSocket() {
  if (!state.user || !("WebSocket" in window)) return;

  disconnectChatSocket();

  const protocol =
    location.protocol === "https:" ? "wss:" : "ws:";

  const socket = new WebSocket(
    `${protocol}//${location.host}${CONFIG.websocketPath}`
  );

  state.chatSocket = socket;

  socket.addEventListener("open", () => {
    console.info("TESTIMONY Connect websocket connected.");
  });

  socket.addEventListener("message", event => {
    let data;

    try {
      data = JSON.parse(event.data);
    } catch (_) {
      return;
    }

    handleSocketEvent(data);
  });

  socket.addEventListener("close", event => {
    if (state.chatSocket === socket) {
      state.chatSocket = null;
    }

    if (event.code === 4401) return;

    if (state.user) {
      clearTimeout(state.wsReconnectTimer);

      state.wsReconnectTimer = setTimeout(
        connectChatSocket,
        4500
      );
    }
  });

  socket.addEventListener("error", () => {
    console.warn("Chat websocket connection issue.");
  });
}

function disconnectChatSocket() {
  clearTimeout(state.wsReconnectTimer);

  if (state.chatSocket) {
    state.chatSocket.onclose = null;

    try {
      state.chatSocket.close();
    } catch (_) {}

    state.chatSocket = null;
  }
}

async function handleSocketEvent(data) {
  if (data.type === "message") {
    const message = data.message;

    if (state.activeChat && message) {
      const currentId = Number(state.user?.id);
      const activeId = Number(state.activeChat.id);

      const pairMatches = (
        Number(message.sender_id) === activeId &&
        Number(message.receiver_id) === currentId
      ) || (
        Number(message.sender_id) === currentId &&
        Number(message.receiver_id) === activeId
      );

      if (pairMatches) {
        addMessageToView(message);
      }
    }

    refreshChats();
    return;
  }

  if (data.type === "read_receipt") {
    if (
      state.activeChat &&
      Number(data.reader_id) === Number(state.activeChat.id)
    ) {
      $("chatMessages")?.querySelectorAll(
        ".message-row.mine small"
      ).forEach(node => {
        if (!node.textContent.includes("Seen")) {
          node.textContent = `${node.textContent} · Seen`;
        }
      });
    }

    return;
  }

  if (data.type === "typing") {
    if (
      state.activeChat &&
      Number(data.user_id) === Number(state.activeChat.id)
    ) {
      setText(
        "typingIndicator",
        data.typing
          ? `${state.activeChat.name} is typing…`
          : ""
      );
    }

    return;
  }

  if (data.type === "presence") {
    const chat = state.chats.find(
      item => Number(item.id) === Number(data.user_id)
    );

    if (chat) {
      chat.online = Boolean(data.online);
      renderChatList();
    }

    if (
      state.activeChat &&
      Number(state.activeChat.id) === Number(data.user_id)
    ) {
      setText(
        "chatPresence",
        data.online ? "online" : "offline"
      );

      state.activeChat.online = Boolean(data.online);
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

// ==========================================================
// VOICE / VIDEO CALLS — WEBRTC SIGNALING
// ==========================================================

function initCalls() {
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

function sendSignal(type, fields = {}) {
  if (
    !state.chatSocket ||
    state.chatSocket.readyState !== WebSocket.OPEN
  ) {
    toast(
      "Chat connection is offline. Reconnect before starting a call."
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

async function createPeerConnection() {
  const pc = new RTCPeerConnection({
    iceServers: [
      {
        urls: "stun:stun.l.google.com:19302"
      }
    ]
  });

  state.call.peer = pc;

  pc.onicecandidate = event => {
    if (event.candidate) {
      sendSignal(
        "ice_candidate",
        { candidate: event.candidate }
      );
    }
  };

  pc.ontrack = event => {
    const stream = event.streams?.[0];

    if (stream) {
      state.call.remoteStream = stream;

      $("remoteVideo").srcObject = stream;
      $("remoteVideo").hidden =
        state.call.mode !== "video";

      $("callAudioOnly").hidden =
        state.call.mode === "video";

      $("remoteVideo").muted = false;

      $("remoteVideo").play().catch(() => {});
    }
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") {
      setText("callState", "Connected");
    }

    if (
      ["failed", "disconnected"].includes(pc.connectionState)
    ) {
      setText(
        "callState",
        "Connection interrupted. Check network or TURN settings."
      );
    }
  };

  return pc;
}

async function getLocalMedia(mode) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      "Microphone/camera access needs HTTPS and a supported browser."
    );
  }

  const constraints = mode === "video"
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
    await navigator.mediaDevices.getUserMedia(constraints);

  state.call.stream = stream;

  $("localVideo").srcObject = stream;
  $("localVideo").hidden = mode !== "video";

  $("callAudioOnly").hidden = mode === "video";

  return stream;
}

async function startCall(mode) {
  if (!requireLogin() || !state.activeChat) return;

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

  setText(
    "callTitle",
    `${mode === "video" ? "Video" : "Voice"} call · ${state.call.partnerName}`
  );

  setText(
    "callState",
    "Waiting for the other member to answer..."
  );

  $("acceptCallButton").hidden = true;
  $("callModal").hidden = false;

  try {
    const stream = await getLocalMedia(mode);

    const pc = await createPeerConnection();

    stream.getTracks().forEach(track => {
      pc.addTrack(track, stream);
    });

    const offer = await pc.createOffer();

    await pc.setLocalDescription(offer);

    sendSignal(
      "call_offer",
      { description: pc.localDescription }
    );

  } catch (error) {
    toast(error.message || "Could not start the call.");
    finishCall(false);
  }
}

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
    data.mode === "video" ? "video" : "audio";

  state.call.pendingOffer = data.description;

  setText(
    "callTitle",
    `Incoming ${state.call.mode} call`
  );

  setText(
    "callState",
    `${state.call.partnerName} is calling you.`
  );

  $("acceptCallButton").hidden = false;
  $("callModal").hidden = false;
}

async function acceptIncomingCall() {
  if (!state.call.pendingOffer) return;

  $("acceptCallButton").disabled = true;

  try {
    const stream = await getLocalMedia(state.call.mode);

    const pc = await createPeerConnection();

    stream.getTracks().forEach(track => {
      pc.addTrack(track, stream);
    });

    await pc.setRemoteDescription(
      new RTCSessionDescription(state.call.pendingOffer)
    );

    for (
      const candidate of state.call.pendingCandidates.splice(0)
    ) {
      try {
        await pc.addIceCandidate(
          new RTCIceCandidate(candidate)
        );
      } catch (error) {
        console.warn(
          "Queued incoming ICE candidate error:",
          error
        );
      }
    }

    const answer = await pc.createAnswer();

    await pc.setLocalDescription(answer);

    sendSignal(
      "call_answer",
      { description: pc.localDescription }
    );

    state.call.pendingOffer = null;

    $("acceptCallButton").hidden = true;

    setText("callState", "Connecting...");

  } catch (error) {
    toast(
      error.message || "Could not accept the call."
    );

    finishCall(false);

  } finally {
    $("acceptCallButton").disabled = false;
  }
}

async function receiveCallAnswer(data) {
  if (!state.call.peer || !data.description) return;

  try {
    await state.call.peer.setRemoteDescription(
      new RTCSessionDescription(data.description)
    );

    for (
      const candidate of state.call.pendingCandidates.splice(0)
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

    setText("callState", "Connecting...");

  } catch (error) {
    console.warn("Call answer error:", error);
  }
}

async function receiveIceCandidate(data) {
  if (!data.candidate) return;

  if (
    !state.call.peer ||
    !state.call.peer.remoteDescription
  ) {
    state.call.pendingCandidates.push(data.candidate);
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

function toggleCallMic() {
  if (!state.call.stream) return;

  state.call.muted = !state.call.muted;

  state.call.stream.getAudioTracks().forEach(track => {
    track.enabled = !state.call.muted;
  });

  setText(
    "muteCallButton",
    state.call.muted ? "Mic off" : "Mic on"
  );
}

function toggleCallCamera() {
  if (
    !state.call.stream ||
    state.call.mode !== "video"
  ) {
    return;
  }

  state.call.cameraOff = !state.call.cameraOff;

  state.call.stream.getVideoTracks().forEach(track => {
    track.enabled = !state.call.cameraOff;
  });

  setText(
    "cameraCallButton",
    state.call.cameraOff ? "Camera off" : "Camera on"
  );
}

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

function finishCall(notify = false) {
  if (notify && state.call.partnerId) {
    sendSignal("call_end");
  }

  if (state.call.peer) {
    try {
      state.call.peer.close();
    } catch (_) {}
  }

  if (state.call.stream) {
    state.call.stream.getTracks().forEach(track => {
      track.stop();
    });
  }

  if (state.call.remoteStream) {
    state.call.remoteStream.getTracks().forEach(track => {
      track.stop();
    });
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

  if ($("remoteVideo")) {
    $("remoteVideo").srcObject = null;
  }

  if ($("localVideo")) {
    $("localVideo").srcObject = null;
  }

  if ($("callModal")) {
    $("callModal").hidden = true;
  }

  if ($("acceptCallButton")) {
    $("acceptCallButton").hidden = true;
  }
}

// ==========================================================
// SMALL ACTIONS
// ==========================================================

function initSmallActions() {
  if ($("profileJoined") && !state.user) {
    $("profileJoined").textContent = "Member";
  }
}

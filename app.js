/* ==========================================================
   TESTIMONY — CONNECT CHAT UPGRADE
   Append this file's contents to the VERY END of app.js.
   It overrides only chat-related functions; posts, profile,
   music, AI Council, auth and call signaling remain in place.
   ========================================================== */

function chatUpgradeClock(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
  return sameDay
    ? new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date)
    : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

function chatUpgradeMessageTime(value) {
  if (!value) return "Just now";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
  }).format(date);
}

function setChatPresence(online) {
  const label = $("chatPresence");
  if (!label) return;
  label.textContent = online ? "online" : "offline";
  label.classList.toggle("online", Boolean(online));
}

function initChats() {
  $("chatSearch")?.addEventListener("input", filterChatList);
  $("chatPeopleSearch")?.addEventListener("input", debounce(searchChatPeople, 300));
  $("newChatButton")?.addEventListener("click", () => $("chatPeopleSearch")?.focus());
  $("chatForm")?.addEventListener("submit", sendChatMessage);

  // Do not pass the browser InputEvent into sendTyping().
  // The old listener accidentally treated the event as forceStop=true.
  const messageInput = $("chatMessageInput");
  messageInput?.addEventListener("input", () => sendTyping(false));
  messageInput?.addEventListener("blur", () => sendTyping(true));
}

async function refreshChats() {
  if (!state.user) return;
  const box = $("chatList");
  try {
    const result = await apiRequest("/api/chats");
    state.chats = Array.isArray(result.chats) ? result.chats : [];
    renderChatList();
  } catch (error) {
    if (box) box.replaceChildren(make("div", "empty-state", error.message));
  }
}

function renderChatList() {
  const box = $("chatList");
  if (!box) return;
  box.replaceChildren();

  if (!state.chats.length) {
    box.appendChild(make("div", "empty-state", "No conversations yet. Search for a member below to start one."));
  } else {
    state.chats.forEach(chat => {
      const peerId = Number(chat.id);
      const active = Number(state.activeChat?.id) === peerId;
      const row = make("button", `chat-person-item${active ? " active" : ""}`);
      row.type = "button";
      row.dataset.chatUserId = String(peerId);

      const avatar = make("div", "chat-person-avatar");
      setAvatarElement(avatar, chat.avatar_url, chat.display_name || chat.name);

      const copy = make("div", "chat-person-copy");
      copy.append(make("strong", "", chat.display_name || chat.name || "Member"));
      const preview = make("small", "", chat.last_message || "Start a conversation");
      copy.appendChild(preview);

      const meta = make("div", "chat-person-meta");
      const time = chatUpgradeClock(chat.last_message_at);
      if (time) meta.appendChild(make("small", "chat-last-time", time));
      const unread = Number(chat.unread_count || 0);
      if (unread > 0) {
        meta.appendChild(make("span", "chat-unread-count", unread > 99 ? "99+" : String(unread)));
      }

      row.append(avatar, copy, meta);
      if (chat.online) row.appendChild(make("span", "online-dot"));
      row.addEventListener("click", () => openConversation(chat));
      box.appendChild(row);
    });
  }

  const unreadTotal = state.chats.reduce((total, chat) => total + Number(chat.unread_count || 0), 0);
  const badge = $("chatUnreadBadge");
  if (badge) {
    badge.hidden = unreadTotal < 1;
    badge.textContent = unreadTotal > 99 ? "99+" : String(unreadTotal);
  }
}

function filterChatList() {
  const search = $("chatSearch");
  const box = $("chatList");
  if (!search || !box) return;
  const term = search.value.toLowerCase().trim();
  box.querySelectorAll(".chat-person-item").forEach(row => {
    row.hidden = !row.textContent.toLowerCase().includes(term);
  });
}

async function openConversation(person) {
  if (!requireLogin()) return;
  const peerId = Number(person?.id);
  if (!Number.isInteger(peerId) || peerId <= 0 || peerId === Number(state.user?.id)) {
    toast("This conversation cannot be opened.");
    return;
  }

  // Stop the previous peer's typing state before changing conversations.
  sendTyping(true);
  clearTimeout(state.typingTimer);

  const knownChat = state.chats.find(item => Number(item.id) === peerId);
  const name = person.display_name || person.name || knownChat?.display_name || "Member";
  const online = typeof person.online === "boolean" ? person.online : Boolean(knownChat?.online);
  state.activeChat = {
    id: peerId,
    name,
    avatar_url: person.avatar_url || knownChat?.avatar_url || null,
    online
  };

  $("chatEmpty").hidden = true;
  $("chatActive").hidden = false;
  $("chatHeaderName").textContent = name;
  setChatPresence(online);
  $("typingIndicator").textContent = "";
  $("chatMessages").replaceChildren(make("div", "empty-state", "Loading messages..."));
  navigate("chats");

  try {
    const result = await apiRequest(`/api/messages/${peerId}?limit=100`);
    // Ignore a late response if the user has already opened another chat.
    if (Number(state.activeChat?.id) !== peerId) return;
    renderMessages(Array.isArray(result.messages) ? result.messages : []);
    await refreshChats();
  } catch (error) {
    if (Number(state.activeChat?.id) === peerId) {
      $("chatMessages").replaceChildren(make("div", "empty-state", error.message));
    }
  }
}

function renderMessages(messages) {
  const box = $("chatMessages");
  if (!box) return;
  box.replaceChildren();
  if (!messages.length) {
    box.appendChild(make("div", "empty-state", "No messages yet. Say hello to start the conversation."));
    return;
  }

  const ordered = [...messages].sort((a, b) => {
    const aId = Number(a.id || 0);
    const bId = Number(b.id || 0);
    if (aId && bId) return aId - bId;
    return new Date(a.created_at || 0) - new Date(b.created_at || 0);
  });
  ordered.forEach(addMessageToView);
  box.scrollTop = box.scrollHeight;
}

function addMessageToView(message) {
  if (!state.activeChat || !message) return;
  const box = $("chatMessages");
  if (!box) return;

  const messageId = Number(message.id || 0);
  if (messageId && box.querySelector(`[data-message-id="${messageId}"]`)) return;

  const placeholder = box.querySelector(".empty-state");
  if (placeholder) placeholder.remove();

  const mine = Number(message.sender_id) === Number(state.user?.id);
  const row = make("article", `message-row${mine ? " mine" : ""}`);
  if (messageId) row.dataset.messageId = String(messageId);
  const text = make("p", "message-text", message.text || "");
  const meta = make("small", "message-meta");
  const time = chatUpgradeMessageTime(message.created_at);
  if (mine) {
    const seen = Boolean(message.read_at);
    meta.dataset.messageStatus = seen ? "seen" : "sent";
    meta.textContent = `${time} · ${seen ? "Seen ✓✓" : "Sent ✓"}`;
  } else {
    meta.textContent = time;
  }
  row.append(text, meta);
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

async function sendChatMessage(event) {
  event.preventDefault();
  if (!requireLogin() || !state.activeChat) return;

  const input = $("chatMessageInput");
  const button = event.currentTarget.querySelector('button[type="submit"]');
  const text = input.value.trim();
  const peerId = Number(state.activeChat.id);
  if (!text) return;

  button.disabled = true;
  setStatus($("chatStatus"), "Sending...");
  try {
    // Use the authenticated REST endpoint for reliable persistence and an
    // acknowledgement. The backend notifies both WebSocket participants.
    // The view deduplicates the local message and the WebSocket echo by ID.
    const result = await apiRequest("/api/messages", {
      method: "POST",
      body: JSON.stringify({ receiver_id: peerId, text })
    });

    if (Number(state.activeChat?.id) === peerId && result.message) {
      addMessageToView(result.message);
    }
    // Do not clear text the user may have started typing in another chat.
    if (Number(state.activeChat?.id) === peerId && input.value.trim() === text) {
      input.value = "";
    }
    sendTyping(true);
    setStatus($("chatStatus"), "");
    await refreshChats();
    input.focus();
  } catch (error) {
    setStatus($("chatStatus"), error.message, true);
  } finally {
    button.disabled = false;
  }
}

function sendTyping(forceStop = false) {
  const socket = state.chatSocket;
  const input = $("chatMessageInput");
  if (!state.activeChat || !socket || socket.readyState !== WebSocket.OPEN) return;

  const typing = !forceStop && Boolean(input?.value.trim());
  try {
    socket.send(JSON.stringify({
      type: "typing",
      to: Number(state.activeChat.id),
      typing
    }));
  } catch (error) {
    console.warn("Could not send typing state:", error);
  }

  clearTimeout(state.typingTimer);
  if (typing) {
    const targetId = Number(state.activeChat.id);
    state.typingTimer = setTimeout(() => {
      if (Number(state.activeChat?.id) === targetId
          && state.chatSocket?.readyState === WebSocket.OPEN) {
        state.chatSocket.send(JSON.stringify({ type: "typing", to: targetId, typing: false }));
      }
    }, 1300);
  }
}

function connectChatSocket() {
  if (!state.user || !("WebSocket" in window)) return;
  disconnectChatSocket();

  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${location.host}${CONFIG.websocketPath}`);
  state.chatSocket = socket;

  socket.addEventListener("open", () => {
    console.info("TESTIMONY Connect websocket connected.");
    refreshChats();
  });

  socket.addEventListener("message", event => {
    let data;
    try { data = JSON.parse(event.data); }
    catch (_) { return; }
    handleSocketEvent(data);
  });

  socket.addEventListener("close", event => {
    // Ignore close events from sockets deliberately replaced by a newer one.
    if (state.chatSocket !== socket) return;
    state.chatSocket = null;
    if (event.code === 4401) {
      console.warn("TESTIMONY chat session is no longer authenticated.");
      return;
    }
    if (state.user) {
      clearTimeout(state.wsReconnectTimer);
      state.wsReconnectTimer = setTimeout(connectChatSocket, 4500);
    }
  });

  socket.addEventListener("error", () => {
    console.warn("TESTIMONY chat websocket connection issue.");
  });
}

function handleSocketEvent(data) {
  if (!data || typeof data !== "object") return;

  // On reconnect, sync the list of users who were already online.
  if (data.type === "connected") {
    const onlineIds = new Set((data.online_users || []).map(Number));
    state.chats.forEach(chat => { chat.online = onlineIds.has(Number(chat.id)); });
    if (state.activeChat) state.activeChat.online = onlineIds.has(Number(state.activeChat.id));
    if (state.activeChat) setChatPresence(state.activeChat.online);
    renderChatList();
    return;
  }

  if (data.type === "message") {
    const message = data.message;
    if (!message) return;
    const peerId = Number(state.activeChat?.id);
    const senderId = Number(message.sender_id);
    const receiverId = Number(message.receiver_id);
    const currentUserId = Number(state.user?.id);
    const belongsToOpenChat = peerId > 0
      && ((senderId === peerId && receiverId === currentUserId)
        || (senderId === currentUserId && receiverId === peerId));

    if (belongsToOpenChat) {
      if (senderId === peerId) {
        // Fetching history marks incoming messages as read on the server.
        apiRequest(`/api/messages/${peerId}?limit=100`)
          .then(history => {
            if (Number(state.activeChat?.id) === peerId) {
              renderMessages(history.messages || []);
              refreshChats();
            }
          })
          .catch(() => addMessageToView(message));
      } else {
        // Local REST response and websocket echo can race; IDs prevent duplicates.
        addMessageToView(message);
      }
    }
    refreshChats();
    return;
  }

  if (data.type === "read_receipt") {
    if (state.activeChat && Number(data.reader_id) === Number(state.activeChat.id)) {
      $("chatMessages")?.querySelectorAll(".message-row.mine .message-meta").forEach(meta => {
        meta.dataset.messageStatus = "seen";
        const current = meta.textContent.replace(/\s*·\s*(Sent|Seen)\s*✓{1,2}\s*$/, "");
        meta.textContent = `${current} · Seen ✓✓`;
      });
    }
    refreshChats();
    return;
  }

  if (data.type === "typing") {
    if (state.activeChat && Number(data.user_id) === Number(state.activeChat.id)) {
      const indicator = $("typingIndicator");
      if (!indicator) return;
      clearTimeout(window.__testimonyRemoteTypingTimer);
      indicator.textContent = data.typing ? `${state.activeChat.name} is typing…` : "";
      if (data.typing) {
        window.__testimonyRemoteTypingTimer = setTimeout(() => {
          if (indicator.textContent) indicator.textContent = "";
        }, 4500);
      }
    }
    return;
  }

  if (data.type === "presence") {
    const peerId = Number(data.user_id);
    const chat = state.chats.find(item => Number(item.id) === peerId);
    if (chat) chat.online = Boolean(data.online);
    if (state.activeChat && Number(state.activeChat.id) === peerId) {
      state.activeChat.online = Boolean(data.online);
      setChatPresence(Boolean(data.online));
    }
    renderChatList();
    return;
  }

  // Keep the existing WebRTC call signalling behaviour intact.
  if (data.type === "call_offer") { receiveCallOffer(data); return; }
  if (data.type === "call_answer") { receiveCallAnswer(data); return; }
  if (data.type === "ice_candidate") { receiveIceCandidate(data); return; }
  if (data.type === "call_end" || data.type === "call_decline") {
    toast(data.type === "call_end" ? "The call ended." : "The call was declined.");
    finishCall(false);
  }
}

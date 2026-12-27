TESTIMONY — CONNECT CHAT UPGRADE

Files:
- chat_upgrade.js
- chat_upgrade.css

These are safe, targeted overrides for the app.js and style.css versions
provided in the conversation. They do not replace main.py or index.html.

INSTALLATION
1. Make a backup copy of app.js and style.css.
2. Open chat_upgrade.js, copy ALL its contents, and paste them at the VERY
   END of your existing app.js. Do not remove the original app.js code.
3. Open chat_upgrade.css, copy ALL its contents, and paste them at the VERY
   END of your existing style.css. Do not remove the original CSS.
4. Save both files, commit/push them to GitHub, and allow Render to deploy.
5. Open the website and hard-refresh with Ctrl+F5.

WHAT THIS PATCH CHANGES
- Fixes typing indicator input handling.
- Sends text messages through the persistent REST endpoint so the browser
  receives a server acknowledgement even when WebSocket messaging is active.
- Prevents duplicate messages when the REST response and WebSocket echo race.
- Syncs people already online when a WebSocket reconnects.
- Improves active conversation state, timestamps, unread badges and chat list.
- Shows Sent / Seen status and refreshes history when the other person reads.
- Preserves existing auth, posts, profile, music, AI Council and WebRTC functions.

IMPORTANT
This patch does not add media attachments or voice-note recording. The current
HTML composer and backend message model only support text messages. Voice/video
call signalling remains the existing prototype; reliable calls across networks
may still require TURN configuration.

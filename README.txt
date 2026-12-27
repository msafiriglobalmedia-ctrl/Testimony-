TESTIMONY UI REFRESH — CONNECT BEYOND

Files included:
- index.html: clean interface, no hard-coded sample people/posts, animated splash screen and theme toggle.
- style.css: new responsive design and full light/dark theme styling.
- app.js: frontend controller connected to the existing FastAPI endpoints.

INSTALLATION:
1. Back up your current index.html, style.css and app.js.
2. Replace those three files in the TESTIMONY repository with these versions.
3. In main.py, change the PostCreate author default from "Msafiri" to "Community Member" (the frontend now sends this generic label too).
4. Keep your existing requirements.txt and the rest of main.py.
5. Commit and push:
   git add index.html style.css app.js main.py
   git commit -m "Refresh TESTIMONY UI with Connect Beyond branding and theme switch"
   git push origin main
6. Let Render deploy the new commit, then open https://testimony-u7ss.onrender.com and refresh.

IMPORTANT:
- The UI uses the existing API endpoints: GET /api/posts, POST /api/posts,
  POST /api/posts/{post_id}/like, POST /api/council and GET /api/health.
- Existing database records are not deleted. The hard-coded sample cards are removed.
- The AI Council still returns the rule-based prototype responses from main.py.
- The Light/Dark preference is saved in this browser using localStorage.

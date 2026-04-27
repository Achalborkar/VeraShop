import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { OAuth2Client } from "google-auth-library";
import { env } from "process";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const APP_URL = process.env.APP_URL || "http://localhost:3000";

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("CRITICAL ERROR: GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is not set in environment variables.");
  console.error("Please configure these in the AI Studio Secrets panel.");
}

// Ensure we have a clean redirect URI
const REDIRECT_URI = `${APP_URL.replace(/\/$/, "")}/auth/callback`;

const oauth2Client = new OAuth2Client(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);

app.use(express.json());

// API: Get Google Auth URL
app.get("/api/auth/url", (req, res) => {
  const scopes = [
    "openid",
    "email",
    "profile",
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/drive.file",
  ];

  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: scopes,
    prompt: "consent",
  });

  res.json({ url });
});

// Auth Callback Handler
app.get(["/auth/callback", "/auth/callback/"], async (req, res) => {
  const code = req.query.code as string;
  try {
    const { tokens } = await oauth2Client.getToken(code);
    console.log("Tokens acquired - Access:", !!tokens.access_token, "Refresh:", !!tokens.refresh_token, "Expires:", tokens.expiry_date);
    
    if (!tokens.refresh_token) {
      console.warn("No refresh token received. This might happen if the user didn't consent on this login or refresh_token was not requested.");
    }
    // We send the tokens back to the window.opener (the main App in the iframe)
    // The main App will then store them in memory/localStorage
    res.send(`
      <html>
        <body>
          <script>
            if (window.opener) {
              window.opener.postMessage({ 
                type: 'OAUTH_AUTH_SUCCESS', 
                tokens: ${JSON.stringify(tokens)} 
              }, '*');
              setTimeout(() => window.close(), 1000);
            } else {
              window.location.href = '/';
            }
          </script>
          <div style="font-family: sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; text-align: center;">
            <div style="background: #eef2ff; color: #4338ca; padding: 2rem; border-radius: 1rem; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);">
              <h2 style="margin: 0 0 0.5rem 0;">Authentication successful</h2>
              <p style="margin: 0; color: #6366f1;">This window will close automatically.</p>
            </div>
          </div>
        </body>
      </html>
    `);
  } catch (error) {
    console.error("Auth error during token exchange:", error);
    res.status(500).send(`
      <html>
        <body style="font-family: sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; text-align: center;">
          <div style="background: #fef2f2; color: #b91c1c; padding: 2rem; border-radius: 1rem; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);">
            <h2 style="margin: 0 0 0.5rem 0;">Authentication failed</h2>
            <p style="margin: 0; color: #ef4444;">Please try again or check server logs.</p>
            <button onclick="window.close()" style="margin-top: 1rem; background: #ef4444; color: white; border: none; padding: 0.5rem 1rem; border-radius: 0.5rem; cursor: pointer;">Close Window</button>
          </div>
        </body>
      </html>
    `);
  }
});

// API: Refresh Token
app.post("/api/auth/refresh", async (req, res) => {
  const { refresh_token } = req.body;
  if (!refresh_token) {
    return res.status(400).json({ error: "Refresh token is required" });
  }

  try {
    console.log("Attempting token refresh...");
    oauth2Client.setCredentials({ refresh_token });
    const { credentials } = await oauth2Client.refreshAccessToken();
    console.log("Token refresh successful");
    res.json(credentials);
  } catch (error: any) {
    console.error("Token refresh error:", error.message || error);
    res.status(401).json({ error: "Failed to refresh token", message: error.message });
  }
});

// Middleware to start the server
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

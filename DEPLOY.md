# Deploying SMARTCARE

## 1. Database (MongoDB Atlas, free)
1. Create a cluster, then a database user (username and password).
2. Network Access: add `0.0.0.0/0` (Render has no fixed IP).
3. Copy the connection string and add the database name: `mongodb+srv://USER:PASS@cluster.mongodb.net/smartcare`
4. Seed once from your computer: put that string in `server/.env` as `MONGO_URI`, then run `npm run seed --prefix server`.
   **The seed deletes all data. Never run it again on a live database.**

## 2A. Easiest: one service (frontend + backend together)
The Express server serves the built React app, so there is no CORS or API-URL setup.
1. Push this folder to GitHub (`.env` files are git-ignored).
2. Render: New > Blueprint (uses `render.yaml`), or New > Web Service with
   Build `npm install && npm run build`, Start `npm start --prefix server`.
3. Set env vars: `NODE_ENV=production`, `MONGO_URI`, `JWT_SECRET` (long random text),
   `CLIENT_URL=https://<your-service>.onrender.com`, and the `SMTP_*` / `MAIL_FROM` values.
4. Open `https://<your-service>.onrender.com/api/health`. It should show `{"ok":true,"db":true}`.

## 2B. Frontend on Vercel + backend on Render (use this for Vercel)
Vercel runs short-lived serverless functions. SMARTCARE's backend needs a server that stays on (Socket.IO live updates and the
check-in reminder / no-show cancel job), so the backend goes on Render and Vercel hosts the React app. They connect through two settings.

1. **Backend first.** Deploy the repo to Render as in 2A. Copy its URL, e.g. `https://smartcare-api.onrender.com`.
2. **Vercel:** New Project > import the repo. Set **Root Directory** to `client` (framework Vite is detected; `client/vercel.json` is included).
   Add env var **`VITE_API_URL`** = the Render URL (no trailing slash), then Deploy. Rebuild after changing it, because it is baked in at build time.
3. **Back to Render:** set **`CLIENT_URL`** = your Vercel URL, e.g. `https://smartcare.vercel.app` (comma-separate extra domains), and redeploy.
4. **Check:** open `<render-url>/api/health` (should show `"ok":true,"db":true`), then log in on the Vercel site.
   If login shows "Failed to fetch", `CLIENT_URL` does not exactly match the Vercel address, or `VITE_API_URL` is missing or has a typo.
   Vercel preview URLs differ from the production URL, so test on the production domain or add the preview URL to `CLIENT_URL`.

## Things to know
- QR camera scanning needs HTTPS. Render and Vercel provide it; the upload-image and typed-code options also work.
- Render's free tier sleeps when idle (the no-show cancel job and live updates pause) and may block outbound SMTP,
  so emails can fail there. Bookings still work because email errors are caught. Use a paid instance or check your host's mail policy.
- Payments are still the demo flow. Swap in Razorpay/Stripe before taking real money.

## Email codes (OTP) at sign-up
Every new patient and hospital account must enter a 6-digit code emailed to it before it can log in, so **SMTP must work in production**.
Gmail needs an App Password (`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`). Render's free tier blocks outbound SMTP on ports 25, 465 and 587,
so use a paid instance or a provider that offers port 2525 (for example Brevo: `smtp-relay.brevo.com`, port 2525; confirm in the provider's docs).
In local development without SMTP, the code is printed in the server console and an Ethereal preview link is logged.
Existing and seeded accounts are already verified.

# SMARTCARE – Hospital Bed Availability Tracker (MERN + Socket.IO)
Requires Node 18+ and MongoDB (local or Atlas).

**Run everything (frontend + backend connected):**

    npm install          # installs root, server and client
    npm run seed         # loads demo data (MongoDB must be running)
    npm run dev          # API on :5000 + web on http://localhost:5173

The web app talks to the API through a built-in proxy (`client/vite.config.js`). Create `server/.env` by copying `server/.env.example`, then set your MongoDB connection and Gmail SMTP credentials before testing email OTP.
**Single-port mode:** `npm start` builds the client and serves it from the API at http://localhost:5000.

Demo logins (password `password123`): patient@smartcare.dev, hospital@smartcare.dev, admin@smartcare.dev, pending@smartcare.dev
All hospital data is simulated.

## Email, payment and no-show rules
- For real email delivery, configure `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASS` (Google App Password, not your normal password), and `MAIL_FROM` in `server/.env`. Do not leave SMTP values empty in production. Without SMTP in development, Ethereal test mail is used; it does not reach a real inbox.
- Test SMTP before registering: `npm run test:email -- recipient@example.com` from the `server` directory. The command verifies the SMTP connection and sends a test message.
- The API responds success only after the SMTP server accepts the OTP email. Actual inbox delivery time depends on Gmail and the recipient mail provider; check Spam/Junk if it is not in Inbox.
- Payment is a **demo**: bookings are marked paid instantly. Replace the marked block in `server/index.js` with Razorpay/Stripe for real money.
- Paid bookings are approved automatically; staff admit patients by scanning the QR.
- Hospitals paste a Google Maps link (or lat/lng) when registering; no Maps API key is used.
- Alert email at check-in time; auto-cancel + refund after NO_SHOW_GRACE_MIN (default 30) minutes.
- The camera scanner needs `localhost` or HTTPS; a manual code box is the fallback.

## Erode hospitals
`npm run seed` also imports every hospital OpenStreetMap lists within 15 km of Erode (needs internet). Re-run `npm run import:erode` any time to add new ones; existing names are skipped. Bed counts are simulated until each hospital logs in and updates them.

## Google Maps (no API key needed)
Hospitals paste a Google Maps share link (or latitude/longitude) when they register, and can update it later on the Hospital desk. Patients open Google Maps directions while booking a bed. No Google Maps key or `.env` file is needed in `client/`.

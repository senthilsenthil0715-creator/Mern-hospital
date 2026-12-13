# SMARTCARE email OTP setup

## Local setup

1. Install Node.js 18+ and start MongoDB (or create a MongoDB Atlas database).
2. Copy `server/.env.example` to `server/.env`.
3. Set `MONGO_URI` and a long random `JWT_SECRET`.
4. For Gmail, enable 2-Step Verification on the sender Google account and create an App Password. Use that 16-character App Password in `SMTP_PASS`; do not use your normal Gmail password. Spaces in a copied App Password are automatically removed.
5. Set these values in `server/.env`:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=your-sender@gmail.com
SMTP_PASS=your-16-character-app-password
MAIL_FROM=SMARTCARE <your-sender@gmail.com>
```

`MAIL_FROM` should use the same Gmail address as `SMTP_USER`. Never commit `server/.env` or share its contents.

6. From the project root run `npm install`, then `npm run dev`.
7. In a second terminal, run `cd server` then `npm run test:email -- recipient@example.com`. Continue with OTP registration only after the test succeeds.

## Production (Render)

Set the same SMTP variables in the Render service Environment settings. Also set `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL` (the exact deployed frontend origin, without a trailing slash), and `NODE_ENV=production`. Keep the Gmail App Password private. Redeploy after changing environment variables.

## Expected behavior and limits

The registration/login API waits for the SMTP send operation and reports a clear error if SMTP rejects the message. A successful SMTP response means Gmail accepted the message for processing; no application can guarantee that it appears in the recipient's Inbox within exactly one second. Delivery can be delayed by Gmail, spam filtering, or the recipient provider. Check Spam/Junk and verify the recipient address.

In development only, if SMTP variables are absent, the project uses an Ethereal test inbox. Those test messages do not reach the user's real email account. Production mode intentionally fails with a configuration error instead of silently pretending to send.

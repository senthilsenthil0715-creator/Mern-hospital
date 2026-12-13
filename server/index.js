import 'dotenv/config';
import express from 'express'; import cors from 'cors'; import http from 'http'; import mongoose from 'mongoose';
import bcrypt from 'bcryptjs'; import jwt from 'jsonwebtoken'; import { Server } from 'socket.io';
import { User, Hospital, Reservation, Alert, Notification, Log, BED_TYPES, FEES } from './models.js';
import { sendMail, sendReceipt, receiptHtml, fmt } from './mailer.js';
import crypto from 'crypto'; import path from 'path'; import fs from 'fs'; import { fileURLToPath } from 'url';

const app = express(), server = http.createServer(app);
const ORIGINS = (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
if (process.env.NODE_ENV === 'production') {
  const missing = ['JWT_SECRET', 'MONGO_URI', 'CLIENT_URL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS']
    .filter(key => !String(process.env[key] || '').trim());
  if (missing.length) {
    console.error(`Missing required production environment variables: ${missing.join(', ')}`);
    process.exit(1);
  }
  if (String(process.env.JWT_SECRET).length < 32) {
    console.error('JWT_SECRET must be at least 32 characters in production.');
    process.exit(1);
  }
}
const SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';
const io = new Server(server, { cors: { origin: ORIGINS } });
app.set('trust proxy', 1); app.use(cors({ origin: ORIGINS })); app.use(express.json());
app.get('/api/health', (req, res) => res.json({ ok: true, db: mongoose.connection.readyState === 1 }));

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const sign = u => jwt.sign({ id: u._id }, SECRET, { expiresIn: '7d' });
const pub = u => ({ id: u._id, name: u.name, email: u.email, role: u.role, hospital: u.hospital });
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fail = (res, code, error) => res.status(code).json({ error });
const auth = (...roles) => wrap(async (req, res, next) => {
  try { const { id } = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), SECRET); req.user = await User.findById(id); } catch { req.user = null; }
  if (!req.user) return fail(res, 401, 'Please log in');
  if (roles.length && !roles.includes(req.user.role)) return fail(res, 403, 'Your role cannot do this');
  next();
});
const own = (req, hid) => req.user.role === 'super_admin' || String(req.user.hospital) === String(hid);
const log = (user, action, meta) => Log.create({ user, action, meta }).catch(() => {});
const notify = async (user, text) => { const n = await Notification.create({ user, text }); io.to(String(user)).emit('notification', n); };
const checkAlerts = async h => {
  for (const b of h.beds.filter(b => b.available > 0)) {
    const alerts = await Alert.find({ active: true, bedType: b.type, city: { $in: ['', (h.city || '').toLowerCase()] } });
    for (const a of alerts) { await notify(a.user, `${b.available} ${b.type} bed(s) now available at ${h.name}`); a.active = false; await a.save(); }
  }
};
const GMAPS = /^https:\/\/(www\.google\.com\/maps|maps\.google\.com|maps\.app\.goo\.gl|goo\.gl\/maps)\b/;
// A hospital gives either a Google Maps link, or latitude/longitude, or both.
const locate = b => {
  const url = String(b.mapsUrl || '').trim(), has = v => String(v ?? '').trim() !== '';
  if (url && !GMAPS.test(url)) return { error: 'Use a Google Maps link (https://maps.app.goo.gl/... or https://www.google.com/maps/...)' };
  let lat = Number(b.lat), lng = Number(b.lng);
  if (!(has(b.lat) && has(b.lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) {
    lat = lng = undefined;
    const m = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || url.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || url.match(/[?&](?:q|query|destination|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (m) { lat = +m[1]; lng = +m[2]; }
  }
  if (!url && lat === undefined) return { error: 'Paste a Google Maps link, or enter latitude and longitude' };
  return { mapsUrl: url, lat, lng };
};
const dist = (a, b, c, d) => { const r = x => x * Math.PI / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };

io.on('connection', s => s.on('join', token => { try { s.join(String(jwt.verify(token, SECRET).id)); } catch {} }));

// ---- Auth (with lockout after 5 failed logins) ----
const fails = new Map();
// ---- Email OTP verification (patients and hospital admins) ----
const hashOtp = (email, otp) => crypto.createHash('sha256').update(`${email}:${otp}:${SECRET}`).digest('hex');
const html = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function sendOtp(u) {
  const otp = String(crypto.randomInt(100000, 1000000));
  const previous = { otpHash: u.otpHash, otpExpires: u.otpExpires, otpTries: u.otpTries, otpSentAt: u.otpSentAt };
  u.otpHash = hashOtp(u.email, otp);
  u.otpExpires = new Date(Date.now() + 10 * 60000);
  u.otpTries = 0;
  u.otpSentAt = new Date();
  await u.save();
  try {
    await sendMail(u.email, `Your SMARTCARE verification code: ${otp}`, `<div style="font-family:Arial,sans-serif;max-width:480px"><h2 style="color:#0e7c86">Verify your email</h2>
      <p>Hi ${html(u.name)}, use this code to finish opening your SMARTCARE ${u.role === 'hospital_admin' ? 'hospital' : 'patient'} account:</p>
      <p style="font-size:34px;letter-spacing:10px;margin:16px 0"><b>${otp}</b></p><p>It expires in 10 minutes. If you didn't sign up, ignore this email.</p></div>`);
  } catch (error) {
    // Do not leave an unusable OTP active when the SMTP server rejects the message.
    Object.assign(u, previous);
    await u.save();
    throw error;
  }
}
app.post('/api/auth/verify-otp', wrap(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase(), otp = String(req.body.otp || '').trim(), u = await User.findOne({ email });
  if (!u || u.verified !== false) return fail(res, 400, 'This account does not need verification. Please log in.');
  if (!u.otpHash || !u.otpExpires || u.otpExpires < new Date()) return fail(res, 400, 'The code has expired. Request a new one.');
  if (u.otpTries >= 5) return fail(res, 429, 'Too many wrong codes. Request a new one.');
  if (hashOtp(email, otp) !== u.otpHash) { u.otpTries += 1; await u.save(); return fail(res, 400, `Wrong code. ${Math.max(0, 5 - u.otpTries)} tries left.`); }
  u.verified = true; u.otpHash = undefined; u.otpExpires = undefined; await u.save(); log(u._id, 'email_verified');
  res.json({ token: sign(u), user: pub(u) });
}));
app.post('/api/auth/resend-otp', wrap(async (req, res) => {
  const u = await User.findOne({ email: String(req.body.email || '').toLowerCase() });
  if (u && u.verified === false) {
    if (u.otpSentAt && Date.now() - u.otpSentAt < 60000) return fail(res, 429, 'Please wait a minute before requesting another code.');
    await sendOtp(u);
  }
  res.json({ ok: true });
}));
app.post('/api/auth/register', wrap(async (req, res) => {
  const { name, email, password, role = 'patient', hospital } = req.body;
  if (!name || !email || !password || password.length < 6) return fail(res, 400, 'Name, email and a password of 6+ characters are required');
  if (!['patient', 'hospital_admin'].includes(role)) return fail(res, 400, 'Invalid role');
  const exists = await User.findOne({ email: email.toLowerCase() });
  if (exists?.verified === false) { if (!exists.otpSentAt || Date.now() - exists.otpSentAt > 60000) await sendOtp(exists); return res.json({ needsVerification: true, email: exists.email }); }
  if (exists) return fail(res, 409, 'This email is already registered');
  const u = new User({ name, email, password: await bcrypt.hash(password, 10), role, verified: false });
  if (role === 'hospital_admin') {
    if (!hospital?.name || !hospital?.city) return fail(res, 400, 'Hospital name and city are required');
    const loc = locate({ lat: hospital.lat, lng: hospital.lng, mapsUrl: hospital.mapsUrl }); if (loc.error) return fail(res, 400, loc.error);
    const h = await Hospital.create({ name: hospital.name, city: hospital.city, address: hospital.address, phone: hospital.phone,
      lat: loc.lat, lng: loc.lng, mapsUrl: loc.mapsUrl, beds: ['General', 'ICU', 'Emergency', 'Private'].map(type => ({ type })) });
    u.hospital = h._id;
  }
  await u.save(); log(u._id, 'register'); await sendOtp(u); res.status(201).json({ needsVerification: true, email: u.email });
}));
app.post('/api/auth/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase(), f = fails.get(email);
  if (f && f.n >= 5 && Date.now() - f.t < 15 * 60000) return fail(res, 429, 'Too many failed attempts. Try again in 15 minutes.');
  const u = await User.findOne({ email });
  if (!u || !(await bcrypt.compare(req.body.password || '', u.password))) {
    fails.set(email, { n: (f?.n || 0) + 1, t: Date.now() }); log(u?._id, 'login_failed', { email, ip: req.ip });
    return fail(res, 401, 'Email or password is incorrect');
  }
  if (u.verified === false) {
    if (!u.otpSentAt || Date.now() - u.otpSentAt > 60000) await sendOtp(u);
    return res.status(403).json({ error: 'Please verify your email. We sent you a code.', needsVerification: true, email: u.email });
  }
  fails.delete(email); log(u._id, 'login', { ip: req.ip }); res.json({ token: sign(u), user: pub(u) });
}));
app.get('/api/auth/me', auth(), (req, res) => res.json(pub(req.user)));
app.get('/api/notifications', auth(), wrap(async (req, res) => res.json(await Notification.find({ user: req.user._id }).sort('-createdAt').limit(50))));
app.post('/api/notifications/read', auth(), wrap(async (req, res) => { await Notification.updateMany({ user: req.user._id }, { read: true }); res.json({ ok: true }); }));

// ---- Hospitals & smart ranking ----
app.get('/api/hospitals', wrap(async (req, res) => {
  const { city, bedType, lat, lng, emergency, maxKm, sort } = req.query, f = { approved: true };
  if (city) f.city = new RegExp(esc(city), 'i');
  if (emergency === 'true') f.emergency = true;
  const list = (await Hospital.find(f).lean()).map(h => {
    const avail = bedType ? (h.beds.find(b => b.type === bedType)?.available || 0) : h.beds.reduce((s, b) => s + b.available, 0);
    const distance = lat && lng && h.lat != null ? +dist(+lat, +lng, h.lat, h.lng).toFixed(1) : null;
    const score = (avail > 0 ? 100 : 0) + Math.min(avail, 20) * 2 - (distance ?? 0) * 3 + h.rating * 2 + (h.emergency ? 5 : 0);
    const { lat: _la, lng: _lo, address: _ad, mapsUrl: _mu, ...safe } = h; // location stays private until a patient books
    return { ...safe, avail, distance, score: Math.round(score) };
  });
  const near = list.filter(h => !(+maxKm > 0) || h.distance == null || h.distance <= +maxKm);
  res.json(near.sort((a, b) => sort === 'distance' && a.distance != null ? a.distance - b.distance : b.score - a.score));
}));
app.get('/api/hospitals/:id', auth(), wrap(async (req, res) => {
  const h = await Hospital.findById(req.params.id); if (!h) return fail(res, 404, 'Hospital not found');
  if (own(req, h._id)) return res.json(h);
  const { lat, lng, address, mapsUrl, ...safe } = h.toObject(); res.json(safe);
}));
// Directions are given only to logged-in patients, from the booking form
app.get('/api/hospitals/:id/directions', auth('patient', 'ambulance', 'coordinator'), wrap(async (req, res) => {
  const h = await Hospital.findOne({ _id: req.params.id, approved: true }); if (!h) return fail(res, 404, 'Hospital not found');
  res.json({ url: h.mapsUrl || `https://www.google.com/maps/dir/?api=1&destination=${h.lat},${h.lng}` });
}));
app.put('/api/hospitals/:id/beds', auth('hospital_admin', 'staff', 'super_admin'), wrap(async (req, res) => {
  if (!own(req, req.params.id)) return fail(res, 403, 'You can only update your own hospital');
  const { type } = req.body, total = Number(req.body.total), occupied = Number(req.body.occupied);
  if (!BED_TYPES.includes(type) || !(total >= 0) || !(occupied >= 0)) return fail(res, 400, 'Enter a valid bed type and counts');
  const h = await Hospital.findById(req.params.id); if (!h) return fail(res, 404, 'Hospital not found');
  let b = h.beds.find(x => x.type === type); if (!b) { h.beds.push({ type }); b = h.beds[h.beds.length - 1]; }
  if (occupied + b.reserved > total) return fail(res, 400, `Total must cover occupied + ${b.reserved} reserved beds`);
  Object.assign(b, { total, occupied, available: total - occupied - b.reserved, updatedAt: new Date() });
  await h.save(); log(req.user._id, 'beds_update', { hospital: h._id, type, total, occupied });
  io.emit('beds:update', { id: h._id }); checkAlerts(h).catch(console.error); res.json(h);
}));

app.put('/api/hospitals/:id/location', auth('hospital_admin', 'staff', 'super_admin'), wrap(async (req, res) => {
  if (!own(req, req.params.id)) return fail(res, 403, 'You can only update your own hospital');
  const loc = locate(req.body); if (loc.error) return fail(res, 400, loc.error);
  const h = await Hospital.findByIdAndUpdate(req.params.id, { $set: { mapsUrl: loc.mapsUrl, ...(loc.lat != null ? { lat: loc.lat, lng: loc.lng } : {}) } }, { new: true });
  if (!h) return fail(res, 404, 'Hospital not found');
  log(req.user._id, 'location_update', { hospital: h._id }); io.emit('beds:update', { id: h._id }); res.json(h);
}));

// ---- Reservations, payment, check-in (atomic: a bed can't be taken twice) ----
const MOVES = { APPROVED: { from: ['PENDING'], inc: {} }, REJECTED: { from: ['PENDING', 'APPROVED'], inc: { reserved: -1, available: 1 } },
  CANCELLED: { from: ['PENDING', 'APPROVED'], inc: { reserved: -1, available: 1 } }, ADMITTED: { from: ['PENDING', 'APPROVED'], inc: { reserved: -1, occupied: 1 } },
  DISCHARGED: { from: ['ADMITTED'], inc: { occupied: -1, available: 1 } } };
const GRACE_MIN = +process.env.NO_SHOW_GRACE_MIN || 30;
const full = id => Reservation.findById(id).populate('patient', 'name email').populate('hospital', 'name address city phone');
const refund = async (r, reason) => {
  if (r.payment?.status !== 'PAID') return;
  r.payment.status = 'REFUNDED'; r.payment.refundedAt = new Date(); await r.save();
  const f = await full(r._id);
  sendMail(f.patient.email, `Refund of ₹${f.amount} for booking ${f.code}`, receiptHtml(f, `Booking ${f.status.toLowerCase()}: ₹${f.amount} refunded`) + `<p>Reason: ${reason}</p>`);
};
async function applyMove(r, status, extra = {}) {
  const m = MOVES[status];
  const upd = await Reservation.findOneAndUpdate({ _id: r._id, status: r.status }, { status, ...extra }, { new: true });
  if (!upd) return null;
  if (Object.keys(m.inc).length) {
    const inc = Object.fromEntries(Object.entries(m.inc).map(([k, v]) => ['beds.$.' + k, v]));
    const h = await Hospital.findOneAndUpdate({ _id: upd.hospital, 'beds.type': upd.bedType }, { $inc: inc, $set: { 'beds.$.updatedAt': new Date() } }, { new: true });
    io.emit('beds:update', { id: upd.hospital }); if (h && m.inc.available > 0) checkAlerts(h).catch(console.error);
  }
  io.emit('reservation:new', { hospital: String(upd.hospital) });
  notify(upd.patient, `Booking ${upd.code} is now ${status}`).catch(console.error);
  if (['CANCELLED', 'REJECTED'].includes(status)) refund(upd, extra.cancelReason || 'Booking cancelled').catch(console.error);
  return upd;
}
app.post('/api/reservations', auth('patient', 'ambulance', 'coordinator'), wrap(async (req, res) => {
  const { hospitalId, bedType, patientName, phone, emergency, paymentMethod } = req.body;
  const checkIn = new Date(req.body.checkIn), checkOut = new Date(req.body.checkOut);
  if (!patientName || !phone || !FEES[bedType]) return fail(res, 400, 'Patient name, phone and bed type are required');
  if (isNaN(checkIn) || isNaN(checkOut) || checkIn < Date.now() - 5 * 60000 || checkOut <= checkIn) return fail(res, 400, 'Choose a future check-in time and a check-out time after it');
  if (!['UPI', 'Card', 'NetBanking'].includes(paymentMethod)) return fail(res, 400, 'Choose a payment method');
  if (await Reservation.findOne({ patient: req.user._id, hospital: hospitalId, bedType, status: { $in: ['PENDING', 'APPROVED'] } }))
    return fail(res, 409, 'You already have an active booking for this bed type here');
  const h = await Hospital.findOneAndUpdate({ _id: hospitalId, approved: true, beds: { $elemMatch: { type: bedType, available: { $gt: 0 } } } },
    { $inc: { 'beds.$.available': -1, 'beds.$.reserved': 1 }, $set: { 'beds.$.updatedAt': new Date() } }, { new: true });
  if (!h) return fail(res, 409, 'No bed of this type is available right now');
  const code = 'SC-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
  // Demo payment gateway: marked paid instantly. Replace with Razorpay/Stripe order + signature verification for real money.
  const payment = { method: paymentMethod, txnId: 'PAY-' + Math.random().toString(36).slice(2, 12).toUpperCase(), status: 'PAID', paidAt: new Date() };
  const r = await Reservation.create({ patient: req.user._id, hospital: h._id, bedType, patientName, phone, emergency: !!emergency, code, checkIn, checkOut, amount: FEES[bedType], payment, status: 'APPROVED' }); // paid = auto-approved
  io.emit('beds:update', { id: h._id }); io.emit('reservation:new', { hospital: String(h._id) }); log(req.user._id, 'reserve', { code });
  full(r._id).then(sendReceipt).catch(console.error);
  res.status(201).json(r);
}));
app.get('/api/reservations/mine', auth(), wrap(async (req, res) =>
  res.json(await Reservation.find({ patient: req.user._id }).populate('hospital', 'name city phone').sort('-createdAt'))));
app.get('/api/reservations/hospital', auth('hospital_admin', 'staff'), wrap(async (req, res) =>
  res.json(await Reservation.find({ hospital: req.user.hospital }).sort('-createdAt').limit(100))));
app.post('/api/reservations/:id/receipt', auth(), wrap(async (req, res) => {
  const f = await full(req.params.id);
  if (!f || String(f.patient._id) !== String(req.user._id)) return fail(res, 404, 'Booking not found');
  await sendReceipt(f); res.json({ ok: true });
}));
app.post('/api/reservations/checkin', auth('hospital_admin', 'staff'), wrap(async (req, res) => {
  const m = String(req.body.code || '').toUpperCase().match(/SC-[A-Z0-9]+/);
  if (!m) return fail(res, 400, 'That is not a SMARTCARE booking QR code');
  const r = await Reservation.findOne({ code: m[0] });
  if (!r) return fail(res, 404, `No booking found for ${m[0]}`);
  if (String(r.hospital) !== String(req.user.hospital)) return fail(res, 403, 'This booking is for a different hospital. Log in with that hospital\'s account to admit the patient.');
  if (req.body.dry) return res.json({ ...r.toObject(), canAdmit: ['PENDING', 'APPROVED'].includes(r.status) }); // lookup only, nothing changes
  if (!['PENDING', 'APPROVED'].includes(r.status)) return fail(res, 400, `This booking is ${r.status === 'ADMITTED' ? 'already admitted' : r.status.toLowerCase()}, so it cannot be admitted`);
  const upd = await applyMove(r, 'ADMITTED', { arrivedAt: new Date() });
  if (!upd) return fail(res, 409, 'Booking changed meanwhile. Scan again.');
  log(req.user._id, 'qr_checkin', { code: r.code }); res.json(upd);
}));
app.patch('/api/reservations/:id', auth(), wrap(async (req, res) => {
  const { status } = req.body, m = MOVES[status]; if (!m) return fail(res, 400, 'Unknown status');
  if (status === 'ADMITTED') return fail(res, 400, 'Admit patients by scanning their booking QR code');
  const r = await Reservation.findById(req.params.id); if (!r) return fail(res, 404, 'Booking not found');
  const allowed = status === 'CANCELLED' ? String(r.patient) === String(req.user._id)
    : ['hospital_admin', 'staff'].includes(req.user.role) && own(req, r.hospital);
  if (!allowed) return fail(res, 403, 'You cannot change this booking');
  if (!m.from.includes(r.status)) return fail(res, 400, `Cannot change ${r.status} to ${status}`);
  const extra = { CANCELLED: { cancelReason: 'Cancelled by patient' }, REJECTED: { cancelReason: 'Declined by hospital' },
    ADMITTED: { arrivedAt: new Date() }, DISCHARGED: { checkedOutAt: new Date() } }[status] || {};
  const upd = await applyMove(r, status, extra);
  if (!upd) return fail(res, 409, 'Booking was changed by someone else. Refresh and try again.');
  log(req.user._id, 'reservation_' + status, { code: r.code }); res.json(upd);
}));

// ---- No-show job: alert at check-in time, auto-cancel + refund after the grace period ----
setInterval(async () => {
  try {
    const now = Date.now();
    for (const r of await Reservation.find({ status: { $in: ['PENDING', 'APPROVED'] }, checkIn: { $lte: new Date(now) }, alertSent: false }).populate('patient', 'email').populate('hospital', 'name')) {
      await Reservation.updateOne({ _id: r._id }, { alertSent: true });
      sendMail(r.patient.email, `Please check in: booking ${r.code}`, `<p>Your check-in time at <b>${r.hospital.name}</b> was ${fmt(r.checkIn)} and you haven't checked in yet.</p><p>Please arrive within ${GRACE_MIN} minutes. Otherwise the booking will be cancelled automatically and ₹${r.amount} refunded.</p>`);
      notify(r.patient._id, `Check-in reminder for ${r.code}: arrive within ${GRACE_MIN} min`).catch(console.error);
    }
    for (const r of await Reservation.find({ status: { $in: ['PENDING', 'APPROVED'] }, checkIn: { $lte: new Date(now - GRACE_MIN * 60000) } }))
      await applyMove(r, 'CANCELLED', { cancelReason: `Not checked in within ${GRACE_MIN} minutes of the check-in time` });
  } catch (e) { console.error('No-show job:', e.message); }
}, 60000);

// ---- Availability alerts ----
app.post('/api/alerts', auth('patient'), wrap(async (req, res) => {
  if (!BED_TYPES.includes(req.body.bedType)) return fail(res, 400, 'Choose a bed type');
  res.status(201).json(await Alert.create({ user: req.user._id, bedType: req.body.bedType, city: (req.body.city || '').trim().toLowerCase() }));
}));
app.get('/api/alerts', auth('patient'), wrap(async (req, res) => res.json(await Alert.find({ user: req.user._id }).sort('-createdAt'))));
app.delete('/api/alerts/:id', auth('patient'), wrap(async (req, res) => { await Alert.deleteOne({ _id: req.params.id, user: req.user._id }); res.json({ ok: true }); }));

// ---- Super admin ----
app.get('/api/admin/stats', auth('super_admin'), wrap(async (req, res) => {
  const hs = await Hospital.find().sort('-createdAt').lean(), sum = k => hs.reduce((s, h) => s + h.beds.reduce((t, b) => t + b[k], 0), 0);
  res.json({ hospitals: hs.length, pending: hs.filter(h => !h.approved).length, users: await User.countDocuments(),
    reservations: await Reservation.countDocuments(), total: sum('total'), occupied: sum('occupied'), available: sum('available'), list: hs,
    logs: await Log.find().sort('-createdAt').limit(15).populate('user', 'name').lean() });
}));
app.patch('/api/admin/hospitals/:id', auth('super_admin'), wrap(async (req, res) => {
  const h = await Hospital.findByIdAndUpdate(req.params.id, { approved: !!req.body.approved }, { new: true }); if (!h) return fail(res, 404, 'Hospital not found');
  for (const u of await User.find({ hospital: h._id })) notify(u._id, `${h.name} was ${h.approved ? 'approved' : 'suspended'}`).catch(console.error);
  log(req.user._id, 'hospital_approval', { hospital: h._id, approved: h.approved }); io.emit('beds:update', { id: h._id }); res.json(h);
}));

app.use('/api', (req, res) => fail(res, 404, 'Unknown API route'));
const webDist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');
if (fs.existsSync(webDist)) { app.use(express.static(webDist)); app.get(/^\/(?!api|socket\.io).*/, (req, res) => res.sendFile(path.join(webDist, 'index.html'))); }
app.use((err, req, res, next) => { console.error(err); if (res.headersSent) return next(err); if (err.name === 'CastError') return fail(res, 400, 'Invalid id'); if (err.message?.startsWith('Unable to send email:') || err.message?.startsWith('Email is not configured')) return fail(res, 503, err.message); return fail(res, 500, 'Server error. Check the backend logs for details.'); });
mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/smartcare')
  .then(() => server.listen(process.env.PORT || 5000, () => console.log('SMARTCARE API on port', process.env.PORT || 5000)))
  .catch(e => { console.error('MongoDB connection failed:', e.message); process.exit(1); });

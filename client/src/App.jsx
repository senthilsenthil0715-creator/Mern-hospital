import { useEffect, useState, useCallback } from 'react';
import { io } from 'socket.io-client'; import QRCode from 'qrcode'; import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'; import { api, BASE } from './api';

const BEDS = ['General','ICU','Emergency','Private','Semi-Private','NICU','PICU','Maternity','Isolation','Ventilator'];
const FEES = { General: 500, ICU: 3000, Emergency: 1000, Private: 2000, 'Semi-Private': 1200, NICU: 3000, PICU: 3000, Maternity: 1500, Isolation: 1500, Ventilator: 4000 };
const GRACE = 30, socket = io(BASE || undefined);
const when = d => d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-';
const local = d => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const ago = d => { const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const level = n => n === 0 ? 'full' : n <= 5 ? 'low' : 'ok';
const useLive = (event, fn) => useEffect(() => { socket.on(event, fn); return () => socket.off(event, fn); }, [event, fn]);

export default function App() {
  const [user, setUser] = useState(null), [view, setView] = useState('search'), [notes, setNotes] = useState([]), [toast, setToast] = useState('');
  const flash = t => { setToast(t); setTimeout(() => setToast(''), 3500); };
  useEffect(() => { if (localStorage.getItem('token')) api('/auth/me').then(setUser).catch(() => localStorage.removeItem('token')); }, []);
  useEffect(() => { if (!user) return; socket.emit('join', localStorage.getItem('token')); api('/notifications').then(setNotes).catch(() => {}); }, [user]);
  useLive('notification', useCallback(n => { setNotes(x => [n, ...x]); flash(n.text); }, []));
  const login = d => { localStorage.setItem('token', d.token); setUser(d.user); setView(d.user.role === 'hospital_admin' ? 'hospital' : d.user.role === 'super_admin' ? 'admin' : 'search'); };
  const logout = () => { localStorage.removeItem('token'); setUser(null); setView('search'); };
  const unread = notes.filter(n => !n.read).length, r = user?.role;
  const tabs = [['search', 'Find a bed'], ...(r === 'patient' ? [['mine', 'My reservations'], ['alerts', 'Alerts']] : []),
    ...(['hospital_admin', 'staff'].includes(r) ? [['hospital', 'Hospital desk']] : []), ...(r === 'super_admin' ? [['admin', 'Network admin']] : []),
    ...(user ? [['notes', `Inbox${unread ? ` (${unread})` : ''}`]] : [['auth', 'Log in']])];
  const props = { user, flash, go: setView };
  return <>
    <header className="top"><div className="brand"><span className="cross">+</span>SMARTCARE</div>
      <nav>{tabs.map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
        {user && <button onClick={logout}>Log out</button>}</nav></header>
    <main>
      {view === 'search' && <Search {...props} />} {view === 'auth' && <Auth onDone={login} flash={flash} />}
      {view === 'mine' && <Mine {...props} />} {view === 'alerts' && <Alerts {...props} />}
      {view === 'hospital' && <HospitalDesk {...props} />} {view === 'admin' && <Admin {...props} />}
      {view === 'notes' && <Inbox notes={notes} setNotes={setNotes} />}
    </main>
    <footer>Bed counts are simulated until hospitals update them; In an emergency, call 108 first.</footer>
    {toast && <div className="toast" role="status">{toast}</div>}
  </>;
}

function Auth({ onDone, flash }) {
  const [mode, setMode] = useState('login'), [f, setF] = useState({ role: 'patient' }), [pending, setPending] = useState(null), [otp, setOtp] = useState(''), set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = async e => { e.preventDefault();
    try { const d = await api('/auth/' + mode, { method: 'POST', body: mode === 'login' ? f : { ...f, hospital: { name: f.hname, city: f.hcity, phone: f.hphone, address: f.haddress, lat: f.hlat, lng: f.hlng, mapsUrl: f.hmaps } } });
      if (d.needsVerification) { setOtp(''); setPending(d.email); flash('We emailed you a 6-digit code'); } else onDone(d); }
    catch (err) { if (err.data?.needsVerification) { setOtp(''); setPending(err.data.email || f.email); flash('Verify your email with the code we sent'); } else flash(err.message); } };
  const verify = async e => { e.preventDefault(); try { onDone(await api('/auth/verify-otp', { method: 'POST', body: { email: pending, otp } })); } catch (err) { flash(err.message); } };
  const resend = async () => { try { await api('/auth/resend-otp', { method: 'POST', body: { email: pending } }); flash('A new code is on its way'); } catch (err) { flash(err.message); } };
  const here = () => navigator.geolocation?.getCurrentPosition(p => setF(x => ({ ...x, hlat: p.coords.latitude.toFixed(6), hlng: p.coords.longitude.toFixed(6) })), () => flash('Location unavailable. Enter the coordinates by hand.'));
  if (pending) return <form className="panel narrow" onSubmit={verify}>
    <h1>Verify your email</h1><p>We sent a 6-digit code to <b>{pending}</b>. It expires in 10 minutes. Check your spam folder too.</p>
    <input className="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" placeholder="------" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))} required autoFocus />
    <button className="primary">Verify and continue</button>
    <button type="button" className="link" onClick={resend}>Resend code</button>
    <button type="button" className="link" onClick={() => setPending(null)}>Back</button></form>;
  return <form className="panel narrow" onSubmit={submit}>
    <h1>{mode === 'login' ? 'Log in' : 'Create account'}</h1>
    {mode === 'register' && <><input placeholder="Full name" onChange={set('name')} required />
      <select onChange={set('role')}><option value="patient">Patient</option><option value="hospital_admin">Hospital administrator</option></select></>}
    <input type="email" placeholder="Email" onChange={set('email')} required />
    <input type="password" placeholder="Password" onChange={set('password')} required minLength={6} />
    {mode === 'register' && f.role === 'hospital_admin' && <><input placeholder="Hospital name" onChange={set('hname')} required />
      <input placeholder="City" onChange={set('hcity')} required /><input placeholder="Hospital phone" onChange={set('hphone')} />
      <input placeholder="Street address" onChange={set('haddress')} />
      <div className="two"><input type="number" step="any" placeholder="Latitude" value={f.hlat || ''} onChange={set('hlat')} />
        <input type="number" step="any" placeholder="Longitude" value={f.hlng || ''} onChange={set('hlng')} /></div>
      <button type="button" onClick={here}>Use my current location</button>
      <input placeholder="Google Maps link (or enter coordinates)" onChange={set('hmaps')} />
      <p className="hint">Paste your Google Maps link, or enter latitude and longitude (either works). Patients get directions only while booking a bed.</p>
      <p className="hint">New hospitals stay hidden until a network admin approves them.</p></>}
    <button className="primary">{mode === 'login' ? 'Log in' : 'Create account'}</button>
    <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
      {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}</button>
    <p className="hint">Demo logins, password <b>password123</b>: patient@, hospital@, admin@smartcare.dev</p>
  </form>;
}

function Search({ user, flash, go }) {
  const [f, setF] = useState({ city: 'Erode', bedType: 'ICU', emergency: false, maxKm: '', sort: 'best' }), [pos, setPos] = useState(null), [geo, setGeo] = useState('Detecting your location…'), [list, setList] = useState(null), [pick, setPick] = useState(null);
  const load = useCallback(() => { const p = new URLSearchParams({ city: f.city, bedType: f.bedType, emergency: f.emergency, ...(pos || {}), ...(pos && f.maxKm ? { maxKm: f.maxKm } : {}), ...(pos && f.sort === 'distance' ? { sort: 'distance' } : {}) });
    api('/hospitals?' + p).then(setList).catch(e => flash(e.message)); }, [f, pos]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]); useLive('beds:update', load);
  const locate = () => {
    if (!navigator.geolocation) return setGeo('Location is not supported here. Showing all hospitals in the city.');
    setGeo('Detecting your location…');
    navigator.geolocation.getCurrentPosition(p => { setPos({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }); setF(x => ({ ...x, sort: 'distance' })); setGeo('Location detected. Nearest hospitals first.'); },
      err => setGeo(err.code === 1 ? 'Location permission denied. Allow it in your browser to see distances.' : 'Could not detect location. Showing all hospitals in the city.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }); };
  useEffect(() => { locate(); }, []);
  const alert = async () => { if (!user) return go('auth');
    try { await api('/alerts', { method: 'POST', body: { bedType: f.bedType, city: f.city } }); flash(`We'll tell you when a ${f.bedType} bed opens in ${f.city || 'any city'}`); } catch (e) { flash(e.message); } };
  const free = list?.filter(h => h.avail > 0).length;
  return <>
    <section className="hero"><h1>Which hospital has a {f.bedType} bed free right now?</h1>
      <div className="filters">
        <select value={f.bedType} onChange={e => setF({ ...f, bedType: e.target.value })}>{BEDS.map(b => <option key={b}>{b}</option>)}</select>
        <input value={f.city} onChange={e => setF({ ...f, city: e.target.value })} placeholder="City (blank = all)" />
        <label className="check"><input type="checkbox" checked={f.emergency} onChange={e => setF({ ...f, emergency: e.target.checked })} /> Emergency department</label>
        <select value={f.sort} onChange={e => setF({ ...f, sort: e.target.value })}><option value="best">Best match</option><option value="distance">Nearest first</option></select>
        <select value={f.maxKm} onChange={e => setF({ ...f, maxKm: e.target.value })} disabled={!pos}><option value="">Any distance</option>{[3, 5, 10, 25].map(k => <option key={k} value={k}>Within {k} km</option>)}</select>
        <button onClick={locate}>{pos ? 'Refresh location' : 'Use my location'}</button></div><p className="hint">{geo}</p></section>
    {list && <p className="summary">{free} of {list.length} hospitals have a {f.bedType} bed. Ranked by availability, distance and services; updates live.
      {free === 0 && user?.role !== 'hospital_admin' && <button className="link" onClick={alert}> Alert me when one opens</button>}</p>}
    <div className="results">{list?.map(h => { const bed = h.beds.find(b => b.type === f.bedType);
      return <article key={h._id} className={'hosp ' + level(h.avail)}>
        <div className="count"><strong>{h.avail}</strong><span>{f.bedType} free</span></div>
        <div className="info"><h2>{h.name}</h2><p>{h.city}{h.distance != null && ` · ${h.distance} km away`} {h.rating > 0 && ` · ★ ${h.rating}`}</p>
          <p className="tags">{h.emergency && <span>Emergency</span>}{h.ambulance && <span>Ambulance</span>}{h.facilities.map(x => <span key={x}>{x}</span>)}</p>
          <p className="beds">{h.beds.map(b => <span key={b.type} className={level(b.available)}>{b.type} {b.available}/{b.total}</span>)}</p>
          <p className="hint">{bed ? `Updated ${ago(bed.updatedAt)}` : `No ${f.bedType} ward listed`} · Call {h.phone}</p></div>
        <div className="act">{h.avail > 0 && <button className="primary" onClick={() => user ? setPick(h) : go('auth')}>Book bed</button>}</div>
      </article>; })}
      {list?.length === 0 && <p className="empty">No approved hospitals match. Clear the city to search everywhere.</p>}</div>
    {pick && <Reserve h={pick} bedType={f.bedType} user={user} flash={flash} close={() => setPick(null)} go={go} />}
  </>;
}

function Reserve({ h, bedType, user, flash, close, go }) {
  const now = Date.now(), [busy, setBusy] = useState(false);
  const [f, setF] = useState({ patientName: user.name, phone: '', emergency: false, checkIn: local(new Date(now + 3600000)), checkOut: local(new Date(now + 86400000)), paymentMethod: 'UPI' });
  const set = k => e => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const dirs = async () => { const w = window.open('about:blank', '_blank'); if (!w) return flash('Allow pop-ups to open Google Maps');
    try { const { url } = await api(`/hospitals/${h._id}/directions`); w.location.href = url; } catch (e) { w.close(); flash(e.message); } };
  const submit = async e => { e.preventDefault(); setBusy(true);
    try { const r = await api('/reservations', { method: 'POST', body: { ...f, checkIn: new Date(f.checkIn), checkOut: new Date(f.checkOut), hospitalId: h._id, bedType } });
      flash(`Paid ₹${r.amount}. Receipt ${r.code} emailed to ${user.email}`); close(); go('mine'); }
    catch (err) { flash(err.message); setBusy(false); } };
  return <div className="modal" onClick={close}><form className="panel narrow" onClick={e => e.stopPropagation()} onSubmit={submit}>
    <h2>Book a {bedType} bed</h2><p>{h.name}. Your bed is confirmed as soon as payment succeeds. Reception admits you by scanning your QR.</p>
    <button type="button" onClick={dirs}>Get directions in Google Maps</button>
    <input value={f.patientName} onChange={set('patientName')} placeholder="Patient name" required />
    <input value={f.phone} onChange={set('phone')} placeholder="Contact phone" required pattern="[0-9+ -]{8,15}" />
    <div className="two"><label>Check-in<input type="datetime-local" value={f.checkIn} onChange={set('checkIn')} required /></label>
      <label>Check-out<input type="datetime-local" value={f.checkOut} min={f.checkIn} onChange={set('checkOut')} required /></label></div>
    <label className="check"><input type="checkbox" checked={f.emergency} onChange={set('emergency')} /> This is an emergency</label>
    <fieldset className="pay"><legend>Booking advance: ₹{FEES[bedType]}</legend>
      {['UPI', 'Card', 'NetBanking'].map(m => <label key={m} className="check"><input type="radio" name="pm" checked={f.paymentMethod === m} onChange={() => setF({ ...f, paymentMethod: m })} /> {m === 'NetBanking' ? 'Net banking' : m}</label>)}</fieldset>
    <p className="hint">Demo payment: no real money moves. If you haven't checked in within {GRACE} minutes of your check-in time, the booking is cancelled and refunded automatically.</p>
    <button className="primary" disabled={busy}>{busy ? 'Processing payment…' : `Pay ₹${FEES[bedType]} and book`}</button>
    <button type="button" className="link" onClick={close}>Cancel</button></form></div>;
}

function QR({ text }) { const [src, setSrc] = useState(''); useEffect(() => { QRCode.toDataURL(text, { width: 220, margin: 3, errorCorrectionLevel: 'M' }).then(setSrc); }, [text]); return src ? <img className="qr" src={src} alt={`QR code ${text}`} /> : null; }

function Mine({ flash }) {
  const [list, setList] = useState([]), load = useCallback(() => api('/reservations/mine').then(setList).catch(e => flash(e.message)), []);
  useEffect(() => { load(); }, [load]); useLive('notification', load);
  const cancel = async id => { if (!window.confirm('Cancel this booking? Your advance will be refunded.')) return;
    try { await api('/reservations/' + id, { method: 'PATCH', body: { status: 'CANCELLED' } }); load(); } catch (e) { flash(e.message); } };
  const resend = async id => { try { await api(`/reservations/${id}/receipt`, { method: 'POST' }); flash('Receipt emailed to you again'); } catch (e) { flash(e.message); } };
  return <section className="panel"><h1>My reservations</h1>
    {list.length === 0 && <p className="empty">No bookings yet. Find a bed to book one.</p>}
    {list.map(r => { const live = ['PENDING', 'APPROVED'].includes(r.status);
      return <div key={r._id} className="receipt">{live && <QR text={r.code} />}
        <div><h3>{r.hospital?.name} · {r.bedType}</h3><span className={'pill ' + r.status}>{r.status}</span>
          <dl><dt>Booking</dt><dd>{r.code}</dd><dt>Patient</dt><dd>{r.patientName}</dd><dt>Check-in</dt><dd>{when(r.checkIn)}</dd><dt>Check-out</dt><dd>{when(r.checkOut)}</dd>
            <dt>Paid</dt><dd>₹{r.amount} by {r.payment?.method} ({r.payment?.txnId})</dd>
            <dt>Payment</dt><dd>{r.payment?.status}{r.payment?.refundedAt && ` on ${when(r.payment.refundedAt)}`}</dd>
            {r.cancelReason && <><dt>Note</dt><dd>{r.cancelReason}</dd></>}</dl>
          <div className="btns">{live && <button onClick={() => cancel(r._id)}>Cancel booking</button>}<button onClick={() => resend(r._id)}>Email receipt</button></div></div></div>; })}
    <p className="hint">Show the QR code at reception. Hospital staff scan it to admit you. Receipts are also sent to your registered email.</p></section>;
}

function Alerts({ flash }) {
  const [list, setList] = useState([]), [f, setF] = useState({ bedType: 'ICU', city: 'Erode' }), load = () => api('/alerts').then(setList).catch(e => flash(e.message));
  useEffect(() => { load(); }, []);
  const add = async e => { e.preventDefault(); try { await api('/alerts', { method: 'POST', body: f }); load(); } catch (err) { flash(err.message); } };
  return <section className="panel"><h1>Availability alerts</h1><p>Get notified once when a matching bed opens. This doesn't reserve it.</p>
    <form className="filters" onSubmit={add}><select value={f.bedType} onChange={e => setF({ ...f, bedType: e.target.value })}>{BEDS.map(b => <option key={b}>{b}</option>)}</select>
      <input value={f.city} onChange={e => setF({ ...f, city: e.target.value })} placeholder="City (blank = any)" /><button className="primary">Add alert</button></form>
    {list.map(a => <div key={a._id} className="row"><div><h3>{a.bedType} in {a.city || 'any city'}</h3><span className={'pill ' + (a.active ? 'APPROVED' : 'CANCELLED')}>{a.active ? 'Watching' : 'Sent'}</span></div>
      <button onClick={() => api('/alerts/' + a._id, { method: 'DELETE' }).then(load)}>Remove</button></div>)}</section>;
}

const NEXT = { PENDING: ['REJECTED'], APPROVED: ['REJECTED'], ADMITTED: ['DISCHARGED'] };
const VERB = { REJECTED: 'Decline & refund', DISCHARGED: 'Discharge' };
function HospitalDesk({ user, flash }) {
  const [h, setH] = useState(null), [res, setRes] = useState([]), [edit, setEdit] = useState({}), [add, setAdd] = useState('NICU');
  const load = useCallback(() => { api('/hospitals/' + user.hospital).then(setH).catch(e => flash(e.message)); api('/reservations/hospital').then(setRes).catch(() => {}); }, [user.hospital]);
  useEffect(() => { load(); }, [load]); useLive('beds:update', load); useLive('reservation:new', load);
  const save = async (type, b) => { const v = { total: b.total, occupied: b.occupied, ...edit[type] };
    try { await api(`/hospitals/${h._id}/beds`, { method: 'PUT', body: { type, ...v } }); setEdit({ ...edit, [type]: undefined }); flash(`${type} saved and broadcast`); load(); } catch (e) { flash(e.message); } };
  const move = async (id, status) => { try { await api('/reservations/' + id, { method: 'PATCH', body: { status } }); load(); } catch (e) { flash(e.message); } };
  if (!h) return <p className="empty">Loading hospital…</p>;
  const t = k => h.beds.reduce((s, b) => s + b[k], 0), val = (type, k, b) => edit[type]?.[k] ?? b[k];
  return <>
    <section className="panel"><h1>{h.name}</h1>{!h.approved && <p className="warn">Waiting for network approval. Patients can't see this hospital yet.</p>}
      <div className="stats">{[['Total', 'total'], ['Occupied', 'occupied'], ['Reserved', 'reserved'], ['Available', 'available']].map(([l, k]) => <div key={k}><strong>{t(k)}</strong>{l}</div>)}
        <div><strong>{t('total') ? Math.round(t('occupied') / t('total') * 100) : 0}%</strong>Occupancy</div></div></section>
    <section className="panel"><h2>Bed board</h2><div className="scroll"><table><thead><tr><th>Ward</th><th>Total</th><th>Occupied</th><th>Reserved</th><th>Free</th><th>Occupancy</th><th></th></tr></thead>
      <tbody>{h.beds.map(b => <tr key={b.type}><td>{b.type}<br /><small>{ago(b.updatedAt)}</small></td>
        {['total', 'occupied'].map(k => <td key={k}><input type="number" min="0" value={val(b.type, k, b)} onChange={e => setEdit({ ...edit, [b.type]: { ...edit[b.type], [k]: e.target.value } })} /></td>)}
        <td>{b.reserved}</td><td className={level(b.available)}>{b.available}</td>
        <td><div className="bar"><i style={{ width: `${b.total ? (b.occupied + b.reserved) / b.total * 100 : 0}%` }} /></div></td>
        <td><button disabled={!edit[b.type]} onClick={() => save(b.type, b)}>Save</button></td></tr>)}</tbody></table></div>
      <div className="filters"><select value={add} onChange={e => setAdd(e.target.value)}>{BEDS.filter(x => !h.beds.some(b => b.type === x)).map(x => <option key={x}>{x}</option>)}</select>
        <button onClick={() => save(add, { total: 0, occupied: 0 })}>Add ward</button></div></section>
    <Location h={h} flash={flash} done={load} />
    <Scanner flash={flash} done={load} />
    <section className="panel"><h2>Bed bookings</h2>{res.length === 0 && <p className="empty">No requests yet.</p>}
      {res.map(r => <div key={r._id} className={'row' + (r.emergency ? ' urgent' : '')}><div><h3>{r.patientName} · {r.bedType}{r.emergency && ' · Emergency'}</h3>
        <p>{r.code} · {r.phone} · In {when(r.checkIn)} · Out {when(r.checkOut)} · {r.payment?.status}</p><span className={'pill ' + r.status}>{r.status}</span></div>
        <div className="btns">{(NEXT[r.status] || []).map(s => <button key={s} onClick={() => move(r._id, s)}>{VERB[s]}</button>)}</div></div>)}</section>
  </>;
}

function Admin({ flash }) {
  const [s, setS] = useState(null), load = useCallback(() => api('/admin/stats').then(setS).catch(e => flash(e.message)), []);
  useEffect(() => { load(); }, [load]); useLive('beds:update', load);
  const set = async (id, approved) => { try { await api('/admin/hospitals/' + id, { method: 'PATCH', body: { approved } }); load(); } catch (e) { flash(e.message); } };
  if (!s) return <p className="empty">Loading…</p>;
  return <>
    <section className="panel"><h1>Network overview</h1><div className="stats">{[['Hospitals', s.hospitals], ['Pending', s.pending], ['Users', s.users], ['Requests', s.reservations],
      ['Beds', s.total], ['Free beds', s.available]].map(([l, v]) => <div key={l}><strong>{v}</strong>{l}</div>)}</div></section>
    <section className="panel"><h2>Hospitals</h2>{s.list.map(h => <div key={h._id} className="row"><div><h3>{h.name}</h3><p>{h.city} · {h.beds.reduce((a, b) => a + b.available, 0)} free of {h.beds.reduce((a, b) => a + b.total, 0)}</p>
      <span className={'pill ' + (h.approved ? 'APPROVED' : 'PENDING')}>{h.approved ? 'Approved' : 'Pending'}</span></div>
      <button onClick={() => set(h._id, !h.approved)}>{h.approved ? 'Suspend' : 'Approve'}</button></div>)}</section>
    <section className="panel"><h2>Recent activity</h2>{s.logs.map(l => <p key={l._id} className="log">{ago(l.createdAt)}: {l.user?.name || 'Unknown'} · {l.action}</p>)}</section>
  </>;
}

function Inbox({ notes, setNotes }) {
  useEffect(() => { api('/notifications/read', { method: 'POST' }).then(() => setNotes(n => n.map(x => ({ ...x, read: true })))).catch(() => {}); }, []);
  return <section className="panel"><h1>Inbox</h1>{notes.length === 0 && <p className="empty">Nothing yet.</p>}
    {notes.map(n => <p key={n._id} className={'log' + (n.read ? '' : ' new')}>{n.text} <small>{ago(n.createdAt)}</small></p>)}</section>;
}

function Scanner({ flash, done }) {
  const [on, setOn] = useState(false), [code, setCode] = useState(''), [msg, setMsg] = useState(null), [found, setFound] = useState(null);
  const show = (e, c) => setMsg({ ok: false, text: `${e.message} (scanned: ${c.slice(0, 40)})` });
  const lookup = async raw => { const c = String(raw).trim(); setMsg(null); setFound(null);
    try { const r = await api('/reservations/checkin', { method: 'POST', body: { code: c, dry: true } }); setFound(r);
      setMsg(r.canAdmit ? { ok: true, text: `Booking found for ${r.patientName}. Check the details, then press Admit patient.` }
        : { ok: false, text: `This booking is ${r.status === 'ADMITTED' ? 'already admitted' : r.status.toLowerCase()}, so it cannot be admitted.` }); }
    catch (e) { show(e, c); } };
  const admit = async c => { try { const r = await api('/reservations/checkin', { method: 'POST', body: { code: c } }); setFound(r);
      setMsg({ ok: true, text: `Admitted: ${r.patientName} · ${r.bedType} · ${r.code}` }); flash(`${r.patientName} admitted`); setCode(''); done(); } catch (e) { show(e, c); } };
  useEffect(() => { if (!on) return; let q, dead = false;
    (async () => { try {
      const cams = await Html5Qrcode.getCameras(); if (!cams.length) throw new Error('No camera found'); if (dead) return;
      q = new Html5Qrcode('qr-reader', { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false, useBarCodeDetectorIfSupported: true });
      const cam = cams.find(c => /back|rear|environment/i.test(c.label)) || cams[cams.length - 1]; let busy = false;
      await q.start(cam.id, { fps: 10, qrbox: (w, h) => { const n = Math.floor(Math.min(w, h) * 0.75); return { width: n, height: n }; } },
        t => { if (busy) return; busy = true; setOn(false); lookup(t); }, () => {});
      if (dead) q.stop().catch(() => {});
    } catch (e) { setMsg({ ok: false, text: `Camera problem: ${e?.message || e}. The camera needs permission and localhost/HTTPS. Use the image upload or code box instead.` }); setOn(false); } })();
    return () => { dead = true; try { if (q?.isScanning) q.stop().then(() => q.clear()).catch(() => {}); } catch {} }; }, [on]);
  const fromImage = async e => { const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try { lookup(await new Html5Qrcode('qr-file').scanFile(file, false)); } catch { setMsg({ ok: false, text: 'No QR code found in that image. Try a sharper, larger picture.' }); } };
  return <section className="panel"><h2>Admit patient by QR</h2>
    <p className="hint">Paid bookings are already confirmed. Scanning the patient's QR admits them straight away. Hold the code steady, about 20 cm from the camera.</p>
    <div className="filters"><button className="primary" onClick={() => { setMsg(null); setOn(!on); }}>{on ? 'Stop camera' : 'Scan with camera'}</button>
      <label className="filebtn">Upload QR image<input type="file" accept="image/*" onChange={fromImage} hidden /></label>
      <input value={code} onChange={e => setCode(e.target.value)} placeholder="Or type booking code (SC-…)" />
      <button disabled={!code} onClick={() => lookup(code)}>Find booking</button></div>
    {on && <div id="qr-reader" />}<div id="qr-file" hidden />
    {found && <div className="receipt"><div><h3>{found.patientName} · {found.bedType}</h3><span className={'pill ' + found.status}>{found.status}</span>
      <dl><dt>Booking</dt><dd>{found.code}</dd><dt>Phone</dt><dd>{found.phone}</dd><dt>Check-in</dt><dd>{when(found.checkIn)}</dd><dt>Check-out</dt><dd>{when(found.checkOut)}</dd><dt>Payment</dt><dd>₹{found.amount} {found.payment?.status}</dd></dl>
      {found.canAdmit && <button className="primary" onClick={() => admit(found.code)}>Admit patient</button>}</div></div>}
    {msg && <p className={msg.ok ? 'ok-note' : 'warn'} role="status">{msg.text}</p>}</section>;
}

function Location({ h, flash, done }) {
  const [f, setF] = useState({ lat: h.lat ?? '', lng: h.lng ?? '', mapsUrl: h.mapsUrl || '' });
  const here = () => navigator.geolocation?.getCurrentPosition(p => setF({ ...f, lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }), () => flash('Location unavailable'));
  const save = async e => { e.preventDefault(); try { await api(`/hospitals/${h._id}/location`, { method: 'PUT', body: f }); flash('Google Maps location saved'); done(); } catch (err) { flash(err.message); } };
  return <section className="panel"><h2>Google Maps location</h2><p className="hint">Patients get Google Maps directions to this place only while booking a bed. Paste your Google Maps share link, or use coordinates.</p>
    <form className="filters" onSubmit={save}>
      <input value={f.mapsUrl} onChange={e => setF({ ...f, mapsUrl: e.target.value })} placeholder="Google Maps link (or enter coordinates)" style={{ flex: '1 1 260px' }} />
      <input value={f.lat} onChange={e => setF({ ...f, lat: e.target.value })} placeholder="Latitude" size="9" />
      <input value={f.lng} onChange={e => setF({ ...f, lng: e.target.value })} placeholder="Longitude" size="9" />
      <button type="button" onClick={here}>Use my location</button><button className="primary">Save</button>
      <a href={f.mapsUrl || `https://www.google.com/maps/dir/?api=1&destination=${f.lat},${f.lng}`} target="_blank" rel="noreferrer">Test directions</a></form></section>;
}

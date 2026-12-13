import 'dotenv/config'; import mongoose from 'mongoose'; import { pathToFileURL } from 'url'; import { Hospital } from './models.js';
// Pulls real hospital names/locations around Erode from OpenStreetMap. Bed counts are SIMULATED until each hospital updates them.
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const AROUND = 'around:15000,11.341,77.7172';
const QUERY = `[out:json][timeout:60];(node["amenity"="hospital"](${AROUND});way["amenity"="hospital"](${AROUND});relation["amenity"="hospital"](${AROUND}););out center tags;`;
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const bed = (type, total) => { const occupied = Math.floor(total * (0.4 + Math.random() * 0.55)); return { type, total, occupied, reserved: 0, available: total - occupied }; };
async function fetchElements() {
  let last;
  for (const url of ENDPOINTS) {
    try { const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(QUERY), signal: AbortSignal.timeout(50000) });
      if (!res.ok) throw new Error('HTTP ' + res.status); return (await res.json()).elements; } catch (e) { last = e; }
  }
  throw last;
}
export async function importErode() {
  const els = (await fetchElements()).filter(e => e.tags?.name && (e.lat ?? e.center?.lat) != null);
  let added = 0;
  for (const e of els) {
    const t = e.tags, name = t.name.trim();
    if (await Hospital.exists({ name })) continue;
    const small = /clinic|nursing|dental|eye|scan|maternity|care centre/i.test(name);
    await Hospital.create({ name, city: 'Erode', approved: true, rating: 0, lat: e.lat ?? e.center.lat, lng: e.lon ?? e.center.lon,
      phone: t.phone || t['contact:phone'] || '', address: [t['addr:housenumber'], t['addr:street'], t['addr:suburb']].filter(Boolean).join(', ') || 'Erode',
      emergency: t.emergency === 'yes' || !small, ambulance: !small, facilities: (t['healthcare:speciality'] || '').split(';').map(x => x.trim()).filter(Boolean),
      beds: small ? [bed('General', rnd(8, 25)), bed('Emergency', rnd(2, 4))]
        : [bed('General', rnd(40, 120)), bed('ICU', rnd(6, 20)), bed('Emergency', rnd(5, 15)), bed('Private', rnd(10, 30))] });
    added++;
  }
  return added;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/smartcare');
  try { console.log(`Imported ${await importErode()} new hospitals around Erode.`); } catch (e) { console.error('Import failed (check internet):', e.message); }
  await mongoose.disconnect();
}

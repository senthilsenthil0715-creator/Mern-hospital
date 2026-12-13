import 'dotenv/config'; import mongoose from 'mongoose'; import bcrypt from 'bcryptjs';
import { importErode } from './importErode.js';
import { User, Hospital, Reservation, Alert, Notification, Log } from './models.js';
await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/smartcare');
await Promise.all([User, Hospital, Reservation, Alert, Notification, Log].map(m => m.deleteMany({})));
const b = (type, total, occupied) => ({ type, total, occupied, reserved: 0, available: total - occupied });
const hs = await Hospital.insertMany([
  { name: 'City Care Hospital (demo)', city: 'Erode', address: 'Perundurai Road', phone: '0424-0000001', lat: 11.341, lng: 77.7172, ambulance: true,
    facilities: ['Pharmacy', 'Laboratory', 'CT Scan'], approved: true, rating: 4.5, beds: [b('General', 100, 75), b('ICU', 20, 15), b('Emergency', 15, 10), b('Private', 30, 20), b('Ventilator', 8, 6)] },
  { name: 'Kongu Multispeciality (demo)', city: 'Erode', address: 'Brough Road', phone: '0424-0000002', lat: 11.36, lng: 77.73, ambulance: false,
    facilities: ['Pharmacy', 'Laboratory'], approved: true, rating: 4.1, beds: [b('General', 60, 45), b('ICU', 12, 9), b('NICU', 6, 4), b('Maternity', 20, 12)] },
  { name: 'Riverside General (demo)', city: 'Bhavani', address: 'Main Road', phone: '04256-000003', lat: 11.445, lng: 77.682, ambulance: true,
    facilities: ['Laboratory'], approved: true, rating: 3.9, beds: [b('General', 80, 70), b('ICU', 10, 10), b('Emergency', 10, 8)] },
  { name: 'Perundurai Medical Centre (demo)', city: 'Perundurai', address: 'SIPCOT', phone: '04294-000004', lat: 11.275, lng: 77.587,
    facilities: ['Pharmacy'], approved: false, beds: [b('General', 40, 20), b('ICU', 6, 3)] }]);
const password = await bcrypt.hash('password123', 10);
await User.create([
  { name: 'Super Admin', email: 'admin@smartcare.dev', password, role: 'super_admin' },
  { name: 'City Care Admin', email: 'hospital@smartcare.dev', password, role: 'hospital_admin', hospital: hs[0]._id },
  { name: 'Perundurai Admin', email: 'pending@smartcare.dev', password, role: 'hospital_admin', hospital: hs[3]._id },
  { name: 'Demo Patient', email: 'patient@smartcare.dev', password, role: 'patient' }]);
console.log('Seeded. Logins (password123): admin@, hospital@, pending@, patient@smartcare.dev');
try { console.log(`Imported ${await importErode()} real Erode hospitals from OpenStreetMap (bed counts simulated).`); }
catch (e) { console.log(`Could not reach OpenStreetMap (${e.message}). Run "npm run import:erode" when online.`); }
await mongoose.disconnect();

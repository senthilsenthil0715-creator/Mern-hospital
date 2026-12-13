import mongoose from 'mongoose';
const S = mongoose.Schema, id = S.Types.ObjectId;
export const BED_TYPES = ['General','ICU','Emergency','Private','Semi-Private','NICU','PICU','Maternity','Isolation','Ventilator'];
export const ROLES = ['patient','hospital_admin','staff','super_admin','ambulance','coordinator'];
const bed = new S({ type: { type: String, enum: BED_TYPES }, total: { type: Number, default: 0 }, occupied: { type: Number, default: 0 },
  reserved: { type: Number, default: 0 }, available: { type: Number, default: 0 }, updatedAt: { type: Date, default: Date.now } }, { _id: false });
export const User = mongoose.model('User', new S({ name: String, email: { type: String, unique: true, lowercase: true, required: true },
  password: { type: String, required: true }, role: { type: String, enum: ROLES, default: 'patient' }, verified: { type: Boolean, default: true },
  otpHash: String, otpExpires: Date, otpTries: { type: Number, default: 0 }, otpSentAt: Date, hospital: { type: id, ref: 'Hospital' } }, { timestamps: true }));
export const Hospital = mongoose.model('Hospital', new S({ name: { type: String, required: true }, city: String, address: String, phone: String,
  lat: Number, lng: Number, mapsUrl: String, emergency: { type: Boolean, default: true }, ambulance: Boolean, facilities: [String],
  approved: { type: Boolean, default: false }, rating: { type: Number, default: 4 }, beds: [bed] }, { timestamps: true }));
export const Reservation = mongoose.model('Reservation', new S({ patient: { type: id, ref: 'User' }, hospital: { type: id, ref: 'Hospital' },
  bedType: String, patientName: String, phone: String, emergency: Boolean, code: { type: String, index: true },
  checkIn: Date, checkOut: Date, arrivedAt: Date, checkedOutAt: Date, amount: Number, cancelReason: String, alertSent: { type: Boolean, default: false },
  payment: { method: String, txnId: String, status: String, paidAt: Date, refundedAt: Date },
  status: { type: String, enum: ['PENDING','APPROVED','REJECTED','CANCELLED','ADMITTED','DISCHARGED'], default: 'PENDING' } }, { timestamps: true }));
export const Alert = mongoose.model('Alert', new S({ user: { type: id, ref: 'User' }, bedType: String, city: String, active: { type: Boolean, default: true } }, { timestamps: true }));
export const Notification = mongoose.model('Notification', new S({ user: { type: id, ref: 'User' }, text: String, read: { type: Boolean, default: false } }, { timestamps: true }));
export const Log = mongoose.model('Log', new S({ user: { type: id, ref: 'User' }, action: String, meta: Object }, { timestamps: true }));
export const FEES = { General: 500, ICU: 3000, Emergency: 1000, Private: 2000, 'Semi-Private': 1200, NICU: 3000, PICU: 3000, Maternity: 1500, Isolation: 1500, Ventilator: 4000 };

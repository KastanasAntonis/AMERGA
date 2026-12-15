import { sendPasswordResetEmail, type User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType } from "../firebase";
import type { LicenseRecord, LicenseStatus, UserProfileRecord } from "../types/publicWorks";

const DEVICE_ID_STORAGE_KEY = "ergon_device_id_v1";
const PENDING_PROFILE_KEY = "ergon_pending_reg_profile_v1";
const OFFLINE_ACCESS_KEY = "amerga_offline_access_v1";
const OFFLINE_MAX_AGE_MS = 30 * 86400000; // 30 days offline grace period
const BOOTSTRAP_ADMIN_EMAILS = new Set(["kastanasantonis@gmail.com"]);
const SERIAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface PendingRegProfile {
  email: string;
  displayName: string;
}

export function savePendingRegistrationProfile(profile: PendingRegProfile): void {
  try {
    localStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors
  }
}

export function readPendingRegistrationProfile(email?: string | null): PendingRegProfile | null {
  try {
    const raw = localStorage.getItem(PENDING_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingRegProfile;
    if (!parsed || !parsed.email) return null;
    if (email && parsed.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingRegistrationProfile(): void {
  try {
    localStorage.removeItem(PENDING_PROFILE_KEY);
  } catch {
    // Ignore
  }
}

export class LicenseActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LicenseActionError";
  }
}

export function isBootstrapAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return BOOTSTRAP_ADMIN_EMAILS.has(email.trim().toLowerCase());
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const randomPart = Array.from(crypto.getRandomValues(new Uint8Array(12)))
      .map((b) => chars[b % chars.length])
      .join("");
    const created = `PC-${randomPart}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return "PC-LOCAL-FALLBACK";
  }
}

export function normalizeSerialCode(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (cleaned.startsWith("ERGON") && cleaned.length === 17) {
    const body = cleaned.slice(5);
    return `ERGON-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
  }
  return raw.trim().toUpperCase();
}

export function isValidSerialFormat(code: string): boolean {
  return /^ERGON-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code);
}

export function generateSerialCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const seg = (start: number) =>
    Array.from(bytes.slice(start, start + 4))
      .map((b) => SERIAL_ALPHABET[b % SERIAL_ALPHABET.length])
      .join("");
  return `ERGON-${seg(0)}-${seg(4)}-${seg(8)}`;
}

function toMillis(val: unknown): number | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof (val as { toMillis?: () => number }).toMillis === "function") {
    return (val as { toMillis: () => number }).toMillis();
  }
  return null;
}

function mapLicenseDoc(data: Record<string, unknown>, fallbackCode: string): LicenseRecord {
  const statusRaw = String(data.status || "available");
  const status: LicenseStatus =
    statusRaw === "active" || statusRaw === "suspended" ? statusRaw : "available";
  return {
    code: String(data.code || fallbackCode),
    status,
    planName: String(data.planName || ""),
    durationDays: Number(data.durationDays || 0),
    customerNote: String(data.customerNote || ""),
    assignedUid: String(data.assignedUid || ""),
    assignedEmail: String(data.assignedEmail || ""),
    deviceId: String(data.deviceId || ""),
    enforceDeviceLock: Boolean(data.enforceDeviceLock),
    createdByUid: String(data.createdByUid || ""),
    createdAtMs: toMillis(data.createdAt) || Date.now(),
    activatedAtMs: toMillis(data.activatedAt),
    expiresAtMs: toMillis(data.expiresAt),
    updatedAtMs: toMillis(data.updatedAt) || Date.now(),
  };
}

function mapUserDoc(data: Record<string, unknown>, fallbackUid: string): UserProfileRecord {
  return {
    uid: String(data.uid || fallbackUid),
    email: String(data.email || ""),
    displayName: String(data.displayName || ""),
    afm: String(data.afm || ""),
    phone: String(data.phone || ""),
    activeLicenseCode: String(data.activeLicenseCode || ""),
    role: data.role === "admin" ? "admin" : "user",
    lastDeviceId: String(data.lastDeviceId || ""),
    createdAtMs: toMillis(data.createdAt) || Date.now(),
    updatedAtMs: toMillis(data.updatedAt) || Date.now(),
  };
}

export async function checkIsAdmin(user: User): Promise<boolean> {
  if (isBootstrapAdminEmail(user.email) && user.emailVerified) {
    return true;
  }
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, "admins", user.uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function ensureUserProfile(
  user: User,
  isAdminUser: boolean,
  deviceId: string
): Promise<UserProfileRecord> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, "users", user.uid);
  const pending = readPendingRegistrationProfile(user.email);
  const safeDisplayName = (
    pending?.displayName ||
    user.displayName ||
    user.email ||
    "Χρήστης"
  ).slice(0, 120);
  const safeEmail = (user.email || "").slice(0, 254);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    const newProfilePayload = {
      uid: user.uid,
      email: safeEmail,
      displayName: safeDisplayName,
      afm: "",
      phone: "",
      activeLicenseCode: "",
      role: isAdminUser ? "admin" : "user",
      lastDeviceId: deviceId.slice(0, 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(userRef, newProfilePayload);
      clearPendingRegistrationProfile();
      const createdSnap = await getDoc(userRef);
      return mapUserDoc((createdSnap.data() || newProfilePayload) as Record<string, unknown>, user.uid);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const existing = mapUserDoc(snap.data() as Record<string, unknown>, user.uid);
  const nextDisplayName = (existing.displayName || safeDisplayName).slice(0, 120);
  try {
    await updateDoc(userRef, {
      displayName: nextDisplayName,
      lastDeviceId: deviceId.slice(0, 128),
      updatedAt: serverTimestamp(),
    });
    if (pending) clearPendingRegistrationProfile();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return {
    ...existing,
    displayName: nextDisplayName,
    lastDeviceId: deviceId,
    updatedAtMs: Date.now(),
  };
}

export type LicenseAccessResult =
  | { valid: true; reason: "admin" | "licensed"; license?: LicenseRecord }
  | {
      valid: false;
      reason: "no_license" | "not_found" | "suspended" | "expired" | "device_mismatch" | "inactive";
      license?: LicenseRecord;
    };

export interface OfflineAccessSnapshot {
  uid: string;
  deviceId: string;
  isAdminUser: boolean;
  profile: UserProfileRecord;
  accessResult: LicenseAccessResult;
  cachedAtMs: number;
}

export function saveOfflineAccessSnapshot(snapshot: OfflineAccessSnapshot): void {
  try {
    localStorage.setItem(OFFLINE_ACCESS_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function readOfflineAccessSnapshot(
  uid: string,
  deviceId: string
): OfflineAccessSnapshot | null {
  try {
    const raw = localStorage.getItem(OFFLINE_ACCESS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineAccessSnapshot;
    if (!parsed || parsed.uid !== uid || parsed.deviceId !== deviceId) {
      return null;
    }
    if (!parsed.accessResult?.valid) return null;
    if (Date.now() - Number(parsed.cachedAtMs || 0) > OFFLINE_MAX_AGE_MS) {
      return null;
    }
    const exp = parsed.accessResult.license?.expiresAtMs;
    if (typeof exp === "number" && exp > 0 && exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearOfflineAccessSnapshot(uid?: string): void {
  try {
    if (!uid) {
      localStorage.removeItem(OFFLINE_ACCESS_KEY);
      return;
    }
    const raw = localStorage.getItem(OFFLINE_ACCESS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<OfflineAccessSnapshot>;
    if (!parsed.uid || parsed.uid === uid) {
      localStorage.removeItem(OFFLINE_ACCESS_KEY);
    }
  } catch {
    // Ignore
  }
}

function isLikelyOfflineError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("offline") ||
    msg.includes("unavailable") ||
    msg.includes("network") ||
    msg.includes("failed to fetch") ||
    msg.includes("deadline-exceeded")
  );
}

export async function resolveUserAccessWithOfflineFallback(
  user: User,
  deviceId: string
): Promise<{
  isAdminUser: boolean;
  profile: UserProfileRecord;
  accessResult: LicenseAccessResult;
  fromOfflineCache: boolean;
}> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const cached = readOfflineAccessSnapshot(user.uid, deviceId);
    if (cached) {
      return {
        isAdminUser: cached.isAdminUser,
        profile: cached.profile,
        accessResult: cached.accessResult,
        fromOfflineCache: true,
      };
    }
  }

  try {
    const isAdminUser = await checkIsAdmin(user);
    const profile = await ensureUserProfile(user, isAdminUser, deviceId);
    const accessResult = await verifyUserLicenseAccess(user, profile, deviceId, isAdminUser);
    if (accessResult.valid) {
      saveOfflineAccessSnapshot({
        uid: user.uid,
        deviceId,
        isAdminUser,
        profile,
        accessResult,
        cachedAtMs: Date.now(),
      });
    } else {
      clearOfflineAccessSnapshot(user.uid);
    }
    return {
      isAdminUser,
      profile,
      accessResult,
      fromOfflineCache: false,
    };
  } catch (err) {
    if (isLikelyOfflineError(err)) {
      const cached = readOfflineAccessSnapshot(user.uid, deviceId);
      if (cached) {
        return {
          isAdminUser: cached.isAdminUser,
          profile: cached.profile,
          accessResult: cached.accessResult,
          fromOfflineCache: true,
        };
      }
    }
    throw err;
  }
}

export async function verifyUserLicenseAccess(
  user: User,
  profile: UserProfileRecord,
  deviceId: string,
  isAdminUser: boolean
): Promise<LicenseAccessResult> {
  if (isAdminUser) {
    return { valid: true, reason: "admin" };
  }

  let licenseCode = profile.activeLicenseCode;
  if (!licenseCode) {
    const listPath = "licenses";
    try {
      const q = query(
        collection(db, "licenses"),
        where("assignedUid", "==", user.uid),
        limit(5)
      );
      const qs = await getDocs(q);
      const found = qs.docs.find((d) => d.data().status === "active") || qs.docs[0];
      if (!found) {
        return { valid: false, reason: "no_license" };
      }
      licenseCode = found.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, listPath);
    }
  }

  const licensePath = `licenses/${licenseCode}`;
  let licSnap;
  try {
    licSnap = await getDoc(doc(db, "licenses", licenseCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, licensePath);
  }

  if (!licSnap.exists()) {
    return { valid: false, reason: "not_found" };
  }

  const license = mapLicenseDoc(licSnap.data() as Record<string, unknown>, licenseCode);
  if (license.status === "available") {
    return { valid: false, reason: "no_license" };
  }
  if (license.status === "suspended") {
    return { valid: false, reason: "suspended", license };
  }
  if (license.status !== "active") {
    return { valid: false, reason: "inactive", license };
  }
  if (license.expiresAtMs !== null && license.expiresAtMs <= Date.now()) {
    return { valid: false, reason: "expired", license };
  }

  if (license.enforceDeviceLock) {
    if (!license.deviceId) {
      try {
        await updateDoc(doc(db, "licenses", licenseCode), {
          deviceId: deviceId.slice(0, 128),
          updatedAt: serverTimestamp(),
        });
        license.deviceId = deviceId;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, licensePath);
      }
    } else if (license.deviceId !== deviceId) {
      return { valid: false, reason: "device_mismatch", license };
    }
  }

  return { valid: true, reason: "licensed", license };
}

export async function activateSerialNumber(
  user: User,
  rawCode: string,
  deviceId: string,
  extraProfile?: { displayName?: string }
): Promise<LicenseRecord> {
  const code = normalizeSerialCode(rawCode);
  if (!isValidSerialFormat(code)) {
    throw new LicenseActionError(
      "Μη έγκυρη μορφή Serial Number. Χρησιμοποιήστε τη μορφή ERGON-XXXX-XXXX-XXXX."
    );
  }

  const licensePath = `licenses/${code}`;
  const licenseRef = doc(db, "licenses", code);
  let snap;
  try {
    snap = await getDoc(licenseRef);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes("permission")) {
      throw new LicenseActionError(
        "Το Serial Number είναι δεσμευμένο για άλλον λογαριασμό ή δεν είναι διαθέσιμο."
      );
    }
    handleFirestoreError(error, OperationType.GET, licensePath);
  }

  if (!snap.exists()) {
    throw new LicenseActionError(
      "Το Serial Number δεν βρέθηκε. Ελέγξτε τον κωδικό που λάβατε από τον διαχειριστή."
    );
  }

  const existing = mapLicenseDoc(snap.data() as Record<string, unknown>, code);
  if (existing.status === "suspended") {
    throw new LicenseActionError("Αυτή η άδεια έχει ανασταλεί από τον διαχειριστή.");
  }

  if (existing.status === "available" && existing.assignedUid && existing.assignedUid !== user.uid) {
    throw new LicenseActionError(
      "Αυτό το Serial Number έχει εκδοθεί αποκλειστικά για άλλον λογαριασμό."
    );
  }

  const userDocRef = doc(db, "users", user.uid);
  const userSnap = await getDoc(userDocRef).catch(() => null);
  const existingUserData = (userSnap?.data() || {}) as Record<string, unknown>;
  const safeDisplayName = (
    extraProfile?.displayName?.trim() ||
    String(existingUserData.displayName || "") ||
    user.displayName ||
    user.email ||
    "Χρήστης"
  ).slice(0, 120);

  if (existing.status === "active") {
    if (existing.assignedUid !== user.uid) {
      throw new LicenseActionError("Αυτό το Serial Number ανήκει ήδη σε άλλον χρήστη.");
    }
    if (existing.expiresAtMs !== null && existing.expiresAtMs <= Date.now()) {
      throw new LicenseActionError("Αυτή η άδεια έχει λήξει. Επικοινωνήστε με τον διαχειριστή για ανανέωση.");
    }
    if (existing.enforceDeviceLock && existing.deviceId && existing.deviceId !== deviceId) {
      throw new LicenseActionError(
        "Η άδεια είναι δεσμευμένη σε άλλη συσκευή. Ζητήστε αποδέσμευση PC από τον διαχειριστή."
      );
    }

    const batch = writeBatch(db);
    if (!existing.deviceId) {
      batch.update(licenseRef, {
        deviceId: deviceId.slice(0, 128),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(userDocRef, {
      activeLicenseCode: code,
      lastDeviceId: deviceId.slice(0, 128),
      displayName: safeDisplayName,
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      return { ...existing, deviceId: existing.deviceId || deviceId };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, licensePath);
    }
  }

  const expiresAt =
    existing.durationDays > 0
      ? Timestamp.fromMillis(Date.now() + existing.durationDays * 86400000)
      : null;

  const batch = writeBatch(db);
  batch.update(licenseRef, {
    status: "active",
    assignedUid: user.uid,
    assignedEmail: (user.email || "").slice(0, 254),
    deviceId: deviceId.slice(0, 128),
    activatedAt: serverTimestamp(),
    expiresAt,
    updatedAt: serverTimestamp(),
  });
  batch.update(userDocRef, {
    activeLicenseCode: code,
    lastDeviceId: deviceId.slice(0, 128),
    displayName: safeDisplayName,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    const updatedSnap = await getDoc(licenseRef);
    return mapLicenseDoc((updatedSnap.data() || existing) as Record<string, unknown>, code);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, licensePath);
  }
}

// ============================================================
// Admin License Management API
// ============================================================

export async function adminCreateLicenses(
  adminUid: string,
  opts: {
    count: number;
    planName: string;
    durationDays: number;
    customerNote: string;
    enforceDeviceLock: boolean;
  }
): Promise<LicenseRecord[]> {
  const safeCount = Math.max(1, Math.min(20, Math.round(opts.count)));
  const safeDays = Math.max(0, Math.min(3650, Math.round(opts.durationDays)));
  const safePlan = (opts.planName.trim() || "Εμπορική Άδεια").slice(0, 60);
  const safeNote = opts.customerNote.trim().slice(0, 200);

  const batch = writeBatch(db);
  const createdRecords: LicenseRecord[] = [];
  const usedCodes = new Set<string>();

  for (let i = 0; i < safeCount; i++) {
    let code = generateSerialCode();
    while (usedCodes.has(code)) {
      code = generateSerialCode();
    }
    usedCodes.add(code);

    const payload = {
      code,
      status: "available" as const,
      planName: safePlan,
      durationDays: safeDays,
      customerNote: safeNote,
      assignedUid: "",
      assignedEmail: "",
      deviceId: "",
      enforceDeviceLock: opts.enforceDeviceLock,
      createdByUid: adminUid,
      createdAt: serverTimestamp(),
      activatedAt: null,
      expiresAt: null,
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, "licenses", code), payload);
    createdRecords.push({
      ...payload,
      createdAtMs: Date.now(),
      activatedAtMs: null,
      expiresAtMs: null,
      updatedAtMs: Date.now(),
    });
  }

  try {
    await batch.commit();
    return createdRecords;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, "licenses");
  }
}

export async function adminFetchAllLicenses(): Promise<LicenseRecord[]> {
  const path = "licenses";
  try {
    const q = query(collection(db, path), orderBy("createdAt", "desc"), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapLicenseDoc(d.data() as Record<string, unknown>, d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminFetchAllUsers(): Promise<UserProfileRecord[]> {
  const path = "users";
  try {
    const q = query(collection(db, path), orderBy("updatedAt", "desc"), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapUserDoc(d.data() as Record<string, unknown>, d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminToggleSuspendLicense(code: string, suspend: boolean, wasAssigned: boolean): Promise<void> {
  const path = `licenses/${code}`;
  try {
    await updateDoc(doc(db, "licenses", code), {
      status: suspend ? "suspended" : wasAssigned ? "active" : "available",
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUnbindDevice(code: string): Promise<void> {
  const path = `licenses/${code}`;
  try {
    await updateDoc(doc(db, "licenses", code), {
      deviceId: "",
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminExtendLicense(
  license: LicenseRecord,
  extraDays: number,
  makeLifetime = false
): Promise<void> {
  const path = `licenses/${license.code}`;
  try {
    if (makeLifetime) {
      await updateDoc(doc(db, "licenses", license.code), {
        durationDays: 0,
        planName: "Μόνιμη Άδεια",
        expiresAt: null,
        status: license.assignedUid ? "active" : "available",
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const baseMs =
      license.expiresAtMs && license.expiresAtMs > Date.now()
        ? license.expiresAtMs
        : Date.now();
    const newExpiresAt = Timestamp.fromMillis(baseMs + extraDays * 86400000);
    await updateDoc(doc(db, "licenses", license.code), {
      durationDays: Math.min(3650, Math.max(1, (license.durationDays || 0) + extraDays)),
      expiresAt: newExpiresAt,
      status: license.assignedUid ? "active" : "available",
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateCustomerNote(code: string, customerNote: string): Promise<void> {
  const path = `licenses/${code}`;
  try {
    await updateDoc(doc(db, "licenses", code), {
      customerNote: customerNote.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteLicense(code: string): Promise<void> {
  const path = `licenses/${code}`;
  try {
    await deleteDoc(doc(db, "licenses", code));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminUpdateUserProfile(
  targetUser: UserProfileRecord,
  updates: {
    displayName: string;
    afm: string;
    phone: string;
    activeLicenseCode: string;
    role: "user" | "admin";
  }
): Promise<void> {
  const normalizedCode = updates.activeLicenseCode.trim()
    ? normalizeSerialCode(updates.activeLicenseCode)
    : "";
  if (normalizedCode && !isValidSerialFormat(normalizedCode)) {
    throw new LicenseActionError(
      "Το Serial Number πρέπει να έχει τη μορφή ERGON-XXXX-XXXX-XXXX ή να είναι κενό."
    );
  }

  const path = `users/${targetUser.uid}`;
  const batch = writeBatch(db);
  batch.update(doc(db, "users", targetUser.uid), {
    displayName: updates.displayName.trim().slice(0, 120),
    afm: updates.afm.trim().slice(0, 20),
    phone: updates.phone.trim().slice(0, 30),
    activeLicenseCode: normalizedCode,
    role: updates.role,
    updatedAt: serverTimestamp(),
  });

  if (normalizedCode && normalizedCode !== targetUser.activeLicenseCode) {
    const licRef = doc(db, "licenses", normalizedCode);
    const licSnap = await getDoc(licRef);
    if (licSnap.exists()) {
      const licData = licSnap.data() as Record<string, unknown>;
      const dur = Number(licData.durationDays || 0);
      const expiresAt =
        licData.expiresAt ||
        (dur > 0 ? Timestamp.fromMillis(Date.now() + dur * 86400000) : null);
      batch.update(licRef, {
        status: "active",
        assignedUid: targetUser.uid,
        assignedEmail: targetUser.email.slice(0, 254),
        activatedAt: licData.activatedAt || serverTimestamp(),
        expiresAt,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminSendUserPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function adminCreateLicenseForUser(
  adminUid: string,
  targetUser: UserProfileRecord,
  opts: {
    planName: string;
    durationDays: number;
    displayName?: string;
    afm?: string;
    phone?: string;
    enforceDeviceLock: boolean;
  }
): Promise<LicenseRecord> {
  const code = generateSerialCode();
  const safeDays = Math.max(0, Math.min(3650, Math.round(opts.durationDays)));
  const safePlan = (opts.planName.trim() || "Εμπορική Άδεια").slice(0, 60);
  const safeName = (opts.displayName ?? targetUser.displayName ?? targetUser.email).trim().slice(0, 120);
  const safeAfm = (opts.afm ?? targetUser.afm ?? "").trim().slice(0, 20);
  const safePhone = (opts.phone ?? targetUser.phone ?? "").trim().slice(0, 30);

  const licensePayload = {
    code,
    status: "available" as const,
    planName: safePlan,
    durationDays: safeDays,
    customerNote: safeName.slice(0, 200),
    assignedUid: targetUser.uid,
    assignedEmail: targetUser.email.slice(0, 254),
    deviceId: "",
    enforceDeviceLock: opts.enforceDeviceLock,
    createdByUid: adminUid,
    createdAt: serverTimestamp(),
    activatedAt: null,
    expiresAt: null,
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, "licenses", code), licensePayload);
  batch.update(doc(db, "users", targetUser.uid), {
    displayName: safeName,
    afm: safeAfm,
    phone: safePhone,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      ...licensePayload,
      createdAtMs: Date.now(),
      activatedAtMs: null,
      expiresAtMs: null,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `licenses/${code}`);
  }
}



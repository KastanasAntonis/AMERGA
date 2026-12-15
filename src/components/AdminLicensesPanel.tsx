import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Copy,
  Check,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  ShieldBan,
  ShieldCheck,
  Trash2,
  Unlink,
  CalendarPlus,
  Users,
  Pencil,
  HelpCircle,
  Mail,
  X,
} from "lucide-react";
import type { LicenseRecord, UserProfileRecord } from "../types/publicWorks";
import {
  adminCreateLicenseForUser,
  adminCreateLicenses,
  adminDeleteLicense,
  adminExtendLicense,
  adminFetchAllLicenses,
  adminFetchAllUsers,
  adminSendUserPasswordReset,
  adminToggleSuspendLicense,
  adminUnbindDevice,
  adminUpdateCustomerNote,
  adminUpdateUserProfile,
  LicenseActionError,
} from "../utils/licensing";

interface AdminLicensesPanelProps {
  adminUid: string;
  adminEmail: string;
}

type AdminFilterView = "all" | "available" | "active" | "suspended" | "users";

const PLAN_PRESETS = [
  { id: "lifetime", label: "Μόνιμη Άδεια (Χωρίς λήξη)", planName: "Μόνιμη Άδεια", days: 0 },
  { id: "yearly", label: "Ετήσια Άδεια (365 ημέρες)", planName: "Ετήσια Άδεια", days: 365 },
  { id: "halfyear", label: "6μηνη Άδεια (180 ημέρες)", planName: "6μηνη Άδεια", days: 180 },
  { id: "trial", label: "Δοκιμαστική (14 ημέρες)", planName: "Δοκιμαστική 14 ημ.", days: 14 },
  { id: "custom", label: "Προσαρμοσμένες ημέρες", planName: "Εμπορική Άδεια", days: 30 },
] as const;

function formatDateGr(ms: number | null): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString("el-GR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export const AdminLicensesPanel: React.FC<AdminLicensesPanelProps> = ({
  adminUid,
  adminEmail,
}) => {
  const [licenses, setLicenses] = useState<LicenseRecord[]>([]);
  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [presetId, setPresetId] = useState<string>("yearly");
  const [customDays, setCustomDays] = useState<number>(30);
  const [planNameInput, setPlanNameInput] = useState<string>("Ετήσια Άδεια");
  const [countInput, setCountInput] = useState<number>(1);
  const [customerNoteInput, setCustomerNoteInput] = useState<string>("");
  const [enforceDeviceLock, setEnforceDeviceLock] = useState<boolean>(true);
  const [newlyGenerated, setNewlyGenerated] = useState<LicenseRecord[]>([]);

  const [filterView, setFilterView] = useState<AdminFilterView>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [editingNoteCode, setEditingNoteCode] = useState<string | null>(null);
  const [editingNoteValue, setEditingNoteValue] = useState<string>("");
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [userActionError, setUserActionError] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState<boolean>(false);

  const [editingUser, setEditingUser] = useState<UserProfileRecord | null>(null);
  const [editUserName, setEditUserName] = useState("");
  const [editUserAfm, setEditUserAfm] = useState("");
  const [editUserPhone, setEditUserPhone] = useState("");
  const [editUserSerial, setEditUserSerial] = useState("");
  const [editUserRole, setEditUserRole] = useState<"user" | "admin">("user");
  const [savingUser, setSavingUser] = useState(false);

  const [issueModalUser, setIssueModalUser] = useState<UserProfileRecord | null>(null);
  const [issuePresetId, setIssuePresetId] = useState<string>("yearly");
  const [issuePlanName, setIssuePlanName] = useState<string>("Ετήσια Άδεια");
  const [issueCustomDays, setIssueCustomDays] = useState<number>(365);
  const [issueName, setIssueName] = useState<string>("");
  const [issueAfm, setIssueAfm] = useState<string>("");
  const [issuePhone, setIssuePhone] = useState<string>("");
  const [issueDeviceLock, setIssueDeviceLock] = useState<boolean>(true);
  const [issuingForUser, setIssuingForUser] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [lics, usrs] = await Promise.all([
        adminFetchAllLicenses(),
        adminFetchAllUsers(),
      ]);
      setLicenses(lics);
      setUsers(usrs);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handlePresetChange = (id: string) => {
    setPresetId(id);
    const found = PLAN_PRESETS.find((p) => p.id === id);
    if (found) {
      setPlanNameInput(found.planName);
      if (id !== "custom") {
        setCustomDays(found.days);
      }
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(text);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCreateLicenses = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setStatusFeedback(null);
    try {
      const preset = PLAN_PRESETS.find((p) => p.id === presetId);
      const days = presetId === "custom" ? customDays : preset?.days ?? 365;
      const created = await adminCreateLicenses(adminUid, {
        count: countInput,
        planName: planNameInput,
        durationDays: days,
        customerNote: customerNoteInput,
        enforceDeviceLock,
      });
      setNewlyGenerated(created);
      setCustomerNoteInput("");
      setStatusFeedback(
        `Δημιουργήθηκαν ${created.length} νέο(α) Serial Number(s) και αποθηκεύτηκαν στη βάση.`
      );
      await loadData();
    } finally {
      setCreating(false);
    }
  };

  const handleToggleSuspend = async (lic: LicenseRecord) => {
    setBusyCode(lic.code);
    try {
      const shouldSuspend = lic.status !== "suspended";
      await adminToggleSuspendLicense(lic.code, shouldSuspend, Boolean(lic.assignedUid));
      await loadData();
    } finally {
      setBusyCode(null);
    }
  };

  const handleUnbindDevice = async (lic: LicenseRecord) => {
    setBusyCode(lic.code);
    try {
      await adminUnbindDevice(lic.code);
      setStatusFeedback(
        `Αποδεσμεύτηκε η συσκευή για το ${lic.code}. Ο πελάτης μπορεί πλέον να συνδεθεί από νέο υπολογιστή.`
      );
      await loadData();
    } finally {
      setBusyCode(null);
    }
  };

  const handleExtend = async (lic: LicenseRecord, extraDays: number, makeLifetime = false) => {
    setBusyCode(lic.code);
    try {
      await adminExtendLicense(lic, extraDays, makeLifetime);
      setStatusFeedback(
        makeLifetime
          ? `Η άδεια ${lic.code} μετατράπηκε σε Μόνιμη.`
          : `Η άδεια ${lic.code} παρατάθηκε κατά ${extraDays} ημέρες.`
      );
      await loadData();
    } finally {
      setBusyCode(null);
    }
  };

  const handleSaveNote = async (code: string) => {
    setBusyCode(code);
    try {
      await adminUpdateCustomerNote(code, editingNoteValue);
      setEditingNoteCode(null);
      await loadData();
    } finally {
      setBusyCode(null);
    }
  };

  const handleDelete = async (code: string) => {
    setBusyCode(code);
    try {
      await adminDeleteLicense(code);
      setConfirmDeleteCode(null);
      await loadData();
    } finally {
      setBusyCode(null);
    }
  };

  const stats = useMemo(() => {
    const total = licenses.length;
    const available = licenses.filter((l) => l.status === "available").length;
    const active = licenses.filter((l) => l.status === "active").length;
    const suspended = licenses.filter((l) => l.status === "suspended").length;
    return { total, available, active, suspended, usersCount: users.length };
  }, [licenses, users]);

  const userByUid = useMemo(() => {
    const map = new Map<string, UserProfileRecord>();
    users.forEach((u) => map.set(u.uid, u));
    return map;
  }, [users]);

  const licensesByUid = useMemo(() => {
    const map = new Map<string, LicenseRecord[]>();
    licenses.forEach((l) => {
      if (!l.assignedUid) return;
      const arr = map.get(l.assignedUid) || [];
      arr.push(l);
      map.set(l.assignedUid, arr);
    });
    return map;
  }, [licenses]);

  const pendingUsers = useMemo(
    () =>
      users.filter((u) => {
        if (u.role === "admin") return false;
        const userLics = licensesByUid.get(u.uid) || [];
        return !u.activeLicenseCode && userLics.length === 0;
      }),
    [users, licensesByUid]
  );

  const availableLicenses = useMemo(
    () => licenses.filter((l) => l.status === "available"),
    [licenses]
  );

  const openIssueModal = (u: UserProfileRecord) => {
    setIssueModalUser(u);
    setIssuePresetId("yearly");
    setIssuePlanName("Ετήσια Άδεια");
    setIssueCustomDays(365);
    setIssueName(u.displayName);
    setIssueAfm(u.afm);
    setIssuePhone(u.phone);
    setIssueDeviceLock(true);
    setUserActionError(null);
  };

  const handleIssuePresetChange = (id: string) => {
    setIssuePresetId(id);
    const found = PLAN_PRESETS.find((p) => p.id === id);
    if (found) {
      setIssuePlanName(found.planName);
      if (id !== "custom") {
        setIssueCustomDays(found.days);
      }
    }
  };

  const handleIssueSerialForUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueModalUser) return;
    setIssuingForUser(true);
    setUserActionError(null);
    setStatusFeedback(null);
    try {
      const preset = PLAN_PRESETS.find((p) => p.id === issuePresetId);
      const days = issuePresetId === "custom" ? issueCustomDays : preset?.days ?? 365;
      const created = await adminCreateLicenseForUser(adminUid, issueModalUser, {
        planName: issuePlanName,
        durationDays: days,
        displayName: issueName,
        afm: issueAfm,
        phone: issuePhone,
        enforceDeviceLock: issueDeviceLock,
      });
      setNewlyGenerated([created]);
      setStatusFeedback(
        `Εκδόθηκε αποκλειστικό Serial Number (${created.code}) για τον χρήστη ${issueModalUser.email} και αποθηκεύτηκαν τα στοιχεία του.`
      );
      setIssueModalUser(null);
      await loadData();
    } catch (err) {
      setUserActionError(
        err instanceof LicenseActionError
          ? err.message
          : "Αποτυχία έκδοσης προσωπικού Serial Number."
      );
    } finally {
      setIssuingForUser(false);
    }
  };

  const openEditUser = (u: UserProfileRecord) => {
    setEditingUser(u);
    setEditUserName(u.displayName);
    setEditUserAfm(u.afm);
    setEditUserPhone(u.phone);
    setEditUserSerial(u.activeLicenseCode);
    setEditUserRole(u.role);
    setUserActionError(null);
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUser(true);
    setUserActionError(null);
    try {
      await adminUpdateUserProfile(editingUser, {
        displayName: editUserName,
        afm: editUserAfm,
        phone: editUserPhone,
        activeLicenseCode: editUserSerial,
        role: editUserRole,
      });
      setStatusFeedback(`Ενημερώθηκαν τα στοιχεία του χρήστη ${editingUser.email}.`);
      setEditingUser(null);
      await loadData();
    } catch (err) {
      setUserActionError(
        err instanceof LicenseActionError
          ? err.message
          : "Αποτυχία αποθήκευσης στοιχείων χρήστη."
      );
    } finally {
      setSavingUser(false);
    }
  };

  const handleSendResetEmail = async (email: string) => {
    setBusyCode(email);
    setUserActionError(null);
    try {
      await adminSendUserPasswordReset(email);
      setStatusFeedback(
        `Στάλθηκε email επαναφοράς κωδικού πρόσβασης στον χρήστη ${email}.`
      );
    } catch {
      setUserActionError(`Αποτυχία αποστολής email επαναφοράς στο ${email}.`);
    } finally {
      setBusyCode(null);
    }
  };

  const filteredLicenses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return licenses.filter((l) => {
      if (filterView !== "all" && filterView !== "users" && l.status !== filterView) {
        return false;
      }
      if (!q) return true;
      const linkedUser = l.assignedUid ? userByUid.get(l.assignedUid) : undefined;
      return (
        l.code.toLowerCase().includes(q) ||
        l.assignedEmail.toLowerCase().includes(q) ||
        l.customerNote.toLowerCase().includes(q) ||
        l.planName.toLowerCase().includes(q) ||
        (linkedUser?.afm || "").toLowerCase().includes(q) ||
        (linkedUser?.phone || "").toLowerCase().includes(q) ||
        (linkedUser?.displayName || "").toLowerCase().includes(q)
      );
    });
  }, [licenses, filterView, searchTerm, userByUid]);

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      const userLics = licensesByUid.get(u.uid) || [];
      return (
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.afm.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q) ||
        u.activeLicenseCode.toLowerCase().includes(q) ||
        userLics.some((l) => l.code.toLowerCase().includes(q))
      );
    });
  }, [users, searchTerm, licensesByUid]);

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Διαχείριση Αδειών & Serial Numbers
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Διαχειριστής: <span className="font-semibold text-slate-700">{adminEmail}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>{showGuide ? "Απόκρυψη Οδηγιών" : "Πώς το δουλεύω;"}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Ανανέωση</span>
            </button>
          </div>
        </div>

        {/* Clean Unboxed KPI Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
          <div>
            Σύνολο Αδειών: <span className="font-bold text-slate-900 tabular-nums">{stats.total}</span>
          </div>
          <div>
            Ενεργές: <span className="font-bold text-emerald-700 tabular-nums">{stats.active}</span>
          </div>
          <div>
            Διαθέσιμες: <span className="font-bold text-blue-800 tabular-nums">{stats.available}</span>
          </div>
          <div>
            Ανεσταλμένες: <span className="font-bold text-rose-700 tabular-nums">{stats.suspended}</span>
          </div>
          <div>
            Εγγεγραμμένοι Χρήστες:{" "}
            <span className="font-bold text-slate-900 tabular-nums">{stats.usersCount}</span>
          </div>
          {pendingUsers.length > 0 && (
            <div>
              Αναμονή Serial:{" "}
              <span className="font-bold text-amber-700 tabular-nums">{pendingUsers.length}</span>
            </div>
          )}
        </div>

        {showGuide && (
          <div className="mt-5 border-t border-slate-100 pt-4 text-xs text-slate-700 space-y-2 leading-relaxed">
            <div className="font-bold text-slate-900">Οδηγός Πώλησης & Ελέγχου Αδειών:</div>
            <p>
              1. <strong>Εγγραφή Πελάτη:</strong> Ο πελάτης γράφεται με email/κωδικό (ή Google) βάζοντας μόνο το <strong>Ονοματεπώνυμο / Επωνυμία</strong> του. Εμφανίζεται αμέσως εδώ στην ενότητα <em>Νέοι Εγγεγραμμένοι Χρήστες</em>.
            </p>
            <p>
              2. <strong>Α.Φ.Μ., Τηλέφωνο & Προσωπικό Serial:</strong> Πατάτε <em>Έκδοση Προσωπικού Serial</em> δίπλα στον χρήστη, συμπληρώνετε το <strong>Α.Φ.Μ.</strong> και το <strong>Τηλέφωνό</strong> του, επιλέγετε διάρκεια άδειας και δημιουργείτε έναν κωδικό <code>ERGON-XXXX-XXXX-XXXX</code> που ισχύει <strong>αποκλειστικά</strong> για τον δικό του λογαριασμό.
            </p>
            <p>
              3. <strong>Ενεργοποίηση & Κλείδωμα PC:</strong> Στέλνετε τον κωδικό στον πελάτη. Μόλις τον πληκτρολογήσει, ξεκλειδώνει η εφαρμογή και δεσμεύεται στον υπολογιστή του.
            </p>
            <p>
              4. <strong>Αλλαγή PC / Αναστολή / Ανανέωση:</strong> Από τον πίνακα αδειών πατάτε <em>Αποδέσμευση PC</em>, <em>Αναστολή</em> ή <em>+1 Έτος</em> όποτε χρειαστεί.
            </p>
          </div>
        )}
      </div>

      {/* Pending Newly Registered Users awaiting Serial */}
      {pendingUsers.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Νέοι Εγγεγραμμένοι Χρήστες (Χωρίς Serial Number)
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Συμπληρώστε Α.Φ.Μ. / Τηλέφωνο και εκδώστε αποκλειστικό Serial Number για κάθε νέο λογαριασμό.
              </p>
            </div>
            <span className="text-xs font-bold text-amber-800 tabular-nums">
              {pendingUsers.length} σε αναμονή
            </span>
          </div>

          <div className="mt-4 divide-y divide-amber-200/70 rounded-lg border border-amber-200 bg-white">
            {pendingUsers.map((u) => (
              <div
                key={u.uid}
                className="flex flex-wrap items-center justify-between gap-4 px-4 py-3"
              >
                <div className="min-w-[220px]">
                  <div className="text-xs font-bold text-slate-900">
                    {u.displayName || "Χωρίς ονοματεπώνυμο"}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">{u.email}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                    Εγγραφή: {formatDateGr(u.createdAtMs)}
                    {u.afm ? ` · ΑΦΜ: ${u.afm}` : ""}
                    {u.phone ? ` · Τηλ: ${u.phone}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditUser(u)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>ΑΦΜ / Στοιχεία</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openIssueModal(u)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-900"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Έκδοση Προσωπικού Serial</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create Serial Numbers Form */}
      <form
        onSubmit={handleCreateLicenses}
        className="rounded-xl border border-slate-200 bg-white p-6"
      >
        <div className="flex items-center gap-2 text-slate-900">
          <KeyRound className="h-4 w-4 text-blue-800" />
          <h2 className="font-display text-base font-bold">Παραγωγή Νέων Serial Numbers</h2>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Τύπος Αδείας</label>
            <select
              value={presetId}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-800 focus:bg-white focus:outline-none"
            >
              {PLAN_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Όνομα Πλάνου</label>
            <input
              type="text"
              maxLength={60}
              required
              value={planNameInput}
              onChange={(e) => setPlanNameInput(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Διάρκεια (ημέρες, 0 = μόνιμη)
            </label>
            <input
              type="number"
              min={0}
              max={3650}
              disabled={presetId !== "custom"}
              value={presetId === "custom" ? customDays : PLAN_PRESETS.find((p) => p.id === presetId)?.days ?? 365}
              onChange={(e) => setCustomDays(Number(e.target.value) || 0)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 tabular-nums disabled:bg-slate-50 disabled:text-slate-500 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Πλήθος (1–20)</label>
            <input
              type="number"
              min={1}
              max={20}
              value={countInput}
              onChange={(e) => setCountInput(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 tabular-nums focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Σημείωση Πελάτη (προαιρετικό)
            </label>
            <input
              type="text"
              maxLength={200}
              placeholder="π.χ. Τεχνικό Γραφείο Παπαδόπουλος"
              value={customerNoteInput}
              onChange={(e) => setCustomerNoteInput(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={enforceDeviceLock}
              onChange={(e) => setEnforceDeviceLock(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
            />
            <span>Κλείδωμα σε 1 συσκευή (PC) μετά την ενεργοποίηση</span>
          </label>

          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-900 disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{creating ? "Δημιουργία..." : "Παραγωγή Serial Number"}</span>
          </button>
        </div>

        {statusFeedback && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
            {statusFeedback}
          </div>
        )}

        {newlyGenerated.length > 0 && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-bold text-slate-800">
              Νέοι κωδικοί έτοιμοι προς αποστολή:
            </div>
            <div className="mt-2 space-y-2">
              {newlyGenerated.map((lic) => (
                <div
                  key={lic.code}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-sm font-bold text-slate-900">{lic.code}</span>
                    <span className="text-xs text-slate-500">{lic.planName}</span>
                    {lic.assignedEmail && (
                      <span className="text-xs font-semibold text-blue-800">
                        Αποκλειστικά για: {lic.assignedEmail}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(lic.code)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copiedCode === lic.code ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                        <span className="text-emerald-700">Αντιγράφηκε</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Αντιγραφή</span>
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </form>

      {/* Filter Bar + Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: "all", label: `Όλες (${stats.total})` },
                { id: "available", label: `Διαθέσιμες (${stats.available})` },
                { id: "active", label: `Ενεργές (${stats.active})` },
                { id: "suspended", label: `Ανεσταλμένες (${stats.suspended})` },
                { id: "users", label: `Χρήστες (${stats.usersCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterView(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filterView === tab.id
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Αναζήτηση serial, email, πελάτη..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {userActionError && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
            {userActionError}
          </div>
        )}

        {filterView === "users" ? (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Χρήστης & Email</th>
                  <th className="py-2.5 px-3 font-semibold">Α.Φ.Μ.</th>
                  <th className="py-2.5 px-3 font-semibold">Τηλέφωνο</th>
                  <th className="py-2.5 px-3 font-semibold">Serial Number</th>
                  <th className="py-2.5 px-3 font-semibold">Ρόλος</th>
                  <th className="py-2.5 px-3 font-semibold">Σύνδεση</th>
                  <th className="py-2.5 pl-3 font-semibold text-right">Ενέργειες</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      <Users className="mx-auto h-5 w-5 text-slate-300 mb-2" />
                      Δεν βρέθηκαν εγγεγραμμένοι χρήστες.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const userLics = licensesByUid.get(u.uid) || [];
                    const primaryLic =
                      userLics.find((l) => l.code === u.activeLicenseCode) || userLics[0];
                    const shownCode = u.activeLicenseCode || primaryLic?.code || "";

                    return (
                      <tr key={u.uid} className="hover:bg-slate-50 align-top">
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-slate-900">{u.displayName || "—"}</div>
                          <div className="text-[11px] text-slate-500">{u.email}</div>
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-800 whitespace-nowrap">
                          {u.afm || "—"}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-800 whitespace-nowrap">
                          {u.phone || "—"}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-800 whitespace-nowrap">
                          {shownCode ? (
                            <div>
                              <div className="inline-flex items-center gap-1.5">
                                <span className="font-semibold text-slate-900">{shownCode}</span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(shownCode)}
                                  title="Αντιγραφή Serial"
                                  className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                                >
                                  {copiedCode === shownCode ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                              <div className="mt-0.5 font-sans text-[11px]">
                                {primaryLic?.status === "suspended" ? (
                                  <span className="font-semibold text-rose-700">Ανεσταλμένο</span>
                                ) : primaryLic?.status === "available" ? (
                                  <span className="font-semibold text-blue-800">
                                    Αναμονή ενεργοποίησης από πελάτη
                                  </span>
                                ) : (
                                  <span className="font-semibold text-emerald-700">Ενεργό</span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="font-sans text-slate-400">Χωρίς άδεια</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                          {u.role === "admin" ? "Διαχειριστής" : "Πελάτης"}
                        </td>
                        <td className="py-3 px-3 text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDateGr(u.updatedAtMs)}
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {u.role !== "admin" && (
                              <button
                                type="button"
                                onClick={() => openIssueModal(u)}
                                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                              >
                                <KeyRound className="h-3 w-3" />
                                <span>Έκδοση Serial</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditUser(u)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>Επεξεργασία</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyCode === u.email}
                              onClick={() => void handleSendResetEmail(u.email)}
                              title="Αποστολή email επαναφοράς κωδικού πρόσβασης στον χρήστη"
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <Mail className="h-3 w-3" />
                              <span>Αλλαγή Κωδικού</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Serial Number</th>
                  <th className="py-2.5 px-3 font-semibold">Κατάσταση</th>
                  <th className="py-2.5 px-3 font-semibold">Πλάνο & Λήξη</th>
                  <th className="py-2.5 px-3 font-semibold">Πελάτης / Σημείωση</th>
                  <th className="py-2.5 px-3 font-semibold">Συσκευή</th>
                  <th className="py-2.5 pl-3 font-semibold text-right">Ενέργειες</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLicenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Δεν υπάρχουν άδειες που να ταιριάζουν με τα φίλτρα.
                    </td>
                  </tr>
                ) : (
                  filteredLicenses.map((lic) => {
                    const isExpired =
                      lic.expiresAtMs !== null && lic.expiresAtMs <= Date.now();
                    const busy = busyCode === lic.code;

                    return (
                      <tr key={lic.code} className="hover:bg-slate-50 align-top">
                        <td className="py-3 pr-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900">{lic.code}</span>
                            <button
                              type="button"
                              onClick={() => void handleCopy(lic.code)}
                              title="Αντιγραφή Serial"
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            >
                              {copiedCode === lic.code ? (
                                <Check className="h-3.5 w-3.5 text-emerald-700" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            Έκδοση: {formatDateGr(lic.createdAtMs)}
                          </div>
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          {lic.status === "suspended" ? (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                              <span className="h-2 w-2 rounded-full bg-rose-600" />
                              Ανεσταλμένη
                            </span>
                          ) : isExpired ? (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                              <span className="h-2 w-2 rounded-full bg-amber-600" />
                              Ληγμένη
                            </span>
                          ) : lic.status === "active" ? (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                              <span className="h-2 w-2 rounded-full bg-emerald-600" />
                              Ενεργή
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-blue-800">
                              <span className="h-2 w-2 rounded-full bg-blue-700" />
                              Διαθέσιμη
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-medium text-slate-900">{lic.planName}</div>
                          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                            {lic.durationDays === 0 && !lic.expiresAtMs
                              ? "Χωρίς λήξη (Μόνιμη)"
                              : lic.expiresAtMs
                                ? `Λήξη: ${formatDateGr(lic.expiresAtMs)}`
                                : `${lic.durationDays} ημ. από ενεργοποίηση`}
                          </div>
                        </td>

                        <td className="py-3 px-3 min-w-[220px]">
                          {lic.assignedEmail ? (
                            (() => {
                              const linkedUser = lic.assignedUid
                                ? userByUid.get(lic.assignedUid)
                                : undefined;
                              return (
                                <div>
                                  <div className="font-semibold text-slate-900">
                                    {linkedUser?.displayName || lic.assignedEmail}
                                  </div>
                                  <div className="text-[11px] text-slate-600">{lic.assignedEmail}</div>
                                  {(linkedUser?.afm || linkedUser?.phone) && (
                                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                                      ΑΦΜ: {linkedUser?.afm || "—"} · Τηλ: {linkedUser?.phone || "—"}
                                    </div>
                                  )}
                                </div>
                              );
                            })()
                          ) : (
                            <div className="text-slate-400">Δεν έχει ενεργοποιηθεί</div>
                          )}
                          {editingNoteCode === lic.code ? (
                            <div className="mt-1 flex items-center gap-1.5">
                              <input
                                type="text"
                                maxLength={200}
                                value={editingNoteValue}
                                onChange={(e) => setEditingNoteValue(e.target.value)}
                                className="w-full rounded border border-slate-300 px-2 py-1 text-xs text-slate-900"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSaveNote(lic.code)}
                                className="rounded bg-blue-800 px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                OK
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingNoteCode(null)}
                                className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
                              >
                                Άκυρο
                              </button>
                            </div>
                          ) : (
                            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                              <span>{lic.customerNote || "Χωρίς σημείωση"}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNoteCode(lic.code);
                                  setEditingNoteValue(lic.customerNote);
                                }}
                                title="Επεξεργασία σημείωσης"
                                className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          {!lic.enforceDeviceLock ? (
                            <span className="text-slate-500">Χωρίς κλείδωμα PC</span>
                          ) : lic.deviceId ? (
                            <span className="font-mono text-[11px] text-slate-700">
                              {lic.deviceId}
                            </span>
                          ) : (
                            <span className="text-slate-400">Αδέσμευτο</span>
                          )}
                        </td>

                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {lic.deviceId && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleUnbindDevice(lic)}
                                title="Αποδέσμευση Συσκευής (Αλλαγή PC)"
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                              >
                                <Unlink className="h-3 w-3" />
                                <span>Αποδέσμευση PC</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleExtend(lic, 365, false)}
                              title="Παράταση +365 ημέρες"
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <CalendarPlus className="h-3 w-3" />
                              <span>+1 Έτος</span>
                            </button>

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleToggleSuspend(lic)}
                              title={
                                lic.status === "suspended"
                                  ? "Επανενεργοποίηση άδειας"
                                  : "Αναστολή άδειας"
                              }
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium disabled:opacity-50 ${
                                lic.status === "suspended"
                                  ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                                  : "border-amber-200 text-amber-800 hover:bg-amber-50"
                              }`}
                            >
                              {lic.status === "suspended" ? (
                                <>
                                  <ShieldCheck className="h-3 w-3" />
                                  <span>Ενεργοποίηση</span>
                                </>
                              ) : (
                                <>
                                  <ShieldBan className="h-3 w-3" />
                                  <span>Αναστολή</span>
                                </>
                              )}
                            </button>

                            {confirmDeleteCode === lic.code ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleDelete(lic.code)}
                                  className="rounded bg-rose-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-800"
                                >
                                  Διαγραφή!
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCode(null)}
                                  className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
                                >
                                  Όχι
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteCode(lic.code)}
                                title="Διαγραφή Serial Number"
                                className="rounded border border-slate-200 p-1 text-slate-400 hover:border-rose-200 hover:text-rose-700 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Επεξεργασία Στοιχείων Χρήστη
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUserEdit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Ονοματεπώνυμο / Επωνυμία
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={editUserName}
                  onChange={(e) => setEditUserName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Α.Φ.Μ.</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={editUserAfm}
                    onChange={(e) =>
                      setEditUserAfm(e.target.value.replace(/[^0-9A-Za-z-]/g, ""))
                    }
                    placeholder="9 ψηφία"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Τηλέφωνο</label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={editUserPhone}
                    onChange={(e) => setEditUserPhone(e.target.value)}
                    placeholder="69XXXXXXXX"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Ανάθεση / Αλλαγή Serial Number
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={editUserSerial}
                  onChange={(e) =>
                    setEditUserSerial(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "")
                    )
                  }
                  placeholder="ERGON-XXXX-XXXX-XXXX (ή κενό)"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                />
                {availableLicenses.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setEditUserSerial(e.target.value);
                    }}
                    className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
                  >
                    <option value="">Επιλογή από διαθέσιμα Serial Numbers...</option>
                    {availableLicenses.map((al) => (
                      <option key={al.code} value={al.code}>
                        {al.code} ({al.planName}
                        {al.customerNote ? ` · ${al.customerNote}` : ""})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Ρόλος Λογαριασμού</label>
                <select
                  value={editUserRole}
                  onChange={(e) =>
                    setEditUserRole(e.target.value === "admin" ? "admin" : "user")
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                >
                  <option value="user">Πελάτης (Απαιτείται Serial Number)</option>
                  <option value="admin">Διαχειριστής</option>
                </select>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-slate-600">
                  Κωδικός πρόσβασης χρήστη (κρυπτογραφημένος στο Firebase)
                </div>
                <button
                  type="button"
                  disabled={busyCode === editingUser.email}
                  onClick={() => void handleSendResetEmail(editingUser.email)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Αποστολή Επαναφοράς Κωδικού</span>
                </button>
              </div>

              {userActionError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {userActionError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Ακύρωση
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                >
                  {savingUser ? "Αποθήκευση..." : "Αποθήκευση Αλλαγών"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Issue Personal Serial Modal */}
      {issueModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Έκδοση Προσωπικού Serial Number
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Αποκλειστικά για: <span className="font-semibold text-slate-900">{issueModalUser.email}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIssueModalUser(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleIssueSerialForUser} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Ονοματεπώνυμο / Επωνυμία
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={issueName}
                  onChange={(e) => setIssueName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Α.Φ.Μ. Πελάτη
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={issueAfm}
                    onChange={(e) =>
                      setIssueAfm(e.target.value.replace(/[^0-9A-Za-z-]/g, ""))
                    }
                    placeholder="9 ψηφία"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Τηλέφωνο Πελάτη
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={issuePhone}
                    onChange={(e) => setIssuePhone(e.target.value)}
                    placeholder="69XXXXXXXX"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Τύπος Αδείας</label>
                  <select
                    value={issuePresetId}
                    onChange={(e) => handleIssuePresetChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                  >
                    {PLAN_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Διάρκεια (ημ., 0 = μόνιμη)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    disabled={issuePresetId !== "custom"}
                    value={
                      issuePresetId === "custom"
                        ? issueCustomDays
                        : PLAN_PRESETS.find((p) => p.id === issuePresetId)?.days ?? 365
                    }
                    onChange={(e) => setIssueCustomDays(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 tabular-nums disabled:bg-slate-50 disabled:text-slate-500 focus:border-blue-800 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Όνομα Πλάνου</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={issuePlanName}
                  onChange={(e) => setIssuePlanName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={issueDeviceLock}
                  onChange={(e) => setIssueDeviceLock(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                />
                <span>Κλείδωμα σε 1 συσκευή (PC) μετά την ενεργοποίηση</span>
              </label>

              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 leading-relaxed">
                Το Serial Number που θα παραχθεί θα δεσμευτεί αποκλειστικά για τον λογαριασμό{" "}
                <strong>{issueModalUser.email}</strong> και δεν θα μπορεί να χρησιμοποιηθεί από άλλον χρήστη.
              </p>

              {userActionError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {userActionError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setIssueModalUser(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Ακύρωση
                </button>
                <button
                  type="submit"
                  disabled={issuingForUser}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{issuingForUser ? "Έκδοση..." : "Δημιουργία Serial Number"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

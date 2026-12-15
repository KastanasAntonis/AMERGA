import React, { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from "firebase/auth";
import {
  KeyRound,
  LogIn,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Monitor,
  Loader2,
  CheckCircle2,
  Mail,
  Lock,
  UserPlus,
  Eye,
  EyeOff,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { auth, googleProvider } from "../firebase";
import {
  activateSerialNumber,
  LicenseActionError,
  savePendingRegistrationProfile,
  type LicenseAccessResult,
} from "../utils/licensing";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import { usePWAInstall } from "../hooks/usePWAInstall";
import { PWAInstallButton } from "./PWAInstallButton";
import type { LicenseRecord, UserProfileRecord } from "../types/publicWorks";

interface AuthLicenseGateProps {
  user: User | null;
  userProfile: UserProfileRecord | null;
  deviceId: string;
  accessResult: LicenseAccessResult | null;
  onLicenseActivated: (license: LicenseRecord) => void;
  onRefreshAuthUser: () => Promise<void>;
}

type AuthMode = "login" | "register" | "reset";

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || "";
  switch (code) {
    case "auth/popup-closed-by-user":
      return "Το παράθυρο σύνδεσης έκλεισε πριν ολοκληρωθεί η είσοδος.";
    case "auth/popup-blocked":
      return "Ο browser μπλόκαρε το αναδυόμενο παράθυρο. Επιτρέψτε τα pop-ups και δοκιμάστε ξανά.";
    case "auth/email-already-in-use":
      return "Υπάρχει ήδη λογαριασμός με αυτό το email. Επιλέξτε «Σύνδεση» για να μπείτε.";
    case "auth/invalid-email":
      return "Η διεύθυνση email δεν έχει έγκυρη μορφή.";
    case "auth/weak-password":
      return "Ο κωδικός πρέπει να έχει τουλάχιστον 6 χαρακτήρες.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Λάθος email ή κωδικός πρόσβασης.";
    case "auth/too-many-requests":
      return "Πολλές αποτυχημένες προσπάθειες. Περιμένετε λίγο και δοκιμάστε ξανά.";
    case "auth/operation-not-allowed":
      return "Η είσοδος με Email & Κωδικό δεν έχει ενεργοποιηθεί ακόμη στο Firebase Console (Authentication → Sign-in method → Email/Password).";
    default:
      return "Αποτυχία σύνδεσης. Ελέγξτε τα στοιχεία σας και δοκιμάστε ξανά.";
  }
}

export const AuthLicenseGate: React.FC<AuthLicenseGateProps> = ({
  user,
  userProfile,
  deviceId,
  accessResult,
  onLicenseActivated,
  onRefreshAuthUser,
}) => {
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [step2Name, setStep2Name] = useState("");
  const [serialInput, setSerialInput] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [verifyingEmail, setVerifyingEmail] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const pwa = usePWAInstall();

  useEffect(() => {
    setStep2Name(userProfile?.displayName || user?.displayName || "");
  }, [userProfile, user]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setGoogleLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg("Συμπληρώστε το email σας.");
      return;
    }

    if (authMode === "reset") {
      setAuthLoading(true);
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setInfoMsg(
          "Στάλθηκε σύνδεσμος επαναφοράς κωδικού στο email σας. Ελέγξτε τα εισερχόμενα (και τα ανεπιθύμητα)."
        );
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err));
      } finally {
        setAuthLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg("Ο κωδικός πρέπει να έχει τουλάχιστον 6 χαρακτήρες.");
      return;
    }

    if (authMode === "register") {
      if (!fullName.trim()) {
        setErrorMsg("Συμπληρώστε το ονοματεπώνυμο ή την επωνυμία σας.");
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg("Οι δύο κωδικοί δεν ταιριάζουν.");
        return;
      }
    }

    setAuthLoading(true);
    try {
      if (authMode === "register") {
        savePendingRegistrationProfile({
          email: trimmedEmail,
          displayName: fullName.trim().slice(0, 120),
        });
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        if (fullName.trim()) {
          await updateProfile(cred.user, { displayName: fullName.trim().slice(0, 120) });
        }
        await sendEmailVerification(cred.user);
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      }
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCheckEmailVerified = async () => {
    if (!user) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setVerifyingEmail(true);
    try {
      await user.reload();
      await user.getIdToken(true);
      await onRefreshAuthUser();
      if (!auth.currentUser?.emailVerified) {
        setErrorMsg(
          "Το email δεν έχει επιβεβαιωθεί ακόμη. Πατήστε τον σύνδεσμο στο μήνυμα που λάβατε και ξαναπροσπαθήστε."
        );
      }
    } catch {
      setErrorMsg("Αδυναμία ελέγχου επιβεβαίωσης email. Δοκιμάστε ξανά.");
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setVerifyingEmail(true);
    try {
      await sendEmailVerification(user);
      setInfoMsg(
        `Στάλθηκε νέο email επιβεβαίωσης στο ${user.email}. Ελέγξτε και τον φάκελο Ανεπιθύμητα (Spam).`
      );
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleSignOut = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    await signOut(auth);
  };

  const handleSerialChange = (raw: string) => {
    const cleaned = raw.toUpperCase().replace(/[^A-Z0-9-]/g, "");
    setSerialInput(cleaned.slice(0, 24));
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);
    setInfoMsg(null);
    if (!step2Name.trim()) {
      setErrorMsg("Συμπληρώστε το ονοματεπώνυμο ή την επωνυμία σας.");
      return;
    }
    setActivating(true);
    try {
      const license = await activateSerialNumber(user, serialInput, deviceId, {
        displayName: step2Name,
      });
      onLicenseActivated(license);
    } catch (err) {
      if (err instanceof LicenseActionError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          "Δεν ήταν δυνατή η ενεργοποίηση του Serial Number. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά."
        );
      }
    } finally {
      setActivating(false);
    }
  };

  const statusReasonMessage = (): { title: string; detail: string } | null => {
    if (!accessResult || accessResult.valid) return null;
    switch (accessResult.reason) {
      case "suspended":
        return {
          title: "Η άδεια χρήσης έχει ανασταλεί",
          detail:
            "Η πρόσβαση για το Serial Number σας έχει απενεργοποιηθεί από τον διαχειριστή. Μπορείτε να καταχωρήσετε νέο Serial Number παρακάτω.",
        };
      case "expired":
        return {
          title: "Η συνδρομή σας έχει λήξει",
          detail:
            "Η χρονική ισχύς της άδειάς σας έληξε. Επικοινωνήστε με τον διαχειριστή για ανανέωση ή εισάγετε νέο Serial Number.",
        };
      case "device_mismatch":
        return {
          title: "Η άδεια είναι δεσμευμένη σε άλλη συσκευή",
          detail:
            "Το συγκεκριμένο Serial Number έχει ενεργοποιηθεί σε άλλον υπολογιστή. Ζητήστε από τον διαχειριστή «Αποδέσμευση Συσκευής» ή εισάγετε άλλο Serial.",
        };
      case "not_found":
      case "inactive":
        return {
          title: "Απαιτείται ενεργό Serial Number",
          detail:
            "Η συνδεδεμένη άδεια δεν βρέθηκε ή δεν είναι ενεργή. Εισάγετε έγκυρο Serial Number για να συνεχίσετε.",
        };
      default:
        return null;
    }
  };

  const blockReason = statusReasonMessage();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center px-4 py-10 sm:px-8">
      <div className="mx-auto w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Editorial / Product Framing */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-8">
          <div>
            <div className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
              AMERGA
            </div>
            <p className="mt-1 text-xs font-medium text-slate-500">
              AutoManageERGA · Δημόσια Έργα (Ν. 4412/2016)
            </p>

            <h1 className="mt-8 font-display text-xl font-bold text-slate-900 leading-snug">
              Επαγγελματική αδειοδότηση και ασφαλής πρόσβαση
            </h1>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
              Δημιουργήστε λογαριασμό με Email & Κωδικό ή συνδεθείτε με Google και ενεργοποιήστε το προσωπικό σας Serial Number. Μετά την είσοδο, εργάζεστε και εκτός σύνδεσης.
            </p>

            <div className="mt-8 space-y-4 border-t border-slate-100 pt-6">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-4 w-4 text-blue-800 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-900">1. Είσοδος / Εγγραφή:</span> Με Email & Κωδικό ή λογαριασμό Google.
                </div>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-4 w-4 text-blue-800 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-900">2. Serial Number:</span> Δέσμευση της άδειας στον λογαριασμό και τη συσκευή σας.
                </div>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-4 w-4 text-blue-800 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-900">3. Εργασία & Χωρίς Internet:</span> Πλήρης πρόσβαση με αυτόματες ενημερώσεις.
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 border-t border-slate-100 pt-4 space-y-3">
            <PWAInstallButton
              isInstallable={pwa.isInstallable}
              isInstalled={pwa.isInstalled}
              isIOS={pwa.isIOS}
              onInstall={pwa.install}
            />
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
              <Monitor className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="truncate">ID Συσκευής: {deviceId}</span>
            </div>
          </div>
        </div>

        {/* Right Interactive Auth / Serial Panel */}
        <div className="lg:col-span-7 flex flex-col justify-center rounded-xl border border-slate-200 bg-white p-8">
          {!isOnline && (
            <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              <WifiOff className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong>Εκτός σύνδεσης:</strong> Η πρώτη είσοδος ή ενεργοποίηση Serial Number απαιτεί internet. Μετά την είσοδο, το AMERGA ανοίγει και λειτουργεί κανονικά χωρίς internet.
              </div>
            </div>
          )}
          {!user ? (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-blue-800">
                    <ShieldCheck className="h-4 w-4" />
                    <span className="text-xs font-bold uppercase tracking-wider">
                      Βήμα 1 από 2 · Λογαριασμός
                    </span>
                  </div>
                  <h2 className="mt-1.5 font-display text-xl font-bold text-slate-900">
                    {authMode === "login"
                      ? "Είσοδος Χρήστη"
                      : authMode === "register"
                        ? "Δημιουργία Νέου Λογαριασμού"
                        : "Επαναφορά Κωδικού"}
                  </h2>
                </div>

                {/* Mode Switcher */}
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("login");
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      authMode === "login"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Σύνδεση
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("register");
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      authMode === "register"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Νέα Εγγραφή
                  </button>
                </div>
              </div>

              <form onSubmit={handleEmailAuthSubmit} className="mt-5 space-y-3.5">
                {authMode === "register" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Ονοματεπώνυμο / Επωνυμία
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="π.χ. Κωνσταντίνος Παπαδόπουλος"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Email</label>
                  <div className="relative mt-1">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.gr"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                    />
                  </div>
                </div>

                {authMode !== "reset" && (
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700">
                        Κωδικός Πρόσβασης
                      </label>
                      {authMode === "login" && (
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode("reset");
                            setErrorMsg(null);
                            setInfoMsg(null);
                          }}
                          className="text-xs font-medium text-blue-800 hover:underline"
                        >
                          Ξέχασα τον κωδικό
                        </button>
                      )}
                    </div>
                    <div className="relative mt-1">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Τουλάχιστον 6 χαρακτήρες"
                        className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label="Εμφάνιση/Απόκρυψη κωδικού"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {authMode === "register" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Επιβεβαίωση Κωδικού
                    </label>
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Επαναλάβετε τον κωδικό"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                    />
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 leading-relaxed">
                    {errorMsg}
                  </div>
                )}

                {infoMsg && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 leading-relaxed">
                    {infoMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading || googleLoading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-900 disabled:opacity-60"
                >
                  {authLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : authMode === "register" ? (
                    <UserPlus className="h-4 w-4" />
                  ) : (
                    <LogIn className="h-4 w-4" />
                  )}
                  <span>
                    {authLoading
                      ? "Περιμένετε..."
                      : authMode === "register"
                        ? "Δημιουργία Λογαριασμού"
                        : authMode === "reset"
                          ? "Αποστολή Συνδέσμου Επαναφοράς"
                          : "Είσοδος με Email & Κωδικό"}
                  </span>
                </button>

                {authMode === "reset" && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("login");
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="w-full text-center text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Επιστροφή στη σύνδεση
                  </button>
                )}
              </form>

              <div className="relative my-5 flex items-center">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 text-xs font-medium text-slate-400">ή</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                disabled={googleLoading || authLoading}
                onClick={handleGoogleSignIn}
                className="inline-flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
              >
                {googleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <LogIn className="h-4 w-4 text-blue-800" />
                )}
                <span>
                  {googleLoading ? "Γίνεται σύνδεση..." : "Συνέχεια με Λογαριασμό Google"}
                </span>
              </button>
            </div>
          ) : !user.emailVerified ? (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="text-xs font-medium text-slate-500">Νέος λογαριασμός</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Αλλαγή Λογαριασμού</span>
                </button>
              </div>

              <div className="mt-6">
                <div className="flex items-center gap-2 text-blue-800">
                  <Mail className="h-4 w-4" />
                  <span className="text-xs font-bold uppercase tracking-wider">
                    Επιβεβαίωση Email
                  </span>
                </div>
                <h2 className="mt-2 font-display text-xl font-bold text-slate-900">
                  Επιβεβαιώστε τη διεύθυνση email σας
                </h2>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                  Στείλαμε σύνδεσμο επιβεβαίωσης στο <strong>{user.email}</strong>. Ανοίξτε το email (ελέγξτε και τα Ανεπιθύμητα), πατήστε τον σύνδεσμο και στη συνέχεια επιλέξτε «Επιβεβαίωσα το Email».
                </p>

                {errorMsg && (
                  <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                    {errorMsg}
                  </div>
                )}

                {infoMsg && (
                  <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
                    {infoMsg}
                  </div>
                )}

                <div className="mt-5 flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    disabled={verifyingEmail}
                    onClick={handleCheckEmailVerified}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                  >
                    {verifyingEmail ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>Επιβεβαίωσα το Email — Συνέχεια</span>
                  </button>
                  <button
                    type="button"
                    disabled={verifyingEmail}
                    onClick={handleResendVerification}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Επαναποστολή</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="text-xs font-medium text-slate-500">Συνδεδεμένος λογαριασμός</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900">
                    {user.displayName || user.email}
                  </div>
                  <div className="text-xs text-slate-500">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Αλλαγή Λογαριασμού</span>
                </button>
              </div>

              {blockReason && (
                <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-xs font-bold text-amber-900">{blockReason.title}</div>
                      <p className="mt-1 text-xs text-amber-800 leading-relaxed">
                        {blockReason.detail}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <form onSubmit={handleActivate} className="mt-6">
                <div className="flex items-center gap-2 text-blue-800">
                  <KeyRound className="h-4 w-4" />
                  <span className="text-xs font-bold uppercase tracking-wider">
                    Βήμα 2 από 2 · Ενεργοποίηση Serial Number
                  </span>
                </div>
                <h2 className="mt-2 font-display text-xl font-bold text-slate-900">
                  Εισάγετε το Serial Number της άδειάς σας
                </h2>
                <p className="mt-1.5 text-xs text-slate-600">
                  Πληκτρολογήστε ή επικολλήστε τον κωδικό ενεργοποίησης (μορφή: ERGON-XXXX-XXXX-XXXX).
                </p>

                <div className="mt-4 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Ονοματεπώνυμο / Επωνυμία
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={step2Name}
                      onChange={(e) => setStep2Name(e.target.value)}
                      placeholder="π.χ. Κωνσταντίνος Παπαδόπουλος"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="serial-number-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Serial Number
                    </label>
                    <input
                      id="serial-number-input"
                      type="text"
                      value={serialInput}
                      onChange={(e) => handleSerialChange(e.target.value)}
                      placeholder="ERGON-XXXX-XXXX-XXXX"
                      autoComplete="off"
                      required
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 font-mono text-sm font-semibold tracking-wider text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={activating || serialInput.trim().length < 10}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-900 disabled:opacity-60"
                >
                  {activating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <KeyRound className="h-4 w-4" />
                  )}
                  <span>{activating ? "Γίνεται ενεργοποίηση..." : "Ενεργοποίηση Αδείας"}</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

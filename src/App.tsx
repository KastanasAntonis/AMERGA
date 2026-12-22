import React, { useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import {
  LayoutDashboard,
  BookOpen,
  Ruler,
  FileSpreadsheet,
  FileText,
  ShieldCheck,
  CalendarClock,
  Settings,
  KeyRound,
  LogOut,
  Loader2,
  Plus,
  Menu,
  X,
  RefreshCw,
  Compass,
  FolderOpen,
  FolderCheck,
  Download,
} from "lucide-react";
import type {
  ActiveTab,
  BoqItem,
  LibraryArticle,
  LicenseRecord,
  OrganizationSettings as OrgSettingsType,
  PublicWorkProject,
  UserProfileRecord,
} from "./types/publicWorks";
import { DEFAULT_ORGANIZATION, SEED_PROJECTS } from "./data/seedProjects";
import { BUILT_IN_SEED_IDS, SEED_LIBRARY_ARTICLES } from "./data/seedLibrary";
import { ProjectsOverview } from "./components/ProjectsOverview";
import { PriceLibraries } from "./components/PriceLibraries";
import { CadTakeoffPanel } from "./components/CadTakeoffPanel";
import { TakeoffsAndBudgets } from "./components/TakeoffsAndBudgets";
import { NewProjectModal } from "./components/NewProjectModal";
import { BillingAndBoq } from "./components/BillingAndBoq";
import { DocumentGenerator } from "./components/DocumentGenerator";
import { TenderAnalyzer } from "./components/TenderAnalyzer";
import { ScheduleTracker } from "./components/ScheduleTracker";
import { OrganizationSettings } from "./components/OrganizationSettings";
import { AuthLicenseGate } from "./components/AuthLicenseGate";
import { AdminLicensesPanel } from "./components/AdminLicensesPanel";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { usePWAInstall } from "./hooks/usePWAInstall";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import { auth } from "./firebase";
import {
  clearOfflineAccessSnapshot,
  getOrCreateDeviceId,
  resolveUserAccessWithOfflineFallback,
  saveOfflineAccessSnapshot,
  type LicenseAccessResult,
} from "./utils/licensing";
import { getOrderedProjectCategories, orderBoqItemsByCategories } from "./utils/calculations";
import {
  clearStoredWorkspaceDirectory,
  deleteCadWorkspaceFromDb,
  downloadProjectBundleFallback,
  getStoredWorkspaceDirectory,
  pickAndSaveWorkspaceDirectory,
  saveProjectToWorkspaceFolder,
  supportsDirectoryPicker,
  type SavedCadWorkspace,
} from "./utils/projectFolderStorage";

const STORAGE_PROJECTS_KEY = "ergon_public_works_projects_v1";
const STORAGE_ORG_KEY = "ergon_public_works_org_v1";
const STORAGE_LIBRARY_KEY = "ergon_public_works_library_v1";

type NavItem = { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> };

const STUDY_NAV_ITEMS: NavItem[] = [
  { id: "libraries", label: "Βιβλιοθήκες Άρθρων", icon: BookOpen },
  { id: "cad", label: "Σχεδιαστήριο", icon: Compass },
  { id: "takeoffs", label: "Προμετρήσεις & Προϋπ.", icon: Ruler },
  { id: "schedule", label: "Χρονοδιάγραμμα", icon: CalendarClock },
  { id: "documents", label: "Τεύχη & Εξαγωγή", icon: FileText },
];

const MONITORING_NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Επισκόπηση & Φάση", icon: LayoutDashboard },
  { id: "billing", label: "Λογαριασμοί & ΠΠΑ", icon: FileSpreadsheet },
  { id: "tender", label: "Έλεγχος Διακήρυξης", icon: ShieldCheck },
];

const SETTINGS_NAV_ITEM: NavItem = {
  id: "settings",
  label: "Ρυθμίσεις Φορέα",
  icon: Settings,
};

const ADMIN_NAV_ITEM: NavItem = {
  id: "admin",
  label: "Διαχείριση Αδειών",
  icon: KeyRound,
};

const ALL_NAV_ITEMS: NavItem[] = [
  ...STUDY_NAV_ITEMS,
  ...MONITORING_NAV_ITEMS,
  SETTINGS_NAV_ITEM,
  ADMIN_NAV_ITEM,
];

function loadSavedProjects(): PublicWorkProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_PROJECTS_KEY);
    if (!raw) return SEED_PROJECTS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : SEED_PROJECTS;
  } catch {
    return SEED_PROJECTS;
  }
}

function loadSavedOrg(): OrgSettingsType {
  try {
    const raw = localStorage.getItem(STORAGE_ORG_KEY);
    if (!raw) return DEFAULT_ORGANIZATION;
    return { ...DEFAULT_ORGANIZATION, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_ORGANIZATION;
  }
}

const STORAGE_SEED_PURGED_KEY = "ergon_purged_seed_library_v1";

function loadSavedLibrary(): LibraryArticle[] {
  try {
    const raw = localStorage.getItem(STORAGE_LIBRARY_KEY);
    if (!raw) return SEED_LIBRARY_ARTICLES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return SEED_LIBRARY_ARTICLES;
    const alreadyPurged = localStorage.getItem(STORAGE_SEED_PURGED_KEY) === "1";
    if (!alreadyPurged) {
      const cleaned = parsed.filter(
        (item: LibraryArticle) => !BUILT_IN_SEED_IDS.has(item.id)
      );
      localStorage.setItem(STORAGE_LIBRARY_KEY, JSON.stringify(cleaned));
      localStorage.setItem(STORAGE_SEED_PURGED_KEY, "1");
      return cleaned;
    }
    return parsed;
  } catch {
    return SEED_LIBRARY_ARTICLES;
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfileRecord | null>(null);
  const [accessResult, setAccessResult] = useState<LicenseAccessResult | null>(null);
  const [checkingLicense, setCheckingLicense] = useState(true);
  const [authError, setAuthError] = useState<Error | null>(null);
  const deviceId = useMemo(() => getOrCreateDeviceId(), []);

  const [projects, setProjects] = useState<PublicWorkProject[]>(loadSavedProjects);
  const [organization, setOrganization] = useState<OrgSettingsType>(loadSavedOrg);
  const [libraryArticles, setLibraryArticles] = useState<LibraryArticle[]>(loadSavedLibrary);
  const [activeProjectId, setActiveProjectId] = useState<string>(() => loadSavedProjects()[0]?.id || "");
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [workspaceFolderName, setWorkspaceFolderName] = useState<string | null>(null);
  const [folderStatusMsg, setFolderStatusMsg] = useState<string | null>(null);
  const [folderNeedsPerm, setFolderNeedsPerm] = useState<boolean>(false);
  const pwa = usePWAInstall();
  const isOnline = useOnlineStatus();

  if (authError) {
    throw authError;
  }

  const evaluateUserAccess = async (firebaseUser: User | null, silent = false) => {
    setAuthReady(true);
    setCurrentUser(firebaseUser);
    if (!firebaseUser) {
      setIsAdminUser(false);
      setUserProfile(null);
      setAccessResult(null);
      setCheckingLicense(false);
      return;
    }

    if (!firebaseUser.emailVerified) {
      setIsAdminUser(false);
      setUserProfile(null);
      setAccessResult(null);
      setCheckingLicense(false);
      return;
    }

    if (!silent) {
      setCheckingLicense(true);
    }
    try {
      const resolved = await resolveUserAccessWithOfflineFallback(firebaseUser, deviceId);
      setIsAdminUser(resolved.isAdminUser);
      setUserProfile(resolved.profile);
      setAccessResult(resolved.accessResult);
      setCheckingLicense(false);
    } catch (err) {
      setCheckingLicense(false);
      if (!silent) {
        setAuthError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (cancelled) return;
      await evaluateUserAccess(firebaseUser);
    });

    const handleOnlineReverify = () => {
      if (auth.currentUser) {
        void evaluateUserAccess(auth.currentUser, true);
      }
    };
    window.addEventListener("online", handleOnlineReverify);

    return () => {
      cancelled = true;
      unsubscribe();
      window.removeEventListener("online", handleOnlineReverify);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(projects));
    } catch {
      // Ignore storage quota errors
    }
  }, [projects]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ORG_KEY, JSON.stringify(organization));
    } catch {
      // Ignore storage quota errors
    }
  }, [organization]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LIBRARY_KEY, JSON.stringify(libraryArticles));
    } catch {
      // Ignore storage quota errors
    }
  }, [libraryArticles]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  const handleSelectProject = (id: string, navigateTo?: ActiveTab) => {
    setActiveProjectId(id);
    if (navigateTo) {
      setActiveTab(navigateTo);
    }
  };

  // Load remembered working folder handle name from IndexedDB on startup
  useEffect(() => {
    void (async () => {
      const stored = await getStoredWorkspaceDirectory();
      if (stored) {
        setWorkspaceFolderName(stored.name);
      }
    })();
  }, []);

  const showTempFolderMsg = (msg: string) => {
    setFolderStatusMsg(msg);
    window.setTimeout(() => {
      setFolderStatusMsg((prev) => (prev === msg ? null : prev));
    }, 5500);
  };

  const handleSelectWorkspaceFolder = async () => {
    if (!supportsDirectoryPicker()) {
      if (activeProject) {
        await downloadProjectBundleFallback(activeProject);
        showTempFolderMsg(
          "Στην προεπισκόπηση δεν επιτρέπεται επιλογή τοπικού φακέλου από τον browser — κατέβηκε αντίγραφο του έργου (.amerga.json). Στο amerga.gr λειτουργεί κανονικά!"
        );
      } else {
        showTempFolderMsg(
          "Η επιλογή τοπικού φακέλου λειτουργεί απευθείας στο amerga.gr (όχι μέσα στο παράθυρο προεπισκόπησης)."
        );
      }
      return;
    }
    try {
      const picked = await pickAndSaveWorkspaceDirectory();
      setWorkspaceFolderName(picked.name);
      setFolderNeedsPerm(false);
      if (activeProject) {
        const res = await saveProjectToWorkspaceFolder(activeProject, undefined, {
          requestPermission: true,
          overrideHandle: picked.handle,
        });
        if (res.saved) {
          showTempFolderMsg(`Ορίστηκε ο φάκελος «${picked.name}» και δημιουργήθηκε φάκελος έργου.`);
        } else if (res.error) {
          showTempFolderMsg(`Σφάλμα εγγραφής φακέλου: ${res.error}`);
        }
      } else {
        showTempFolderMsg(`Ορίστηκε ο φάκελος εργασίας «${picked.name}».`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (activeProject && err instanceof DOMException && err.name === "SecurityError") {
        await downloadProjectBundleFallback(activeProject);
        showTempFolderMsg(
          "Στην προεπισκόπηση δεν επιτρέπεται επιλογή τοπικού φακέλου — κατέβηκε αντίγραφο του έργου (.amerga.json). Στο amerga.gr λειτουργεί κανονικά!"
        );
        return;
      }
      showTempFolderMsg(
        err instanceof Error
          ? err.message
          : "Δεν επιτράπηκε η πρόσβαση σε τοπικό φάκελο."
      );
    }
  };

  const handleClearWorkspaceFolder = async () => {
    await clearStoredWorkspaceDirectory();
    setWorkspaceFolderName(null);
    setFolderNeedsPerm(false);
    showTempFolderMsg("Αποσυνδέθηκε ο τοπικός φάκελος εργασίας.");
  };

  const syncProjectToFolder = async (
    proj: PublicWorkProject,
    cadState?: SavedCadWorkspace,
    options?: { requestPermission?: boolean; announce?: boolean }
  ) => {
    const res = await saveProjectToWorkspaceFolder(proj, cadState, {
      requestPermission: options?.requestPermission,
    });
    if (res.saved) {
      setFolderNeedsPerm(false);
      if (options?.announce) {
        showTempFolderMsg(`Αποθηκεύτηκε στον φάκελο ${res.folderName}`);
      }
    } else if (res.needsPermission) {
      setFolderNeedsPerm(true);
    }
  };

  const folderSyncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (folderSyncTimerRef.current) {
        window.clearTimeout(folderSyncTimerRef.current);
      }
    };
  }, []);

  const handleUpdateProject = (updated: PublicWorkProject) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    if (workspaceFolderName) {
      if (folderSyncTimerRef.current) {
        window.clearTimeout(folderSyncTimerRef.current);
      }
      folderSyncTimerRef.current = window.setTimeout(() => {
        void syncProjectToFolder(updated);
      }, 450);
    }
  };

  const handleCreateProject = (newProject: PublicWorkProject) => {
    setProjects((prev) => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    if (workspaceFolderName) {
      void syncProjectToFolder(newProject, undefined, { requestPermission: true, announce: true });
    } else {
      showTempFolderMsg("Δημιουργήθηκε το έργο! Πατήστε «Φάκελος Έργων» επάνω για αυτόματη αποθήκευση στον υπολογιστή.");
    }
    // If created in Study phase, open Libraries so user immediately builds budget with their libraries
    setActiveTab(newProject.phase === "Μελέτη & Τεύχη" ? "libraries" : "billing");
  };

  const handleDeleteProject = (id: string) => {
    void deleteCadWorkspaceFromDb(id);
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (activeProjectId === id && next[0]) {
        setActiveProjectId(next[0].id);
      }
      return next;
    });
  };

  const handleResetSampleData = () => {
    setProjects(SEED_PROJECTS);
    setOrganization(DEFAULT_ORGANIZATION);
    setLibraryArticles(SEED_LIBRARY_ARTICLES);
    setActiveProjectId(SEED_PROJECTS[0].id);
  };

  const handleAddArticlesToProject = (items: BoqItem[]) => {
    if (!activeProject) return;
    const mergedCategories = Array.from(
      new Set([
        ...getOrderedProjectCategories(activeProject),
        ...items.map((i) => (i.workCategory || "").trim()).filter(Boolean),
      ])
    );
    const nextBoq = orderBoqItemsByCategories(
      [...activeProject.boqItems, ...items],
      mergedCategories
    );
    handleUpdateProject({
      ...activeProject,
      workCategories: mergedCategories,
      boqItems: nextBoq,
    });
  };

  const handleLicenseActivated = (license: LicenseRecord) => {
    const nextAccess: LicenseAccessResult = { valid: true, reason: "licensed", license };
    setAccessResult(nextAccess);
    const nextProfile = userProfile
      ? { ...userProfile, activeLicenseCode: license.code }
      : null;
    setUserProfile(nextProfile);
    if (currentUser && nextProfile) {
      saveOfflineAccessSnapshot({
        uid: currentUser.uid,
        deviceId,
        isAdminUser,
        profile: nextProfile,
        accessResult: nextAccess,
        cachedAtMs: Date.now(),
      });
    }
  };

  const handleRefreshAuthUser = async () => {
    await evaluateUserAccess(auth.currentUser);
  };

  const handleSignOutClick = async () => {
    if (currentUser) {
      clearOfflineAccessSnapshot(currentUser.uid);
    }
    await signOut(auth);
  };

  const handleManualUpdateCheck = async () => {
    const result = await pwa.checkForUpdates();
    if (result === "updated") {
      setUpdateMsg("Βρέθηκε νέα έκδοση! Πατήστε «Ενημέρωση».");
    } else if (result === "latest") {
      setUpdateMsg("Έχετε την τελευταία έκδοση.");
      window.setTimeout(() => setUpdateMsg(null), 3000);
    } else {
      setUpdateMsg("Απαιτείται internet για έλεγχο update.");
      window.setTimeout(() => setUpdateMsg(null), 3000);
    }
  };

  if (!authReady || checkingLicense) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
        <Loader2 className="h-7 w-7 animate-spin text-blue-800" />
        <p className="mt-3 text-sm font-medium text-slate-600">
          Έλεγχος λογαριασμού και άδειας χρήσης...
        </p>
      </div>
    );
  }

  if (!currentUser || !currentUser.emailVerified || !accessResult?.valid) {
    return (
      <AuthLicenseGate
        user={currentUser}
        userProfile={userProfile}
        deviceId={deviceId}
        accessResult={accessResult}
        onLicenseActivated={handleLicenseActivated}
        onRefreshAuthUser={handleRefreshAuthUser}
      />
    );
  }

  const orgNavItems = isAdminUser ? [SETTINGS_NAV_ITEM, ADMIN_NAV_ITEM] : [SETTINGS_NAV_ITEM];

  const currentNavLabel = ALL_NAV_ITEMS.find((n) => n.id === activeTab)?.label || "";
  const currentCategoryLabel = STUDY_NAV_ITEMS.some((i) => i.id === activeTab)
    ? "Μελέτη Έργου"
    : MONITORING_NAV_ITEMS.some((i) => i.id === activeTab)
      ? "Παρακολούθηση Έργου"
      : "Οργάνωση";

  const renderNavSection = (title: string, items: NavItem[], closeMobile?: () => void) => (
    <div className="space-y-1">
      <div className="px-3 pt-2 pb-1 text-[11px] font-bold tracking-wide text-slate-400">
        {title}
      </div>
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveTab(item.id);
              closeMobile?.();
            }}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              active
                ? "bg-blue-800 text-white"
                : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[260px] lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white no-print">
        <div className="flex h-16 flex-col justify-center border-b border-slate-200 px-6">
          <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 leading-none whitespace-nowrap shrink-0">
            AMERGA
          </span>
          <span className="mt-0.5 text-[10px] font-medium tracking-wide text-slate-400">
            AutoManageERGA
          </span>
        </div>

        <div className="border-b border-slate-200 p-4">
          <label className="block text-[11px] font-semibold text-slate-500">
            Ενεργό Δημόσιο Έργο
          </label>
          <select
            value={activeProject?.id || ""}
            onChange={(e) => setActiveProjectId(e.target.value)}
            className="mt-1.5 w-full truncate rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-900 focus:border-blue-800 focus:bg-white focus:outline-none"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto p-3">
          {renderNavSection("1. Μελέτη Έργου", STUDY_NAV_ITEMS)}
          {renderNavSection("2. Παρακολούθηση Έργου", MONITORING_NAV_ITEMS)}
          <div className="border-t border-slate-100 pt-2">
            {renderNavSection("Οργάνωση", orgNavItems)}
          </div>
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500 space-y-2">
          <div>
            <div className="font-semibold text-slate-800 truncate">{organization.name}</div>
            <div className="mt-0.5 truncate">{currentUser.email}</div>
            <div className="mt-0.5 text-[11px] text-slate-400 font-mono truncate">
              {isAdminUser
                ? "Ρόλος: Διαχειριστής"
                : accessResult.license?.code
                  ? `Άδεια: ${accessResult.license.code}`
                  : ""}
            </div>
          </div>

          <PWAInstallButton
            isInstallable={pwa.isInstallable}
            isInstalled={pwa.isInstalled}
            isIOS={pwa.isIOS}
            onInstall={pwa.install}
          />

          {isOnline && (
            <button
              type="button"
              disabled={pwa.checkingUpdate}
              onClick={() => void handleManualUpdateCheck()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-60"
            >
              <RefreshCw className={`h-3 w-3 ${pwa.checkingUpdate ? "animate-spin" : ""}`} />
              <span>Έλεγχος Ενημέρωσης</span>
            </button>
          )}
          {updateMsg && (
            <div className="text-center text-[11px] font-medium text-blue-800">{updateMsg}</div>
          )}

          <button
            type="button"
            onClick={() => void handleSignOutClick()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Αποσύνδεση</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col bg-white border-r border-slate-200">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <div>
                <div className="font-display text-lg font-extrabold tracking-tight text-slate-900 leading-none">
                  AMERGA
                </div>
                <div className="mt-0.5 text-[10px] font-medium tracking-wide text-slate-400">
                  AutoManageERGA
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="border-b border-slate-200 p-4">
              <label className="block text-[11px] font-semibold text-slate-500">
                Ενεργό Δημόσιο Έργο
              </label>
              <select
                value={activeProject?.id || ""}
                onChange={(e) => setActiveProjectId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-900"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
            <nav className="flex-1 space-y-4 overflow-y-auto p-3">
              {renderNavSection("1. Μελέτη Έργου", STUDY_NAV_ITEMS, () => setMobileMenuOpen(false))}
              {renderNavSection("2. Παρακολούθηση Έργου", MONITORING_NAV_ITEMS, () => setMobileMenuOpen(false))}
              <div className="border-t border-slate-100 pt-2">
                {renderNavSection("Οργάνωση", orgNavItems, () => setMobileMenuOpen(false))}
              </div>
            </nav>
            <div className="border-t border-slate-200 p-4 text-xs text-slate-500 space-y-2">
              <div className="truncate font-semibold text-slate-800">{currentUser.email}</div>
              <PWAInstallButton
                isInstallable={pwa.isInstallable}
                isInstalled={pwa.isInstalled}
                isIOS={pwa.isIOS}
                onInstall={pwa.install}
              />
              <button
                type="button"
                onClick={() => void handleSignOutClick()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Αποσύνδεση</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract (Breadcrumb + Primary CTA) */}
        <header className="flex h-16 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 sm:px-8 no-print">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Άνοιγμα μενού"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm text-slate-500">
              <span className="hidden sm:inline whitespace-nowrap">{currentCategoryLabel}</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-medium text-slate-700 max-w-[180px] sm:max-w-[300px]">
                {activeProject?.title}
              </span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 whitespace-nowrap">
                {currentNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSelectWorkspaceFolder()}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                workspaceFolderName
                  ? folderNeedsPerm
                    ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    : "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
              title={
                workspaceFolderName
                  ? `Φάκελος εργασίας: ${workspaceFolderName}. Κάθε νέο έργο και DXF αποθηκεύεται αυτόματα σε δικό του υποφάκελο.`
                  : "Επιλέξτε φάκελο στον υπολογιστή σας ώστε κάθε νέο έργο να φτιάχνει αυτόματα τον δικό του φάκελο"
              }
            >
              {workspaceFolderName ? (
                <FolderCheck className="h-3.5 w-3.5" />
              ) : (
                <FolderOpen className="h-3.5 w-3.5 text-slate-500" />
              )}
              <span className="hidden md:inline max-w-[140px] truncate">
                {workspaceFolderName ? workspaceFolderName : "Φάκελος Έργων"}
              </span>
            </button>
            {activeProject && (
              <button
                type="button"
                onClick={() => {
                  if (workspaceFolderName) {
                    void syncProjectToFolder(activeProject, undefined, {
                      requestPermission: true,
                      announce: true,
                    });
                  } else {
                    void downloadProjectBundleFallback(activeProject).then(() =>
                      showTempFolderMsg("Κατέβηκε πλήρες αντίγραφο του έργου (.amerga.json).")
                    );
                  }
                }}
                className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                title={
                  workspaceFolderName
                    ? "Άμεση αποθήκευση ενεργού έργου & DXF στον φάκελο"
                    : "Λήψη αντιγράφου έργου & σχεδίου DXF"
                }
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            {workspaceFolderName && (
              <button
                type="button"
                onClick={() => void handleClearWorkspaceFolder()}
                className="hidden lg:inline-flex rounded-lg border border-slate-200 bg-white p-2 text-slate-400 hover:text-red-600"
                title="Αποσύνδεση τοπικού φακέλου"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsNewModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-900 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Νέο Έργο</span>
            </button>
          </div>
        </header>

        {folderStatusMsg && (
          <div className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs font-semibold text-emerald-900 no-print">
            <span>{folderStatusMsg}</span>
            <button
              type="button"
              onClick={() => setFolderStatusMsg(null)}
              className="text-emerald-700 hover:text-emerald-950"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Viewport */}
        <main
          className={
            activeTab === "cad"
              ? "w-full flex-1 p-2 sm:p-3"
              : "mx-auto w-full max-w-[1280px] flex-1 p-4 sm:p-8"
          }
        >
          {activeTab === "overview" && (
            <ProjectsOverview
              projects={projects}
              activeProjectId={activeProject?.id || ""}
              onSelectProject={handleSelectProject}
              onUpdateProject={handleUpdateProject}
              onOpenNewProject={() => setIsNewModalOpen(true)}
              onDeleteProject={handleDeleteProject}
            />
          )}

          {activeTab === "libraries" && activeProject && (
            <PriceLibraries
              articles={libraryArticles}
              activeProject={activeProject}
              onUpdateArticles={setLibraryArticles}
              onAddArticlesToProject={handleAddArticlesToProject}
              onNavigateToTakeoffs={() => setActiveTab("takeoffs")}
            />
          )}

          {activeTab === "cad" && activeProject && (
            <CadTakeoffPanel
              project={activeProject}
              libraryArticles={libraryArticles}
              onUpdateProject={handleUpdateProject}
              onNavigateToTakeoffs={() => setActiveTab("takeoffs")}
              onCadWorkspaceSaved={(cadState) => {
                if (workspaceFolderName) {
                  void syncProjectToFolder(activeProject, cadState);
                }
              }}
            />
          )}

          {activeTab === "takeoffs" && activeProject && (
            <TakeoffsAndBudgets
              project={activeProject}
              libraryArticles={libraryArticles}
              onUpdateProject={handleUpdateProject}
              onNavigateToLibraries={() => setActiveTab("libraries")}
            />
          )}

          {activeTab === "billing" && activeProject && (
            <BillingAndBoq
              project={activeProject}
              onUpdateProject={handleUpdateProject}
            />
          )}

          {activeTab === "documents" && activeProject && (
            <DocumentGenerator
              project={activeProject}
              organization={organization}
              onUpdateProject={handleUpdateProject}
            />
          )}

          {activeTab === "tender" && <TenderAnalyzer />}

          {activeTab === "schedule" && activeProject && (
            <ScheduleTracker
              project={activeProject}
              onUpdateProject={handleUpdateProject}
            />
          )}

          {activeTab === "settings" && (
            <OrganizationSettings
              organization={organization}
              onUpdateOrganization={setOrganization}
              onResetSampleData={handleResetSampleData}
            />
          )}

          {activeTab === "admin" && isAdminUser && (
            <AdminLicensesPanel
              adminUid={currentUser.uid}
              adminEmail={currentUser.email || ""}
            />
          )}
        </main>
      </div>

      <NewProjectModal
        isOpen={isNewModalOpen}
        organization={organization}
        onClose={() => setIsNewModalOpen(false)}
        onCreate={handleCreateProject}
      />

      <OfflineIndicator
        updateAvailable={pwa.updateAvailable}
        onApplyUpdate={pwa.applyUpdate}
      />
    </div>
  );
}

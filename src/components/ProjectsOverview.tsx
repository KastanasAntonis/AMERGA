import React, { useMemo, useState } from "react";
import {
  Search,
  ArrowRight,
  Trash2,
  FileSpreadsheet,
  FileText,
  CalendarClock,
  Plus,
  Ruler,
} from "lucide-react";
import type { ActiveTab, ProjectPhase, ProjectStatus, PublicWorkProject } from "../types/publicWorks";
import { calculateProjectFinancials, formatEuro } from "../utils/calculations";

interface ProjectsOverviewProps {
  projects: PublicWorkProject[];
  activeProjectId: string;
  onSelectProject: (id: string, navigateTo?: ActiveTab) => void;
  onUpdateProject: (updated: PublicWorkProject) => void;
  onOpenNewProject: () => void;
  onDeleteProject: (id: string) => void;
}

const STATUS_FILTERS: Array<{ label: string; value: "ALL" | ProjectStatus }> = [
  { label: "Όλα τα Έργα", value: "ALL" },
  { label: "Ενεργό", value: "Ενεργό" },
  { label: "Αναμονή Υπογραφής", value: "Αναμονή Υπογραφής" },
  { label: "Σε Δημοπράτηση", value: "Σε Δημοπράτηση" },
  { label: "Ολοκληρωμένο", value: "Ολοκληρωμένο" },
];

const PHASE_OPTIONS: ProjectPhase[] = [
  "Μελέτη & Τεύχη",
  "Δημοπράτηση (ΕΣΗΔΗΣ)",
  "Ανάθεση / Υπογραφή",
  "Εκτέλεση Εργασιών",
  "Α.Π.Ε. / Επιμετρήσεις",
  "Προσωρινή / Οριστική Παραλαβή",
];

function inferDefaultPhase(project: PublicWorkProject): ProjectPhase {
  if (project.phase) return project.phase;
  switch (project.status) {
    case "Σε Δημοπράτηση":
      return "Δημοπράτηση (ΕΣΗΔΗΣ)";
    case "Αναμονή Υπογραφής":
      return "Ανάθεση / Υπογραφή";
    case "Ολοκληρωμένο":
      return "Προσωρινή / Οριστική Παραλαβή";
    default:
      return "Εκτέλεση Εργασιών";
  }
}

export const ProjectsOverview: React.FC<ProjectsOverviewProps> = ({
  projects,
  activeProjectId,
  onSelectProject,
  onUpdateProject,
  onOpenNewProject,
  onDeleteProject,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | ProjectStatus>("ALL");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const enriched = useMemo(() => {
    return projects.map((project) => {
      const nextMilestone =
        project.milestones.find((m) => m.status === "Εκπρόθεσμο") ||
        project.milestones.find((m) => m.status === "Σε Εξέλιξη") ||
        project.milestones.find((m) => m.status === "Εκκρεμεί") ||
        null;
      return {
        project,
        phase: inferDefaultPhase(project),
        financials: calculateProjectFinancials(project),
        nextMilestone,
      };
    });
  }, [projects]);

  const portfolioStats = useMemo(() => {
    let totalGrossContract = 0;
    let totalCertifiedNet = 0;
    let activeCount = 0;
    let overdueMilestones = 0;

    for (const { project, financials } of enriched) {
      totalGrossContract += financials.contractGross;
      totalCertifiedNet += financials.certifiedNet;
      if (project.status === "Ενεργό") activeCount += 1;
      overdueMilestones += project.milestones.filter((m) => m.status === "Εκπρόθεσμο").length;
    }

    return {
      totalGrossContract,
      totalCertifiedNet,
      activeCount,
      overdueMilestones,
    };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enriched.filter(({ project }) => {
      const matchesStatus = statusFilter === "ALL" || project.status === statusFilter;
      const matchesSearch =
        !q ||
        project.title.toLowerCase().includes(q) ||
        project.khmdisCode.toLowerCase().includes(q) ||
        (project.contractor || "").toLowerCase().includes(q) ||
        project.authority.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [enriched, searchQuery, statusFilter]);

  const phaseTextColor = (phase: ProjectPhase) => {
    switch (phase) {
      case "Μελέτη & Τεύχη":
        return "text-indigo-800";
      case "Δημοπράτηση (ΕΣΗΔΗΣ)":
        return "text-slate-700";
      case "Ανάθεση / Υπογραφή":
        return "text-amber-700";
      case "Εκτέλεση Εργασιών":
        return "text-emerald-700";
      case "Α.Π.Ε. / Επιμετρήσεις":
        return "text-blue-800";
      case "Προσωρινή / Οριστική Παραλαβή":
        return "text-slate-900";
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
            Επισκόπηση & Παρακολούθηση Φάσης Έργων
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Συνολική εικόνα για την Υπηρεσία: τρέχουσα φάση κάθε έργου (από Μελέτη έως Παραλαβή), οικονομική πρόοδος, λογαριασμοί ΠΠΑ και χρονοδιάγραμμα.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenNewProject}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-800 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-900 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Νέο Έργο / Μελέτη</span>
        </button>
      </div>

      {/* Portfolio KPI Strip */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Ενεργές Συμβάσεις</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {portfolioStats.activeCount} / {projects.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Συνολικά καταχωρημένα έργα</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Συμβατικό Αντικείμενο (με ΦΠΑ)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatEuro(portfolioStats.totalGrossContract)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Περιλαμβάνει απρόβλεπτα & ΦΠΑ</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Πιστοποιημένες Εργασίες (Καθαρό)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {formatEuro(portfolioStats.totalCertifiedNet)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Αθροιστικά προηγ. & παρόντων λογαριασμών</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Εκπρόθεσμα Ορόσημα</div>
          <div
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              portfolioStats.overdueMilestones > 0 ? "text-red-600" : "text-slate-900"
            }`}
          >
            {portfolioStats.overdueMilestones}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {portfolioStats.overdueMilestones > 0
              ? "Απαιτείται άμεση ενέργεια επίβλεψης"
              : "Όλες οι προθεσμίες εντός ορίων"}
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {STATUS_FILTERS.map((item) => {
            const active = statusFilter === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => setStatusFilter(item.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Αναζήτηση τίτλου, ΚΗΜΔΗΣ ή αναδόχου..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
          />
        </div>
      </div>

      {/* Projects Table with Phase & Progress */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">
              Δεν βρέθηκαν έργα με τα επιλεγμένα κριτήρια.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("ALL");
              }}
              className="mt-4 rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Εμφάνιση όλων των έργων
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3.5">Έργο & Επόμενο Ορόσημο</th>
                  <th className="px-4 py-3.5">Τρέχουσα Φάση Έργου</th>
                  <th className="px-4 py-3.5 text-right">Προϋπ/σμός Μελέτης</th>
                  <th className="px-4 py-3.5 w-36">Πρόοδος ΠΠΑ</th>
                  <th className="px-5 py-3.5 text-right">Μετάβαση</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map(({ project, phase, financials, nextMilestone }) => {
                  const isActive = project.id === activeProjectId;
                  return (
                    <tr
                      key={project.id}
                      onClick={() => onSelectProject(project.id)}
                      className={`cursor-pointer transition-colors ${
                        isActive ? "bg-blue-50/50" : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="px-5 py-4 align-top">
                        <div className="font-semibold text-slate-900">{project.title}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span>{project.contractor || "Χωρίς Ανάδοχο (Υπό Μελέτη)"}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{project.khmdisCode || "Χωρίς ΚΗΜΔΗΣ"}</span>
                          <span aria-hidden="true">·</span>
                          <span>Λήξη {new Date(project.endDate).toLocaleDateString("el-GR")}</span>
                          {isActive && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-blue-800">Επιλεγμένο</span>
                            </>
                          )}
                        </div>
                        {nextMilestone && (
                          <div
                            className={`mt-1 text-xs ${
                              nextMilestone.status === "Εκπρόθεσμο"
                                ? "font-semibold text-red-700"
                                : "text-slate-600"
                            }`}
                          >
                            Επόμενο: {nextMilestone.title} (
                            {new Date(nextMilestone.dueDate).toLocaleDateString("el-GR")})
                          </div>
                        )}
                      </td>
                      <td
                        className="px-4 py-4 align-top whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          value={phase}
                          onChange={(e) =>
                            onUpdateProject({
                              ...project,
                              phase: e.target.value as ProjectPhase,
                            })
                          }
                          className={`rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold focus:border-blue-800 focus:outline-none ${phaseTextColor(
                            phase
                          )}`}
                        >
                          {PHASE_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                        <div className="mt-1 text-[11px] text-slate-500">
                          Τρέχων: {project.accountNumber}ος Λογαριασμός
                        </div>
                      </td>
                      <td className="px-4 py-4 text-right align-top font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        <div>{formatEuro(financials.studyTotalNet)}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Σύμβ.: {formatEuro(financials.afterDiscountContract)}
                        </div>
                      </td>
                      <td className="px-4 py-4 align-top">
                        <div className="flex items-center justify-between text-xs font-mono font-semibold text-slate-900 tabular-nums">
                          <span>{financials.certifiedPercent.toFixed(1)}%</span>
                        </div>
                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full bg-blue-800 transition-all"
                            style={{ width: `${Math.min(100, financials.certifiedPercent)}%` }}
                          />
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatEuro(financials.certifiedNet)}
                        </div>
                      </td>
                      <td
                        className="px-5 py-4 text-right align-top whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectProject(project.id, "takeoffs")}
                            title="Μελέτη: Προμετρήσεις & Προϋπολογισμός"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-800 hover:text-blue-800"
                          >
                            <Ruler className="h-3.5 w-3.5" />
                            <span>Μελέτη</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectProject(project.id, "billing")}
                            title="Παρακολούθηση: Λογαριασμός & ΠΠΑ"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-800 hover:text-blue-800"
                          >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            <span>ΠΠΑ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectProject(project.id, "documents")}
                            title="Τεύχη & Έγγραφα"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-800 hover:text-blue-800"
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectProject(project.id, "schedule")}
                            title="Χρονοδιάγραμμα"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-800 hover:text-blue-800"
                          >
                            <CalendarClock className="h-3.5 w-3.5" />
                          </button>
                          {projects.length > 1 &&
                            (confirmDeleteId === project.id ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteProject(project.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                              >
                                Διαγραφή
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(project.id)}
                                title="Διαγραφή έργου"
                                className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-red-200 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Active Project Monitoring Card (including Contractor Assignment) */}
      {(() => {
        const activeEntry = enriched.find((e) => e.project.id === activeProjectId);
        if (!activeEntry) return null;
        const activeProj = activeEntry.project;
        return (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  Παρακολούθηση Επιλεγμένου Έργου · Φάση:{" "}
                  <span className="font-semibold text-slate-900">{activeEntry.phase}</span>
                </div>
                <div className="mt-0.5 text-base font-semibold text-slate-900">
                  {activeProj.title}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectProject(activeProjectId, "libraries")}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-100 whitespace-nowrap"
                >
                  <span>Προσθήκη Άρθρων από Βιβλιοθήκη</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectProject(activeProjectId, "billing")}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 whitespace-nowrap"
                >
                  <span>Άνοιγμα {activeProj.accountNumber}ου Λογαριασμού</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Ανάδοχος Εταιρεία (Παρακολούθηση Σύμβασης)
                </label>
                <input
                  type="text"
                  value={activeProj.contractor}
                  onChange={(e) =>
                    onUpdateProject({ ...activeProj, contractor: e.target.value })
                  }
                  placeholder="π.χ. ΤΕΧΝΙΚΗ ΚΑΤΑΣΚΕΥΩΝ Α.Ε. (συμπληρώνεται μετά την ανάθεση)"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  ΑΦΜ Αναδόχου
                </label>
                <input
                  type="text"
                  value={activeProj.contractorAfm}
                  onChange={(e) =>
                    onUpdateProject({ ...activeProj, contractorAfm: e.target.value })
                  }
                  placeholder="9 ψηφία"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                />
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

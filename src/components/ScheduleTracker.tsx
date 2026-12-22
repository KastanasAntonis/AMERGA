import React, { useMemo, useRef, useState } from "react";
import {
  Plus,
  Trash2,
  CalendarCheck2,
  LayoutGrid,
  ListChecks,
  Sparkles,
  Download,
  Printer,
  RotateCcw,
} from "lucide-react";
import type {
  ArticleScheduleConfig,
  BoqItem,
  MilestoneStatus,
  ProjectMilestone,
  PublicWorkProject,
} from "../types/publicWorks";

interface ScheduleTrackerProps {
  project: PublicWorkProject;
  onUpdateProject: (updated: PublicWorkProject) => void;
}

const STATUS_OPTIONS: MilestoneStatus[] = [
  "Εκκρεμεί",
  "Σε Εξέλιξη",
  "Ολοκληρώθηκε",
  "Εκπρόθεσμο",
];

const GREEK_MONTHS = [
  "ΙΑΝΟΥΑΡΙΟΣ",
  "ΦΕΒΡΟΥΑΡΙΟΣ",
  "ΜΑΡΤΙΟΣ",
  "ΑΠΡΙΛΙΟΣ",
  "ΜΑΪΟΣ",
  "ΙΟΥΝΙΟΣ",
  "ΙΟΥΛΙΟΣ",
  "ΑΥΓΟΥΣΤΟΣ",
  "ΣΕΠΤΕΜΒΡΙΟΣ",
  "ΟΚΤΩΒΡΙΟΣ",
  "ΝΟΕΜΒΡΙΟΣ",
  "ΔΕΚΕΜΒΡΙΟΣ",
];

function buildDefaultArticleSchedule(project: PublicWorkProject): ArticleScheduleConfig {
  const count = Math.max(project.boqItems.length, 1);
  const startMonthIndex = (() => {
    const parsed = project.contractDate ? new Date(project.contractDate) : new Date();
    return Number.isNaN(parsed.getTime()) ? new Date().getMonth() : parsed.getMonth();
  })();
  const totalCols = Math.max(30, Math.min(45, count * 3 + 7));
  const prepCells = Array.from({ length: Math.min(10, Math.floor(totalCols * 0.28)) }, (_, i) => i);
  const prepSecondaryCells = Array.from(
    { length: Math.min(20, Math.floor(totalCols * 0.55)) },
    (_, i) => i
  );
  const articleCells: Record<string, number[]> = {};
  const correctionCells: number[] = [];
  const paymentCells: number[] = [];

  const cycleLen = Math.max(count, 4);
  project.boqItems.forEach((item, idx) => {
    const cells: number[] = [];
    for (let c = idx; c < totalCols; c += cycleLen) {
      cells.push(c);
    }
    articleCells[item.id] = cells;
  });

  // Periodic inspection (red) and payment (green) blocks matching reference pattern
  for (let start = cycleLen; start < totalCols; start += cycleLen + 3) {
    for (let k = 0; k < 3 && start + k < totalCols; k++) {
      correctionCells.push(start + k);
    }
    for (let k = 4; k < 7 && start + k < totalCols; k++) {
      paymentCells.push(start + k);
    }
  }

  return {
    unit: "days",
    totalCols,
    startMonthIndex,
    startDay: 1,
    prepCells,
    prepSecondaryCells,
    articleCells,
    correctionCells,
    paymentCells,
  };
}

function getColumnHeaderInfo(cfg: ArticleScheduleConfig) {
  const cols = Array.from({ length: cfg.totalCols }, (_, i) => i);
  const groups: Array<{ label: string; span: number }> = [];
  const subLabels: string[] = [];

  const monthAt = (colIdx: number): string => {
    if (cfg.unit === "months") {
      return GREEK_MONTHS[(cfg.startMonthIndex + colIdx) % 12];
    }
    if (cfg.unit === "weeks") {
      return GREEK_MONTHS[(cfg.startMonthIndex + Math.floor(colIdx / 4)) % 12];
    }
    const dayOffset = Math.max(1, cfg.startDay) - 1 + colIdx;
    return GREEK_MONTHS[(cfg.startMonthIndex + Math.floor(dayOffset / 30)) % 12];
  };

  for (const c of cols) {
    const m = monthAt(c);
    if (groups.length > 0 && groups[groups.length - 1].label === m) {
      groups[groups.length - 1].span += 1;
    } else {
      groups.push({ label: m, span: 1 });
    }
    if (cfg.unit === "days") {
      subLabels.push(String(((Math.max(1, cfg.startDay) - 1 + c) % 30) + 1));
    } else if (cfg.unit === "weeks") {
      subLabels.push(`Ε${c + 1}`);
    } else {
      subLabels.push(`Μ${c + 1}`);
    }
  }

  return { cols, groups, subLabels };
}

function csvCell(v: string): string {
  if (/[;"\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

type MatrixRowKey =
  | { kind: "prep" }
  | { kind: "prep2" }
  | { kind: "article"; id: string }
  | { kind: "correction" }
  | { kind: "payment" };

export const ScheduleTracker: React.FC<ScheduleTrackerProps> = ({ project, onUpdateProject }) => {
  const defaultView =
    project.phase === "Μελέτη & Τεύχη" || project.boqItems.length > 0 ? "matrix" : "milestones";
  const [viewMode, setViewMode] = useState<"matrix" | "milestones">(defaultView);

  // Milestones state
  const [title, setTitle] = useState("");
  const [articleRef, setArticleRef] = useState("Άρθρο 152 Ν. 4412/2016");
  const [dueDate, setDueDate] = useState(new Date().toISOString().split("T")[0]);
  const [notes, setNotes] = useState("");

  // Drag-painting state for the article matrix
  const dragPaintRef = useRef<{
    active: boolean;
    rowKey: MatrixRowKey | null;
    paintValue: boolean;
  }>({ active: false, rowKey: null, paintValue: true });

  const schedule: ArticleScheduleConfig = useMemo(
    () => project.articleSchedule || buildDefaultArticleSchedule(project),
    [project]
  );

  const { cols, groups, subLabels } = useMemo(() => getColumnHeaderInfo(schedule), [schedule]);

  const groupedArticles = useMemo(() => {
    const map = new Map<string, BoqItem[]>();
    for (const item of project.boqItems) {
      const cat = (item.workCategory || "").trim() || "ΑΡΘΡΑ ΕΡΓΑΣΙΩΝ";
      const list = map.get(cat) || [];
      list.push(item);
      map.set(cat, list);
    }
    return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
  }, [project.boqItems]);

  const commitSchedule = (next: ArticleScheduleConfig) => {
    onUpdateProject({ ...project, articleSchedule: next });
  };

  const getRowArray = (cfg: ArticleScheduleConfig, key: MatrixRowKey): number[] => {
    if (key.kind === "prep") return cfg.prepCells;
    if (key.kind === "prep2") return cfg.prepSecondaryCells;
    if (key.kind === "correction") return cfg.correctionCells;
    if (key.kind === "payment") return cfg.paymentCells;
    return cfg.articleCells[key.id] || [];
  };

  const setCellValue = (key: MatrixRowKey, colIdx: number, shouldFill: boolean) => {
    const current = new Set(getRowArray(schedule, key));
    if (shouldFill) current.add(colIdx);
    else current.delete(colIdx);
    const sorted = Array.from(current).sort((a, b) => a - b);

    if (key.kind === "prep") {
      commitSchedule({ ...schedule, prepCells: sorted });
    } else if (key.kind === "prep2") {
      commitSchedule({ ...schedule, prepSecondaryCells: sorted });
    } else if (key.kind === "correction") {
      commitSchedule({ ...schedule, correctionCells: sorted });
    } else if (key.kind === "payment") {
      commitSchedule({ ...schedule, paymentCells: sorted });
    } else {
      commitSchedule({
        ...schedule,
        articleCells: { ...schedule.articleCells, [key.id]: sorted },
      });
    }
  };

  const handleCellPointerDown = (key: MatrixRowKey, colIdx: number) => {
    const exists = getRowArray(schedule, key).includes(colIdx);
    const nextVal = !exists;
    dragPaintRef.current = { active: true, rowKey: key, paintValue: nextVal };
    setCellValue(key, colIdx, nextVal);
  };

  const handleCellPointerEnter = (key: MatrixRowKey, colIdx: number) => {
    const st = dragPaintRef.current;
    if (!st.active || !st.rowKey) return;
    const sameRow =
      st.rowKey.kind === key.kind &&
      (st.rowKey.kind !== "article" || (key.kind === "article" && st.rowKey.id === key.id));
    if (!sameRow) return;
    setCellValue(key, colIdx, st.paintValue);
  };

  const handlePointerUp = () => {
    dragPaintRef.current = { active: false, rowKey: null, paintValue: true };
  };

  const handleAutoDistribute = () => {
    commitSchedule(buildDefaultArticleSchedule(project));
  };

  const handleClearMatrix = () => {
    commitSchedule({
      ...schedule,
      prepCells: [],
      prepSecondaryCells: [],
      articleCells: {},
      correctionCells: [],
      paymentCells: [],
    });
  };

  const handleExportMatrixCsv = () => {
    const monthRow: string[] = [];
    groups.forEach((g) => {
      for (let i = 0; i < g.span; i++) monthRow.push(g.label);
    });
    const rows: string[] = [
      ["Κατηγορία", "Κωδικός", "Άρθρο / Εργασία", ...monthRow].map(csvCell).join(";"),
      ["", "", "", ...subLabels].map(csvCell).join(";"),
    ];
    const addRow = (group: string, code: string, label: string, activeArr: number[]) => {
      const s = new Set(activeArr);
      rows.push([group, code, label, ...cols.map((c) => (s.has(c) ? "■" : ""))].map(csvCell).join(";"));
    };
    addRow("ΠΡΟΕΤΟΙΜΑΣΙΑ", "Π1", "ΜΕΛΕΤΗ / ΠΡΟΕΤ.", schedule.prepCells);
    addRow("ΠΡΟΕΤΟΙΜΑΣΙΑ", "Π2", "ΑΔΕΙΟΔΟΤΗΣΕΙΣ", schedule.prepSecondaryCells);
    project.boqItems.forEach((item) => {
      addRow(
        item.workCategory || "ΑΡΘΡΑ",
        item.code,
        item.description,
        schedule.articleCells[item.id] || []
      );
    });
    addRow("ΕΛΕΓΧΟΣ", "Δ1", "ΔΙΟΡΘΩΣΕΙΣ - ΟΛΟΙ", schedule.correctionCells);
    addRow("ΟΙΚΟΝΟΜΙΚΑ", "ΠΛ", "ΠΛΗΡΩΜΕΣ", schedule.paymentCells);

    const blob = new Blob(["\uFEFF" + rows.join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Χρονοδιάγραμμα_Άρθρων_${project.title.slice(0, 30).replace(/\s+/g, "_")}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Milestones handlers
  const updateMilestoneStatus = (id: string, status: MilestoneStatus) => {
    onUpdateProject({
      ...project,
      milestones: project.milestones.map((m) => (m.id === id ? { ...m, status } : m)),
    });
  };

  const deleteMilestone = (id: string) => {
    onUpdateProject({
      ...project,
      milestones: project.milestones.filter((m) => m.id !== id),
    });
  };

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const item: ProjectMilestone = {
      id: `ms-${Date.now()}`,
      title: title.trim(),
      articleRef: articleRef.trim(),
      dueDate,
      status: "Εκκρεμεί",
      notes: notes.trim(),
    };
    const sorted = [...project.milestones, item].sort((a, b) =>
      a.dueDate.localeCompare(b.dueDate)
    );
    onUpdateProject({ ...project, milestones: sorted });
    setTitle("");
    setNotes("");
  };

  const handleGenerateStandardMilestones = () => {
    const start = new Date(project.contractDate);
    const addDays = (days: number) => {
      const d = new Date(start);
      d.setDate(d.getDate() + days);
      return d.toISOString().split("T")[0];
    };

    const generated: ProjectMilestone[] = [
      {
        id: `ms-auto-${Date.now()}-1`,
        title: "Υποβολή Χρονοδιαγράμματος (εντός 15 ημερών)",
        articleRef: "Άρθρο 145 Ν. 4412/2016",
        dueDate: addDays(15),
        status: "Ολοκληρώθηκε",
        notes: "Αυτόματα παραγόμενο ορόσημο από ημερομηνία σύμβασης.",
      },
      {
        id: `ms-auto-${Date.now()}-2`,
        title: "Ενδιάμεσος Έλεγχος 50% Φυσικού Αντικειμένου",
        articleRef: "Άρθρο 146 Ν. 4412/2016",
        dueDate: addDays(Math.round(project.durationDays * 0.5)),
        status: "Σε Εξέλιξη",
        notes: "Έλεγχος τήρησης τμηματικών προθεσμιών.",
      },
      {
        id: `ms-auto-${Date.now()}-3`,
        title: "Συμβατική Περαίωση Εργασιών",
        articleRef: "Άρθρο 168 Ν. 4412/2016",
        dueDate: project.endDate,
        status: "Εκκρεμεί",
        notes: `Λήξη προθεσμίας ${project.durationDays} ημερών.`,
      },
      {
        id: `ms-auto-${Date.now()}-4`,
        title: "Προσωρινή Παραλαβή Έργου (εντός 6 μηνών από περαίωση)",
        articleRef: "Άρθρο 170 Ν. 4412/2016",
        dueDate: addDays(project.durationDays + 180),
        status: "Εκκρεμεί",
        notes: "Σύσταση επιτροπής παραλαβής.",
      },
    ];

    onUpdateProject({ ...project, milestones: generated });
  };

  const getDaysDiff = (dateStr: string) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(dateStr);
    target.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  };

  const statusColor = (status: MilestoneStatus) => {
    switch (status) {
      case "Ολοκληρώθηκε":
        return "text-emerald-700";
      case "Σε Εξέλιξη":
        return "text-blue-800";
      case "Εκπρόθεσμο":
        return "text-red-700";
      default:
        return "text-amber-700";
    }
  };

  const prepSet = useMemo(() => new Set(schedule.prepCells), [schedule.prepCells]);
  const prep2Set = useMemo(() => new Set(schedule.prepSecondaryCells), [schedule.prepSecondaryCells]);
  const corrSet = useMemo(() => new Set(schedule.correctionCells), [schedule.correctionCells]);
  const paySet = useMemo(() => new Set(schedule.paymentCells), [schedule.paymentCells]);

  return (
    <div className="space-y-5" onMouseUp={handlePointerUp} onMouseLeave={handlePointerUp}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Χρονοδιάγραμμα Έργου & Μελέτης
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {project.title} · Διάγραμμα ανά άρθρο προϋπολογισμού και συμβατικά ορόσημα Ν. 4412/2016
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode("matrix")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              viewMode === "matrix"
                ? "bg-blue-800 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Πίνακας Άρθρων (Μελέτη)</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("milestones")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              viewMode === "milestones"
                ? "bg-blue-800 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" />
            <span>Ορόσημα Ν. 4412 ({project.milestones.length})</span>
          </button>
        </div>
      </div>

      {viewMode === "matrix" ? (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 no-print">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                <span>Μονάδα:</span>
                <select
                  value={schedule.unit}
                  onChange={(e) =>
                    commitSchedule({
                      ...schedule,
                      unit: e.target.value as ArticleScheduleConfig["unit"],
                    })
                  }
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-900"
                >
                  <option value="days">Ημέρες</option>
                  <option value="weeks">Εβδομάδες</option>
                  <option value="months">Μήνες</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                <span>Μήνας Έναρξης:</span>
                <select
                  value={schedule.startMonthIndex}
                  onChange={(e) =>
                    commitSchedule({
                      ...schedule,
                      startMonthIndex: Number(e.target.value),
                    })
                  }
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-900"
                >
                  {GREEK_MONTHS.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                <span>Στήλες:</span>
                <input
                  type="number"
                  min={6}
                  max={60}
                  value={schedule.totalCols}
                  onChange={(e) =>
                    commitSchedule({
                      ...schedule,
                      totalCols: Math.max(6, Math.min(60, Number(e.target.value) || 30)),
                    })
                  }
                  className="w-16 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-center font-mono text-xs font-semibold text-slate-900"
                />
              </label>

              {schedule.unit === "days" && (
                <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                  <span>Από ημ.:</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={schedule.startDay}
                    onChange={(e) =>
                      commitSchedule({
                        ...schedule,
                        startDay: Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-14 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-center font-mono text-xs font-semibold text-slate-900"
                  />
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAutoDistribute}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-900"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Αυτόματη Κατανομή Άρθρων</span>
              </button>
              <button
                type="button"
                onClick={handleClearMatrix}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Καθαρισμός</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Εκτύπωση</span>
              </button>
              <button
                type="button"
                onClick={handleExportMatrixCsv}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Excel (.csv)</span>
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-500 no-print">
            Κάντε <strong>κλικ</strong> ή <strong>σύρετε</strong> πάνω στα κελιά κάθε άρθρου για να σημειώσετε το χρονοδιάγραμμα. Αποθηκεύεται αυτόματα και στο αρχείο <code>τευχη/05_Χρονοδιάγραμμα_Άρθρων.csv</code> στον φάκελο του έργου.
          </p>

          {/* Excel-Style Greek Matrix Gantt Grid (modeled faithfully after reference image) */}
          <div className="overflow-x-auto rounded-lg border border-slate-700 bg-white shadow-sm print-full-width">
            <div className="px-4 py-2 text-center border-b-2 border-slate-800 bg-white">
              <span className="text-base font-extrabold tracking-wide text-slate-900">
                ΧΡΟΝΟΔΙΑΓΡΑΜΜΑ{" "}
              </span>
              <span className="text-base font-extrabold tracking-wide text-emerald-700">
                ΑΡΘΡΩΝ ΜΕΛΕΤΗΣ
              </span>
              <div className="text-[11px] font-medium text-slate-500">{project.title}</div>
            </div>

            <table className="w-full border-collapse select-none text-[11px]">
              <thead>
                <tr>
                  <th
                    rowSpan={2}
                    colSpan={2}
                    className="sticky left-0 z-20 min-w-[230px] border-b-2 border-r-2 border-slate-800 bg-slate-100 px-2 py-1 text-center font-bold text-slate-700"
                  >
                    ΚΑΤΗΓΟΡΙΑ / ΑΡΘΡΟ
                  </th>
                  {groups.map((g, idx) => (
                    <th
                      key={`${g.label}-${idx}`}
                      colSpan={g.span}
                      className="border-b border-r-2 border-slate-700 bg-slate-100 px-1 py-1 text-center text-[11px] font-extrabold tracking-wide text-slate-900"
                    >
                      {g.label}
                    </th>
                  ))}
                </tr>
                <tr>
                  {subLabels.map((lbl, cIdx) => (
                    <th
                      key={cIdx}
                      className="w-[26px] min-w-[26px] border-b-2 border-r border-slate-500 bg-slate-50 py-1 text-center font-mono text-[10px] font-bold text-slate-800"
                    >
                      {lbl}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {/* Top Preparation Rows (Peach + Amber matching reference!) */}
                <tr>
                  <td
                    rowSpan={2}
                    className="sticky left-0 z-10 w-[34px] border-b-2 border-r border-slate-600 bg-slate-100 p-0 text-center align-middle"
                  >
                    <span className="inline-block py-1 text-[9px] font-extrabold tracking-wider text-slate-800 [writing-mode:vertical-rl] rotate-180">
                      ΠΡΟΕΤ.
                    </span>
                  </td>
                  <td className="sticky left-[34px] z-10 border-b border-r-2 border-slate-700 bg-white px-2 py-1.5 font-extrabold text-[#b45309] whitespace-nowrap">
                    ΜΕΛΕΤΗ / ΠΡΟΕΤ.
                  </td>
                  {cols.map((c) => {
                    const active = prepSet.has(c);
                    return (
                      <td
                        key={c}
                        onMouseDown={() => handleCellPointerDown({ kind: "prep" }, c)}
                        onMouseEnter={() => handleCellPointerEnter({ kind: "prep" }, c)}
                        className={`h-[26px] cursor-pointer border-b border-r border-slate-300 transition-colors ${
                          active ? "bg-[#f5cba7]" : "bg-white hover:bg-orange-50"
                        }`}
                      />
                    );
                  })}
                </tr>
                <tr>
                  <td className="sticky left-[34px] z-10 border-b-2 border-r-2 border-slate-700 bg-white px-2 py-1.5 font-extrabold text-[#ca8a04] whitespace-nowrap">
                    ΑΔΕΙΟΔΟΤΗΣΕΙΣ
                  </td>
                  {cols.map((c) => {
                    const active = prep2Set.has(c);
                    return (
                      <td
                        key={c}
                        onMouseDown={() => handleCellPointerDown({ kind: "prep2" }, c)}
                        onMouseEnter={() => handleCellPointerEnter({ kind: "prep2" }, c)}
                        className={`h-[26px] cursor-pointer border-b-2 border-r border-slate-300 border-b-slate-700 transition-colors ${
                          active ? "bg-[#fde68a]" : "bg-white hover:bg-amber-50"
                        }`}
                      />
                    );
                  })}
                </tr>

                {/* BOQ Articles grouped by work category (Blue square blocks!) */}
                {project.boqItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={cols.length + 2}
                      className="border-b-2 border-slate-700 bg-slate-50 px-4 py-8 text-center text-xs text-slate-600"
                    >
                      Δεν υπάρχουν ακόμη άρθρα στον προϋπολογισμό. Προσθέστε άρθρα από τις «Βιβλιοθήκες Άρθρων» για να εμφανιστούν εδώ.
                    </td>
                  </tr>
                ) : (
                  groupedArticles.map((group) =>
                    group.items.map((item, iIdx) => {
                      const activeSet = new Set(schedule.articleCells[item.id] || []);
                      const isLastInGroup = iIdx === group.items.length - 1;
                      const shortDesc =
                        item.description.length > 28
                          ? `${item.description.slice(0, 28)}…`
                          : item.description;
                      return (
                        <tr key={item.id}>
                          {iIdx === 0 && (
                            <td
                              rowSpan={group.items.length}
                              className="sticky left-0 z-10 w-[34px] border-b-2 border-r border-slate-600 bg-slate-100 p-0 text-center align-middle"
                            >
                              <span
                                title={group.category}
                                className="inline-block max-h-[180px] overflow-hidden py-2 text-[9.5px] font-extrabold tracking-wide text-[#2f62a6] [writing-mode:vertical-rl] rotate-180"
                              >
                                {group.category.slice(0, 18)}
                              </span>
                            </td>
                          )}
                          <td
                            title={`${item.code} — ${item.description}`}
                            className={`sticky left-[34px] z-10 max-w-[220px] truncate border-r-2 border-slate-700 bg-white px-2 py-1 text-[11px] font-bold text-[#2f62a6] ${
                              isLastInGroup
                                ? "border-b-2 border-b-slate-700"
                                : "border-b border-b-slate-300"
                            }`}
                          >
                            <span className="font-mono text-[10px] text-slate-500 mr-1.5">
                              {item.code}
                            </span>
                            {shortDesc}
                          </td>
                          {cols.map((c) => {
                            const active = activeSet.has(c);
                            return (
                              <td
                                key={c}
                                onMouseDown={() =>
                                  handleCellPointerDown({ kind: "article", id: item.id }, c)
                                }
                                onMouseEnter={() =>
                                  handleCellPointerEnter({ kind: "article", id: item.id }, c)
                                }
                                className={`h-[26px] cursor-pointer border-r border-slate-300 transition-colors ${
                                  isLastInGroup
                                    ? "border-b-2 border-b-slate-700"
                                    : "border-b border-b-slate-300"
                                } ${active ? "bg-[#2f62a6]" : "bg-white hover:bg-blue-50"}`}
                              />
                            );
                          })}
                        </tr>
                      );
                    })
                  )
                )}

                {/* Bottom Red Row: ΔΙΟΡΘΩΣΕΙΣ / ΕΠΙΜΕΤΡΗΣΕΙΣ */}
                <tr>
                  <td
                    colSpan={2}
                    className="sticky left-0 z-10 border-b border-r-2 border-slate-700 bg-white px-2.5 py-1.5 text-center text-[11px] font-extrabold text-[#dc2626] whitespace-nowrap"
                  >
                    ΔΙΟΡΘΩΣΕΙΣ / ΕΠΙΜΕΤΡΗΣΕΙΣ
                  </td>
                  {cols.map((c) => {
                    const active = corrSet.has(c);
                    return (
                      <td
                        key={c}
                        onMouseDown={() => handleCellPointerDown({ kind: "correction" }, c)}
                        onMouseEnter={() => handleCellPointerEnter({ kind: "correction" }, c)}
                        className={`h-[26px] cursor-pointer border-b border-r border-slate-300 transition-colors ${
                          active ? "bg-[#dc2626]" : "bg-white hover:bg-red-50"
                        }`}
                      />
                    );
                  })}
                </tr>

                {/* Bottom Green Row: ΠΛΗΡΩΜΕΣ / ΛΟΓΑΡΙΑΣΜΟΙ */}
                <tr>
                  <td
                    colSpan={2}
                    className="sticky left-0 z-10 border-r-2 border-slate-700 bg-white px-2.5 py-1.5 text-center text-[11px] font-extrabold text-[#16a34a] whitespace-nowrap"
                  >
                    ΠΛΗΡΩΜΕΣ / ΛΟΓΑΡΙΑΣΜΟΙ
                  </td>
                  {cols.map((c) => {
                    const active = paySet.has(c);
                    return (
                      <td
                        key={c}
                        onMouseDown={() => handleCellPointerDown({ kind: "payment" }, c)}
                        onMouseEnter={() => handleCellPointerEnter({ kind: "payment" }, c)}
                        className={`h-[26px] cursor-pointer border-r border-slate-300 transition-colors ${
                          active ? "bg-[#4aa951]" : "bg-white hover:bg-emerald-50"
                        }`}
                      />
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>

          {/* Compact Color Legend */}
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded-sm border border-slate-400 bg-[#f5cba7]" />
              Μελέτη / Προετοιμασία
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded-sm border border-slate-400 bg-[#fde68a]" />
              Αδειοδοτήσεις / Οργάνωση
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded-sm border border-slate-400 bg-[#2f62a6]" />
              Εκτέλεση Άρθρου
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded-sm border border-slate-400 bg-[#dc2626]" />
              Διορθώσεις / Επιμετρήσεις
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 rounded-sm border border-slate-400 bg-[#4aa951]" />
              Πληρωμές / Λογαριασμοί
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleGenerateStandardMilestones}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <CalendarCheck2 className="h-4 w-4 text-blue-800" />
              <span>Αυτόματη Δημιουργία Οροσήμων Ν. 4412</span>
            </button>
          </div>

          {/* Add Milestone Form */}
          <form
            onSubmit={handleAddMilestone}
            className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-12"
          >
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-500">Ορόσημο / Ενέργεια</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="π.χ. Υποβολή 3ου Λογαριασμού"
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-500">Νομική Βάση</label>
              <input
                type="text"
                value={articleRef}
                onChange={(e) => setArticleRef(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-500">Καταληκτική Ημ/νία</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3 flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-xs font-medium text-slate-500">Σημείωση</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Προαιρετικά"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-md bg-blue-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-900 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Προσθήκη</span>
              </button>
            </div>
          </form>

          {/* Milestones Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="px-5 py-3.5">Προθεσμία</th>
                    <th className="px-4 py-3.5">Ορόσημο & Σημειώσεις</th>
                    <th className="px-4 py-3.5">Άρθρο Ν. 4412</th>
                    <th className="px-4 py-3.5 text-right">Υπόλοιπο Ημερών</th>
                    <th className="px-4 py-3.5">Κατάσταση</th>
                    <th className="px-4 py-3.5 w-12"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {project.milestones.map((m) => {
                    const diff = getDaysDiff(m.dueDate);
                    return (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                          {new Date(m.dueDate).toLocaleDateString("el-GR")}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-slate-900">{m.title}</div>
                          {m.notes && <div className="mt-0.5 text-xs text-slate-500">{m.notes}</div>}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                          {m.articleRef}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {m.status === "Ολοκληρώθηκε" ? (
                            <span className="text-slate-400">—</span>
                          ) : diff < 0 ? (
                            <span className="font-semibold text-red-700">
                              {Math.abs(diff)} ημέρες καθυστ.
                            </span>
                          ) : (
                            <span className="text-slate-800">{diff} ημέρες</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <select
                            value={m.status}
                            onChange={(e) =>
                              updateMilestoneStatus(m.id, e.target.value as MilestoneStatus)
                            }
                            className={`rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold focus:border-blue-800 focus:outline-none ${statusColor(
                              m.status
                            )}`}
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => deleteMilestone(m.id)}
                            className="p-1 text-slate-400 hover:text-red-600"
                            title="Διαγραφή οροσήμου"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useState } from "react";
import { Plus, Trash2, CalendarCheck2 } from "lucide-react";
import type { MilestoneStatus, ProjectMilestone, PublicWorkProject } from "../types/publicWorks";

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

export const ScheduleTracker: React.FC<ScheduleTrackerProps> = ({ project, onUpdateProject }) => {
  const [title, setTitle] = useState("");
  const [articleRef, setArticleRef] = useState("Άρθρο 152 Ν. 4412/2016");
  const [dueDate, setDueDate] = useState(new Date().toISOString().split("T")[0]);
  const [notes, setNotes] = useState("");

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Χρονοδιάγραμμα & Συμβατικές Προθεσμίες
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {project.title} · Έναρξη {new Date(project.contractDate).toLocaleDateString("el-GR")} · Λήξη{" "}
            {new Date(project.endDate).toLocaleDateString("el-GR")} ({project.durationDays} ημέρες)
          </p>
        </div>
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
                        onChange={(e) => updateMilestoneStatus(m.id, e.target.value as MilestoneStatus)}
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
  );
};

import React, { useState } from "react";
import { RotateCcw, Check } from "lucide-react";
import type { OrganizationSettings as OrgSettingsType } from "../types/publicWorks";

interface OrganizationSettingsProps {
  organization: OrgSettingsType;
  onUpdateOrganization: (org: OrgSettingsType) => void;
  onResetSampleData: () => void;
}

export const OrganizationSettings: React.FC<OrganizationSettingsProps> = ({
  organization,
  onUpdateOrganization,
  onResetSampleData,
}) => {
  const [savedToast, setSavedToast] = useState(false);

  const updateField = <K extends keyof OrgSettingsType>(field: K, value: OrgSettingsType[K]) => {
    onUpdateOrganization({ ...organization, [field]: value });
  };

  const handleSaveNotify = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Ρυθμίσεις Φορέα & Οδηγός Επέκτασης
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Προσαρμόστε τα στοιχεία της υπηρεσίας ή της εργοληπτικής σας εταιρείας — ενημερώνουν αυτόματα όλα τα έγγραφα και τους λογαριασμούς.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Organization Form */}
        <form
          onSubmit={handleSaveNotify}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7"
        >
          <h2 className="text-base font-bold text-slate-900">Στοιχεία Υπηρεσίας / Εταιρείας</h2>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Επωνυμία Φορέα ή Εταιρείας</label>
            <input
              type="text"
              value={organization.name}
              onChange={(e) => updateField("name", e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Τμήμα / Διεύθυνση</label>
              <input
                type="text"
                value={organization.department}
                onChange={(e) => updateField("department", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Α.Φ.Μ.</label>
              <input
                type="text"
                value={organization.afm}
                onChange={(e) => updateField("afm", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Ταχυδρομική Διεύθυνση</label>
            <input
              type="text"
              value={organization.address}
              onChange={(e) => updateField("address", e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Προϊστάμενος Υπηρεσίας</label>
              <input
                type="text"
                value={organization.departmentHead}
                onChange={(e) => updateField("departmentHead", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Προεπιλεγμένος Επιβλέπων</label>
              <input
                type="text"
                value={organization.defaultSupervisor}
                onChange={(e) => updateField("defaultSupervisor", e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Προεπ. ΦΠΑ (%)</label>
              <input
                type="number"
                value={organization.defaultVatPercent}
                onChange={(e) => updateField("defaultVatPercent", Number(e.target.value) || 24)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Γ.Ε. & Ο.Ε. (%)</label>
              <input
                type="number"
                value={organization.defaultGeoePercent}
                onChange={(e) => updateField("defaultGeoePercent", Number(e.target.value) || 18)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Κρατήσεις (%)</label>
              <input
                type="number"
                step="0.01"
                value={organization.defaultWithholdingPercent}
                onChange={(e) => updateField("defaultWithholdingPercent", Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onResetSampleData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Επαναφορά Αρχικών Δειγμάτων</span>
            </button>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900"
            >
              {savedToast && <Check className="h-3.5 w-3.5" />}
              <span>{savedToast ? "Αποθηκεύτηκε" : "Αποθήκευση Προεπιλογών"}</span>
            </button>
          </div>
        </form>

        {/* Collaboration Roadmap for Non-Coders */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <h2 className="text-base font-bold text-slate-900">
            Πώς συνεχίζουμε μαζί (χωρίς γνώσεις κώδικα)
          </h2>
          <p className="text-xs leading-relaxed text-slate-600">
            Όλα τα δεδομένα αποθηκεύονται αυτόματα στον περιηγητή σας ώστε να δουλεύετε αμέσως. Όταν θέλετε να εξελίξουμε την εφαρμογή, απλώς γράψτε μου στα ελληνικά ποιο από τα παρακάτω θέλετε να προσθέσουμε:
          </p>
          <ol className="space-y-3 text-xs leading-relaxed text-slate-700">
            <li className="border-b border-slate-100 pb-2.5">
              <span className="font-semibold text-slate-900">01. Κοινή Βάση Δεδομένων & Χρήστες:</span>{" "}
              Να συνδέονται πολλοί μηχανικοί με λογαριασμό (σύνδεση Google) και να βλέπουν τα ίδια έργα από κάθε υπολογιστή.
            </li>
            <li className="border-b border-slate-100 pb-2.5">
              <span className="font-semibold text-slate-900">02. Υπολογισμός Αναθεώρησης Τιμών:</span>{" "}
              Αυτόματος υπολογισμός συντελεστών αναθεώρησης ανά τρίμηνο σύμφωνα με τους πίνακες ΕΛΣΤΑΤ.
            </li>
            <li className="border-b border-slate-100 pb-2.5">
              <span className="font-semibold text-slate-900">03. Ανέβασμα PDF / Excel Προϋπολογισμών:</span>{" "}
              Άμεση ανάγνωση αρχείων .xlsx ή PDF διακηρύξεων χωρίς αντιγραφή-επικόλληση.
            </li>
            <li>
              <span className="font-semibold text-slate-900">04. Ημερολόγιο & Ειδοποιήσεις Προθεσμιών:</span>{" "}
              Συγχρονισμός με Google Calendar ή υπενθυμίσεις για λήξεις εγγυητικών και λογαριασμών.
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
};

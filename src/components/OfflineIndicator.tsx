import React from "react";
import { RefreshCw, WifiOff } from "lucide-react";
import { useOnlineStatus } from "../hooks/useOnlineStatus";

interface OfflineIndicatorProps {
  updateAvailable?: boolean;
  onApplyUpdate?: () => Promise<void>;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  updateAvailable = false,
  onApplyUpdate,
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline && !updateAvailable) {
    return null;
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 items-end no-print">
      {updateAvailable && onApplyUpdate && (
        <div className="flex items-center gap-3 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-xs text-slate-800 shadow-lg">
          <span className="font-semibold text-slate-900">
            Υπάρχει νέα έκδοση του AMERGA
          </span>
          <button
            type="button"
            onClick={() => void onApplyUpdate()}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-900"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Ενημέρωση</span>
          </button>
        </div>
      )}

      {!isOnline && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 shadow-md">
          <WifiOff className="h-3.5 w-3.5 text-amber-700 shrink-0" />
          <span>Λειτουργία Εκτός Σύνδεσης — Αποθήκευση τοπικά</span>
        </div>
      )}
    </div>
  );
};

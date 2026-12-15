import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Προέκυψε απρόσμενο σφάλμα εφαρμογής.",
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendlyDetail = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string };
      if (parsed?.error) {
        friendlyDetail = parsed.error;
      }
    } catch {
      // Plain error string
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3 text-rose-700">
            <AlertTriangle className="h-6 w-6 shrink-0" />
            <h1 className="font-display text-lg font-bold text-slate-900">
              Παρουσιάστηκε σφάλμα συστήματος
            </h1>
          </div>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed">{friendlyDetail}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Ανανέωση Εφαρμογής</span>
          </button>
        </div>
      </div>
    );
  }
}

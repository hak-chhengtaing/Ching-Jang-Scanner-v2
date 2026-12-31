import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { ToastMessage } from '../types/scanner';

interface ToastContainerProps {
  t: TranslationDict;
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ t, toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-4 top-[calc(env(safe-area-inset-top,0px)+4.5rem)] z-[60] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 md:top-16"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          ) : toast.type === 'warning' ? (
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          );

        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-none flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {icon}
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={t.common.dismissNotification}
              className="pointer-events-auto -m-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

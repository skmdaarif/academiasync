import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, HelpCircle, Info } from 'lucide-react';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'info';
}

interface ConfirmState extends ConfirmOptions {
  mode: 'confirm' | 'alert';
  resolve: (value: boolean) => void;
}

interface ConfirmContextValue {
  confirm: (options: ConfirmOptions | string) => Promise<boolean>;
  showAlert: (message: string, title?: string) => Promise<void>;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

/**
 * Provides an in-app confirmation and alert modal dialog.
 * Replaces native window.confirm/alert which fail or auto-dismiss in Tauri WebView.
 */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [dialog, setDialog] = useState<ConfirmState | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  const confirm = useCallback((options: ConfirmOptions | string): Promise<boolean> => {
    const normalized: ConfirmOptions = typeof options === 'string' ? { message: options } : options;
    return new Promise((resolve) => {
      setDialog({
        ...normalized,
        mode: 'confirm',
        resolve,
      });
    });
  }, []);

  const showAlert = useCallback((message: string, title?: string): Promise<void> => {
    return new Promise((resolve) => {
      setDialog({
        title: title || 'Notice',
        message,
        confirmLabel: 'OK',
        variant: 'info',
        mode: 'alert',
        resolve: () => resolve(),
      });
    });
  }, []);

  const handleClose = useCallback((result: boolean) => {
    setDialog((prev) => {
      if (prev) prev.resolve(result);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!dialog) return;
    confirmBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog, handleClose]);

  const variant = dialog?.variant || 'danger';

  return (
    <ConfirmContext.Provider value={{ confirm, showAlert }}>
      {children}

      {dialog && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => handleClose(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md rounded-3xl bg-slate-900 border border-white/15 p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${
                  variant === 'danger'
                    ? 'bg-rose-500/20 text-rose-400 border-rose-500/30'
                    : variant === 'warning'
                    ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                    : 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30'
                }`}
              >
                {variant === 'danger' ? (
                  <AlertTriangle className="w-5 h-5" />
                ) : variant === 'warning' ? (
                  <HelpCircle className="w-5 h-5" />
                ) : (
                  <Info className="w-5 h-5" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-white">
                  {dialog.title || (dialog.mode === 'alert' ? 'Notice' : 'Confirm Action')}
                </h3>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                  {dialog.message}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              {dialog.mode === 'confirm' && (
                <button
                  type="button"
                  onClick={() => handleClose(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-colors"
                >
                  {dialog.cancelLabel || 'Cancel'}
                </button>
              )}
              <button
                ref={confirmBtnRef}
                type="button"
                onClick={() => handleClose(true)}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white shadow-md transition-colors ${
                  variant === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : variant === 'warning'
                    ? 'bg-amber-600 hover:bg-amber-500'
                    : 'bg-indigo-600 hover:bg-indigo-500'
                }`}
              >
                {dialog.confirmLabel || (dialog.mode === 'alert' ? 'OK' : 'Confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

/**
 * Returns async confirm and showAlert helpers backed by ConfirmProvider.
 */
export function useConfirm(): ConfirmContextValue {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    return {
      confirm: async (opts) => window.confirm(typeof opts === 'string' ? opts : opts.message),
      showAlert: async (msg) => {
        window.alert(msg);
      },
    };
  }
  return ctx;
}

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Copy, Check } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  componentStack: string;
  copied: boolean;
}

/**
 * Top-level React error boundary so unexpected render exceptions in desktop
 * WKWebView or browser never leave a stuck blank window without recovery.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    componentStack: '',
    copied: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected application error occurred.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('AcademiaSync caught runtime UI error:', error, info);
    this.setState({
      componentStack: info?.componentStack || '',
    });
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleCopyDiagnostics = async () => {
    const report = [
      `AcademiaSync Error Report`,
      `Message: ${this.state.errorMessage}`,
      this.state.componentStack ? `Component Stack:\n${this.state.componentStack}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(report);
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {
      // Clipboard may be unavailable inside restricted WebView contexts
    }
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-3xl border border-rose-500/30 bg-slate-900/90 p-7 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-white">Something went wrong</h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Your saved database records remain safe. Reload the app to recover cleanly.
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-black/50 border border-white/10 text-xs font-mono text-rose-300 break-words max-h-40 overflow-y-auto">
            {this.state.errorMessage}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={this.handleCopyDiagnostics}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-200 bg-white/10 hover:bg-white/15 border border-white/10 flex items-center gap-1.5 transition-colors"
            >
              {this.state.copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {this.state.copied ? 'Copied Details' : 'Copy Error Details'}
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-lg flex items-center gap-1.5 transition-all"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reload Application
            </button>
          </div>
        </div>
      </div>
    );
  }
}

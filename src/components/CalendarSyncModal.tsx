import React, { useState, useEffect } from 'react';
import { StudentData, UserAccount } from '../types';
import { THEMES } from '../styles/themes';
import { isNativeApp } from '../services/platform';
import { apiGetCalendarToken, apiRegenerateCalendarToken } from '../services/api';
import { generateComprehensiveICS, downloadFile } from '../utils/calendarExport';
import { useConfirm } from './ConfirmDialog';
import {
  X,
  Calendar,
  Download,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  Sparkles,
  Smartphone,
  Globe,
  BellRing,
  HelpCircle
} from 'lucide-react';

interface CalendarSyncModalProps {
  user: UserAccount;
  state: StudentData;
  onClose: () => void;
}

export function CalendarSyncModal({ user, state, onClose }: CalendarSyncModalProps) {
  const { confirm } = useConfirm();
  const theme = THEMES[state.theme] || THEMES['dark-slate'];
  const nativeDesktop = isNativeApp();

  const [calendarToken, setCalendarToken] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'subscribe' | 'export' | 'guide'>(
    nativeDesktop ? 'export' : 'subscribe'
  );
  const [isRegenerating, setIsRegenerating] = useState<boolean>(false);

  useEffect(() => {
    if (nativeDesktop) {
      setLoading(false);
      return;
    }
    let mounted = true;
    apiGetCalendarToken(user.id).then((token) => {
      if (mounted) {
        setCalendarToken(token);
        setLoading(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, [user.id, nativeDesktop]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const httpsFeedUrl = `${origin}/api/calendar/feed/${calendarToken}.ics`;
  const webcalUrl = httpsFeedUrl.replace(/^https?:\/\//, 'webcal://');

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(httpsFeedUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleRegenerate = async () => {
    const confirmed = await confirm({
      title: 'Regenerate Calendar Link?',
      message: 'Any existing devices subscribed using the old calendar sync link will stop syncing.',
      confirmLabel: 'Regenerate',
      variant: 'warning',
    });
    if (!confirmed) return;
    setIsRegenerating(true);
    const newToken = await apiRegenerateCalendarToken(user.id);
    setCalendarToken(newToken);
    setIsRegenerating(false);
  };

  const handleDownloadICS = () => {
    const icsContent = generateComprehensiveICS(
      state.timeSlots,
      state.courses,
      state.exams || [],
      state.tasks || [],
      user.classesEndDate || user.semesterStartDate
    );
    const sanitizedName = user.name.toLowerCase().replace(/\s+/g, '_');
    downloadFile(icsContent, `academiasync_${sanitizedName}_schedule.ics`);
  };

  const handleOpenSystemCalendar = () => {
    if (typeof window !== 'undefined') {
      window.location.href = webcalUrl;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div
        className="w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.cardBorder,
        }}
      >
        {/* Header */}
        <div
          className="p-5 border-b flex items-center justify-between"
          style={{ borderColor: theme.cardBorder, backgroundColor: theme.cardBg }}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
                Calendar Sync & iCal Feed
              </h2>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                Synchronize your college classes, exams, and tasks with your phone or computer
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/10 transition-colors"
            style={{ color: theme.textSecondary }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Buttons */}
        <div className="flex border-b px-5 pt-3 gap-2" style={{ borderColor: theme.cardBorder }}>
          <button
            onClick={() => setActiveTab('subscribe')}
            className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
              activeTab === 'subscribe'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Live Subscription (WebCal)</span>
          </button>
          <button
            onClick={() => setActiveTab('export')}
            className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
              activeTab === 'export'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download .ICS File</span>
          </button>
          <button
            onClick={() => setActiveTab('guide')}
            className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
              activeTab === 'guide'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Setup Instructions</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {activeTab === 'subscribe' && (
            <div className="space-y-5">
              {nativeDesktop ? (
                <div
                  className="p-5 rounded-2xl border space-y-3"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <span className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Offline Desktop Mode Active
                  </span>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Live WebCal subscription URLs require an always-on HTTP server (<code className="text-indigo-300">npm start</code>).
                    Because the AcademiaSync desktop app runs 100% offline with local SQLite storage, use <strong>Download .ICS File</strong> to export your complete timetable, exams, and deadlines directly into Apple Calendar, Google Calendar, or Outlook.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={handleDownloadICS}
                      className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-sm inline-flex items-center gap-1.5 transition-all"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download .ICS Now
                    </button>
                    <button
                      onClick={() => setActiveTab('export')}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-200 bg-white/10 hover:bg-white/15 transition-all"
                    >
                      Open Export Tab
                    </button>
                  </div>
                </div>
              ) : (
                <>
              <div
                className="p-4 rounded-2xl border"
                style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-indigo-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Live Calendar Subscription Feed
                  </span>
                  <span className="text-[11px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                    Auto-Updates
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mb-3">
                  Subscribe once in your phone calendar (Google Calendar, Apple Calendar, or Outlook). 
                  Whenever your timetable or exams change in AcademiaSync, your calendar syncs automatically!
                </p>

                {/* Feed URL Display */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={loading ? 'Generating feed link...' : httpsFeedUrl}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border bg-black/30 text-zinc-300 truncate select-all"
                    style={{ borderColor: theme.cardBorder }}
                  />
                  <button
                    onClick={handleCopyLink}
                    disabled={loading}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-sm flex items-center gap-1.5 flex-shrink-0 transition-all"
                  >
                    {copiedLink ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedLink ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={handleOpenSystemCalendar}
                  className="p-3.5 rounded-2xl border flex items-center gap-3 transition-all hover:border-indigo-500/50 group text-left"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center group-hover:bg-indigo-500 group-hover:text-white transition-all">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                      Subscribe in Default Calendar
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      Opens Apple Calendar or Outlook app
                    </div>
                  </div>
                </button>

                <button
                  onClick={handleRegenerate}
                  disabled={isRegenerating}
                  className="p-3.5 rounded-2xl border flex items-center gap-3 transition-all hover:border-amber-500/50 group text-left"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center group-hover:bg-amber-500 group-hover:text-white transition-all">
                    <RefreshCw className={`w-4 h-4 ${isRegenerating ? 'animate-spin' : ''}`} />
                  </div>
                  <div>
                    <div className="text-xs font-bold" style={{ color: theme.textPrimary }}>
                      Reset Secret Token
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      Revoke access & generate new URL
                    </div>
                  </div>
                </button>
              </div>
                </>
              )}

              <div className="rounded-2xl p-3.5 bg-white/5 border border-white/5 flex items-start gap-2.5 text-xs text-zinc-400">
                <BellRing className="w-4 h-4 text-indigo-400 flex-shrink-0 mt-0.5" />
                <span>
                  University examinations automatically include <strong>24-hour</strong> and <strong>2-hour</strong> prior reminder alarms so you never miss an exam reporting time.
                </span>
              </div>
            </div>
          )}

          {activeTab === 'export' && (
            <div className="space-y-4">
              <div
                className="p-5 rounded-2xl border text-center space-y-3"
                style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
              >
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mx-auto">
                  <Download className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                    One-Time Calendar Export (.ics)
                  </h3>
                  <p className="text-xs text-zinc-400 max-w-md mx-auto mt-1">
                    Download an offline standard iCalendar file containing all weekly classes until semester end, upcoming exams with alarms, and task deadlines.
                  </p>
                </div>
                <button
                  onClick={handleDownloadICS}
                  className="px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md inline-flex items-center gap-2 transition-all"
                >
                  <Download className="w-4 h-4" />
                  <span>Download .ICS Schedule File</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'guide' && (
            <div className="space-y-4 text-xs">
              <div
                className="p-4 rounded-2xl border space-y-2"
                style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
              >
                <h4 className="font-bold text-indigo-400 flex items-center gap-1.5">
                  <span>📱 Google Calendar (Web & Android)</span>
                </h4>
                <ol className="list-decimal list-inside space-y-1 text-zinc-300">
                  <li>Open <strong>calendar.google.com</strong> on your computer.</li>
                  <li>In the left sidebar, click the <strong>+</strong> next to <em>"Other calendars"</em>.</li>
                  <li>Click <strong>"From URL"</strong>.</li>
                  <li>Paste the copied subscription link from AcademiaSync.</li>
                  <li>Click <strong>"Add calendar"</strong>. Your phone will sync within minutes!</li>
                </ol>
              </div>

              <div
                className="p-4 rounded-2xl border space-y-2"
                style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
              >
                <h4 className="font-bold text-emerald-400 flex items-center gap-1.5">
                  <span>🍎 Apple Calendar (iPhone, iPad & Mac)</span>
                </h4>
                <ol className="list-decimal list-inside space-y-1 text-zinc-300">
                  <li>On your iPhone or Mac, click the <strong>"Subscribe in Default Calendar"</strong> button above.</li>
                  <li>Or open Calendar ➔ <strong>File ➔ New Calendar Subscription</strong>.</li>
                  <li>Paste the link and set Auto-refresh to <em>"Every hour"</em> or <em>"Every day"</em>.</li>
                </ol>
              </div>

              <div
                className="p-4 rounded-2xl border space-y-2"
                style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
              >
                <h4 className="font-bold text-blue-400 flex items-center gap-1.5">
                  <span>💼 Microsoft Outlook</span>
                </h4>
                <ol className="list-decimal list-inside space-y-1 text-zinc-300">
                  <li>Open Outlook Calendar ➔ Click <strong>"Add calendar"</strong>.</li>
                  <li>Choose <strong>"Subscribe from web"</strong>.</li>
                  <li>Paste the link, enter a name (e.g. <em>College Timetable</em>), and click <strong>Import</strong>.</li>
                </ol>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="p-4 border-t flex items-center justify-end"
          style={{ borderColor: theme.cardBorder, backgroundColor: theme.cardBg }}
        >
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md transition-all"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

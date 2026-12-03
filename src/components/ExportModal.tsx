import { useState, useEffect, useCallback } from 'react';
import { StudentData, UserAccount, LocalSnapshot } from '../types';
import { THEMES } from '../styles/themes';
import { generateTimetableICS, generateTasksICS, generateExamsICS, downloadFile } from '../utils/calendarExport';
import { createEncryptedBackup, restoreEncryptedBackup } from '../utils/cryptoBackup';
import { isNativeApp } from '../services/platform';
import { useConfirm } from './ConfirmDialog';
import { 
  apiRestoreStudentData, 
  apiGetSnapshots, 
  apiCreateSnapshot, 
  apiRestoreSnapshot, 
  apiDeleteSnapshot 
} from '../services/api';
import { 
  X, 
  Download, 
  Upload, 
  Calendar, 
  FileText, 
  Database, 
  Copy, 
  Check, 
  Printer, 
  ShieldAlert, 
  Sparkles, 
  Loader2, 
  Flame,
  Lock,
  Key,
  ShieldCheck,
  RotateCcw,
  Trash2,
  Radio,
  ExternalLink
} from 'lucide-react';

interface ExportModalProps {
  user: UserAccount;
  state: StudentData;
  onClose: () => void;
  onRestoreState: (newState: StudentData) => void;
  onOpenPdfImport?: () => void;
  onOpenCalendarSync?: () => void;
}

export function ExportModal({ 
  user, 
  state, 
  onClose, 
  onRestoreState, 
  onOpenPdfImport,
  onOpenCalendarSync 
}: ExportModalProps) {
  const { confirm, showAlert } = useConfirm();
  const [activeTab, setActiveTab] = useState<'calendar' | 'backup' | 'snapshots' | 'database'>('calendar');
  const [copiedSQL, setCopiedSQL] = useState(false);
  const [importError, setImportError] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);

  // Encrypted Backup State
  const [encryptPassphrase, setEncryptPassphrase] = useState('');
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [encryptSuccess, setEncryptSuccess] = useState(false);
  const [cryptoError, setCryptoError] = useState('');
  const [isEncrypting, setIsEncrypting] = useState(false);

  // Snapshots State
  const [snapshots, setSnapshots] = useState<LocalSnapshot[]>([]);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshotNotice, setSnapshotNotice] = useState('');

  const theme = THEMES[state.theme] || THEMES['dark-slate'];

  const loadSnapshots = useCallback(async () => {
    try {
      setSnapshotLoading(true);
      const list = await apiGetSnapshots(user.id);
      setSnapshots(list);
    } catch (err) {
      console.warn('Failed to load snapshots:', err);
    } finally {
      setSnapshotLoading(false);
    }
  }, [user.id]);

  // Load snapshots when tab is opened
  useEffect(() => {
    if (activeTab === 'snapshots') {
      loadSnapshots();
    }
  }, [activeTab, loadSnapshots]);

  const handleCreateSnapshot = async () => {
    try {
      setSnapshotLoading(true);
      const label = snapshotLabel.trim() || `Manual Snapshot (${new Date().toLocaleDateString()})`;
      await apiCreateSnapshot(user.id, label, state);
      setSnapshotLabel('');
      setSnapshotNotice('Snapshot captured successfully.');
      setTimeout(() => setSnapshotNotice(''), 3000);
      await loadSnapshots();
    } catch (err: any) {
      setSnapshotNotice(err.message || 'Failed to create snapshot');
    } finally {
      setSnapshotLoading(false);
    }
  };

  const handleRestoreSnapshot = async (id: string) => {
    const ok = await confirm({
      title: 'Restore Snapshot?',
      message: 'Restore timetable and attendance from this snapshot point? Current unsaved entries will be replaced.',
      confirmLabel: 'Restore',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      setIsRestoring(true);
      const restored = await apiRestoreSnapshot(id, user.id);
      onRestoreState(restored);
      onClose();
    } catch (err: any) {
      await showAlert(err.message || 'Failed to restore snapshot', 'Restore Failed');
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDeleteSnapshot = async (id: string) => {
    try {
      await apiDeleteSnapshot(id, user.id);
      await loadSnapshots();
    } catch (err) {
      console.warn('Failed to delete snapshot:', err);
    }
  };

  // Calendar exports
  const handleExportTimetableICS = () => {
    const icsContent = generateTimetableICS(state.timeSlots, state.courses, user.classesEndDate || user.semesterStartDate);
    downloadFile(icsContent, `college_timetable_${user.name.toLowerCase().replace(/\s+/g, '_')}.ics`);
  };

  const handleExportTasksICS = () => {
    const icsContent = generateTasksICS(state.tasks, state.courses);
    downloadFile(icsContent, `student_tasks_${user.name.toLowerCase().replace(/\s+/g, '_')}.ics`);
  };

  const handleExportExamsICS = () => {
    const icsContent = generateExamsICS(state.exams || [], state.courses);
    downloadFile(icsContent, `university_exams_${user.name.toLowerCase().replace(/\s+/g, '_')}.ics`);
  };

  // JSON Export / Import
  const handleExportJSON = () => {
    const backupObj = { user, data: state, exportedAt: new Date().toISOString() };
    const jsonStr = JSON.stringify(backupObj, null, 2);
    downloadFile(jsonStr, `academiasync_${user.name.toLowerCase().replace(/\s+/g, '_')}_backup.json`, 'application/json');
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        const parsed = JSON.parse(content);
        const dataToRestore = parsed.data && parsed.data.courses ? parsed.data : parsed.courses ? parsed : null;

        if (dataToRestore) {
          setIsRestoring(true);
          try {
            const res = await apiRestoreStudentData(user.id, dataToRestore);
            onRestoreState(res.data);
            onClose();
          } catch (err: any) {
            setImportError(err?.message || 'Failed to restore backup data to database.');
          } finally {
            setIsRestoring(false);
          }
        } else {
          setImportError('Invalid backup file format. Please upload a valid AcademiaSync JSON file.');
        }
      } catch {
        setImportError('Could not read or parse file.');
      }
    };
    reader.readAsText(file);
  };

  // Encrypted Backup (.asbak)
  const handleCreateEncryptedBackup = async () => {
    setCryptoError('');
    if (!encryptPassphrase || encryptPassphrase.length < 6) {
      setCryptoError('Passphrase must be at least 6 characters long.');
      return;
    }
    try {
      setIsEncrypting(true);
      const encryptedStr = await createEncryptedBackup(user, state, encryptPassphrase);
      downloadFile(
        encryptedStr, 
        `academiasync_${user.name.toLowerCase().replace(/\s+/g, '_')}_encrypted.asbak`, 
        'application/json'
      );
      setEncryptSuccess(true);
      setEncryptPassphrase('');
      setTimeout(() => setEncryptSuccess(false), 3500);
    } catch (err: any) {
      setCryptoError(err.message || 'Encryption failed');
    } finally {
      setIsEncrypting(false);
    }
  };

  const handleRestoreEncryptedFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCryptoError('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!decryptPassphrase) {
      setCryptoError('Please enter your backup passphrase first to decrypt the file.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        setIsRestoring(true);
        const content = event.target?.result as string;
        const decrypted = await restoreEncryptedBackup(content, decryptPassphrase);
        const res = await apiRestoreStudentData(user.id, decrypted.state);
        onRestoreState(res.data || decrypted.state);
        onClose();
      } catch (err: any) {
        setCryptoError(err.message || 'Decryption failed. Please check your passphrase.');
      } finally {
        setIsRestoring(false);
      }
    };
    reader.readAsText(file);
  };

  const nativeDesktop = isNativeApp();
  const dbPathLabel = nativeDesktop ? 'App Data / academiasync.db (Tauri SQLite)' : 'data/academiasync.db';

  const sampleSQL = `-- Connect to your local SQLite file '${dbPathLabel}'
SELECT c.code, c.name, ts.day_of_week, ts.start_time, ts.end_time, ts.room
FROM time_slots ts
JOIN courses c ON ts.course_id = c.id
WHERE ts.user_id = '${user.id}'
ORDER BY ts.start_time ASC;

-- Check your attendance analytics:
SELECT code, name, attended_classes, total_classes_held,
       ROUND((CAST(attended_classes AS REAL) / MAX(1, total_classes_held)) * 100, 1) AS attendance_percentage
FROM courses
WHERE user_id = '${user.id}';`;

  const handleCopySQL = async () => {
    try {
      await navigator.clipboard.writeText(sampleSQL);
      setCopiedSQL(true);
      setTimeout(() => setCopiedSQL(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div 
        className="w-full max-w-2xl rounded-3xl p-6 sm:p-8 border shadow-2xl relative my-8"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.cardBorder,
        }}
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute right-5 top-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/5 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-white shadow-md"
            style={{ backgroundColor: theme.accent }}
          >
            <Download className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold" style={{ color: theme.textPrimary }}>
              Export, Sync & Backup Center
            </h2>
            <p className="text-xs text-slate-400">
              Live WebCal sync, encrypted backups, local snapshots, and SQL database access.
            </p>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-white/5 border border-white/5 mb-6 overflow-x-auto">
          <button
            onClick={() => setActiveTab('calendar')}
            className={`flex-1 min-w-[110px] flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-semibold transition-all ${
              activeTab === 'calendar' ? 'text-white shadow-sm' : 'text-slate-400 hover:text-white'
            }`}
            style={{ backgroundColor: activeTab === 'calendar' ? theme.accent : 'transparent' }}
          >
            <Calendar className="w-3.5 h-3.5" />
            Calendar & Sync
          </button>
          <button
            onClick={() => setActiveTab('backup')}
            className={`flex-1 min-w-[110px] flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-semibold transition-all ${
              activeTab === 'backup' ? 'text-white shadow-sm' : 'text-slate-400 hover:text-white'
            }`}
            style={{ backgroundColor: activeTab === 'backup' ? theme.accent : 'transparent' }}
          >
            <Lock className="w-3.5 h-3.5" />
            Encrypted Backup
          </button>
          <button
            onClick={() => setActiveTab('snapshots')}
            className={`flex-1 min-w-[110px] flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-semibold transition-all ${
              activeTab === 'snapshots' ? 'text-white shadow-sm' : 'text-slate-400 hover:text-white'
            }`}
            style={{ backgroundColor: activeTab === 'snapshots' ? theme.accent : 'transparent' }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Local Snapshots
          </button>
          <button
            onClick={() => setActiveTab('database')}
            className={`flex-1 min-w-[110px] flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-semibold transition-all ${
              activeTab === 'database' ? 'text-white shadow-sm' : 'text-slate-400 hover:text-white'
            }`}
            style={{ backgroundColor: activeTab === 'database' ? theme.accent : 'transparent' }}
          >
            <Database className="w-3.5 h-3.5" />
            SQLite DB
          </button>
        </div>

        {/* TAB 1: CALENDAR SYNC & PDF */}
        {activeTab === 'calendar' && (
          <div className="space-y-4">
            {/* Live WebCal Banner */}
            {onOpenCalendarSync && (
              <div className="p-4 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/30 text-indigo-300 flex items-center justify-center shrink-0">
                    <Radio className="w-4 h-4 text-indigo-400 animate-pulse" />
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-white flex items-center gap-1.5">
                      Live Calendar Sync & WebCal Feed
                    </h4>
                    <p className="text-xs text-indigo-200/80 mt-0.5">
                      Subscribe in Google, Apple, or Outlook calendar for real-time automatic schedule updates.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    onClose();
                    onOpenCalendarSync();
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shrink-0 flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Configure Live Sync
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Google / Apple Calendar Timetable */}
              <div className="p-5 rounded-2xl bg-white/5 border border-white/10 flex flex-col justify-between">
                <div>
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center mb-2">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <h4 className="font-bold text-sm" style={{ color: theme.textPrimary }}>
                    One-Time Timetable (.ics)
                  </h4>
                  <p className="text-xs text-slate-400 mt-1">
                    Export your lectures and lab slots to Google Calendar, Apple Calendar, or Outlook.
                  </p>
                </div>
                <button
                  onClick={handleExportTimetableICS}
                  disabled={state.timeSlots.length === 0}
                  className="mt-4 w-full py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Timetable .ics
                </button>
              </div>

              {/* Tasks & Deadlines iCal */}
              <div className="p-5 rounded-2xl bg-white/5 border border-white/10 flex flex-col justify-between">
                <div>
                  <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center mb-2">
                    <FileText className="w-4 h-4" />
                  </div>
                  <h4 className="font-bold text-sm" style={{ color: theme.textPrimary }}>
                    Tasks & Deadlines (.ics)
                  </h4>
                  <p className="text-xs text-slate-400 mt-1">
                    Export upcoming assignments with due date alarms directly to your calendar app.
                  </p>
                </div>
                <button
                  onClick={handleExportTasksICS}
                  disabled={state.tasks.length === 0}
                  className="mt-4 w-full py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-500 shadow-md transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Tasks .ics
                </button>
              </div>

              {/* Exams & Vivas iCal */}
              <div className="p-5 rounded-2xl bg-white/5 border border-white/10 flex flex-col justify-between sm:col-span-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
                      <Flame className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm" style={{ color: theme.textPrimary }}>
                        University Exams & Vivas (.ics)
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Includes Mid-Terms, End-Terms, Vivas, and seating room numbers with alarms.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={handleExportExamsICS}
                    disabled={!state.exams || state.exams.length === 0}
                    className="py-2 px-4 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 shadow-md transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Exams .ics ({state.exams?.length || 0})
                  </button>
                </div>
              </div>
            </div>

            {/* Print Timetable */}
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm" style={{ color: theme.textPrimary }}>
                  Print or Save Timetable as PDF
                </h4>
                <p className="text-xs text-slate-400">
                  Open clean print-friendly timetable view.
                </p>
              </div>
              <button
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-200 bg-white/10 hover:bg-white/20 transition-colors flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Print / PDF
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: ENCRYPTED BACKUP (.asbak) & JSON */}
        {activeTab === 'backup' && (
          <div className="space-y-4">
            {/* AES-256 Encrypted Backup Box */}
            <div className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <h4 className="font-bold text-sm text-emerald-300">
                    Encrypted Cloud / Offline Backup (.asbak)
                  </h4>
                  <p className="text-[11px] text-slate-300">
                    Secured with 256-bit AES-GCM encryption and PBKDF2 key derivation. Protects your full timetable, attendance, marks, and vault records with a custom passphrase.
                  </p>
                </div>
              </div>

              {/* Export Encrypted */}
              <div className="pt-2">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Set Encryption Passphrase
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    placeholder="Enter a secure passphrase (min 6 chars)..."
                    value={encryptPassphrase}
                    onChange={(e) => setEncryptPassphrase(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-emerald-500/30 text-white text-xs focus:outline-none"
                  />
                  <button
                    onClick={handleCreateEncryptedBackup}
                    disabled={isEncrypting || !encryptPassphrase}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 shadow-md transition-all flex items-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    {isEncrypting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                    Download .asbak
                  </button>
                </div>
                {encryptSuccess && (
                  <p className="text-xs text-emerald-400 font-semibold mt-1.5 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    Encrypted backup generated and downloaded.
                  </p>
                )}
              </div>

              {/* Restore Encrypted */}
              <div className="pt-3 border-t border-emerald-500/20">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Restore from .asbak File
                </label>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="password"
                    placeholder="Enter passphrase used during backup..."
                    value={decryptPassphrase}
                    onChange={(e) => setDecryptPassphrase(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-emerald-500/30 text-white text-xs focus:outline-none"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    Select & Decrypt .asbak
                    <input
                      type="file"
                      accept=".asbak,.json"
                      disabled={isRestoring || !decryptPassphrase}
                      onChange={handleRestoreEncryptedFile}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {cryptoError && (
                <p className="text-xs text-rose-400 font-semibold flex items-center gap-1 mt-1">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {cryptoError}
                </p>
              )}
            </div>

            {/* Standard JSON Backup & Restore */}
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3">
              <h4 className="font-bold text-sm text-white">
                Standard JSON Archive
              </h4>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={handleExportJSON}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-white/10 hover:bg-white/20 transition-colors flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download JSON
                </button>

                <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 cursor-pointer">
                  {isRestoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  Restore Unencrypted JSON
                  <input
                    type="file"
                    accept=".json"
                    disabled={isRestoring}
                    onChange={handleFileImport}
                    className="hidden"
                  />
                </label>
              </div>

              {importError && (
                <p className="text-xs text-rose-400 font-medium flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {importError}
                </p>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: LOCAL SNAPSHOTS & ROLLBACK */}
        {activeTab === 'snapshots' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-sm text-white flex items-center gap-1.5">
                  <RotateCcw className="w-4 h-4 text-indigo-400" />
                  Rolling Local Snapshots & Rollback
                </h4>
                <p className="text-xs text-slate-300 mt-0.5">
                  Automated local restore points. Easily revert accidental edits or roll back to an earlier schedule state.
                </p>
              </div>
            </div>

            {/* Create Snapshot Input */}
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-2">
              <input
                type="text"
                placeholder="Snapshot label (e.g., Pre-Midterm Timetable, Week 4)..."
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none"
              />
              <button
                onClick={handleCreateSnapshot}
                disabled={snapshotLoading}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shrink-0 flex items-center gap-1.5 disabled:opacity-50"
              >
                {snapshotLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Take Snapshot
              </button>
            </div>

            {snapshotNotice && (
              <p className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                {snapshotNotice}
              </p>
            )}

            {/* Snapshots List */}
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {snapshots.length > 0 ? (
                snapshots.map((snap) => (
                  <div 
                    key={snap.id}
                    className="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-3 hover:border-white/20 transition-all"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{snap.label}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-300 font-mono">
                          {snap.courseCount} courses • {snap.slotCount} slots
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Saved: {new Date(snap.createdAt).toLocaleString()} • {snap.dataSize ? Math.round(snap.dataSize / 1024) : 0} KB
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleRestoreSnapshot(snap.id)}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-indigo-600/80 hover:bg-indigo-600 shadow-sm flex items-center gap-1 transition-all"
                        title="Rollback schedule to this snapshot"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Rollback
                      </button>
                      <button
                        onClick={() => handleDeleteSnapshot(snap.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/5 transition-colors"
                        title="Delete snapshot"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-6 text-center text-xs text-slate-500 italic rounded-2xl bg-white/5 border border-white/5">
                  No local snapshots created yet. Click "Take Snapshot" above to save a restore point.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: SQLITE SCHEMA */}
        {activeTab === 'database' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-indigo-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  SQLite Student Queries
                </span>
                <button
                  onClick={handleCopySQL}
                  className="px-3 py-1 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/20 text-white flex items-center gap-1.5 transition-colors"
                >
                  {copiedSQL ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedSQL ? 'Copied SQL!' : 'Copy SQL'}
                </button>
              </div>

              <p className="text-xs text-slate-400 mb-3">
                Your database tables are stored in your local SQLite database <code className="text-indigo-300">{dbPathLabel}</code>.
              </p>

              <pre className="p-3 rounded-xl bg-black/50 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-48 scrollbar-thin">
                {sampleSQL}
              </pre>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

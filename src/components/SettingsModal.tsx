import { useState } from 'react';
import { 
  StudentData, 
  UserAccount, 
  Course, 
  MidSemCatchupData, 
  MidSemCatchupTask, 
  MidSemCatchupExam, 
  TaskPriority, 
  ExamCategory,
  GradingScaleType,
  UserAttendancePolicy,
  DEFAULT_ATTENDANCE_POLICY
} from '../types';
import { THEMES } from '../styles/themes';
import { getLocalDateString } from '../utils/timeUtils';
import { isNativeApp } from '../services/platform';
import { validateUsername, validate6DigitPin } from '../utils/usernameValidation';
import { apiVerifyUserCredential } from '../services/api';
import { useConfirm } from './ConfirmDialog';
import { 
  X, 
  User, 
  AtSign,
  BookOpen, 
  Trash2, 
  Check, 
  RotateCcw, 
  Edit3, 
  Database, 
  Award, 
  Sparkles, 
  Plus, 
  ClipboardList, 
  FileText, 
  CheckSquare, 
  ChevronDown, 
  ChevronUp, 
  Lock,
  GraduationCap,
  Percent,
  Layers,
  Scale,
  AlertTriangle
} from 'lucide-react';

interface SettingsModalProps {
  user: UserAccount;
  state: StudentData;
  onClose: () => void;
  onUpdateUser: (user: UserAccount) => void;
  onSaveAttendancePolicy?: (policy: UserAttendancePolicy) => void;
  onUpdateCourse?: (course: Course) => void;
  onDeleteCourse: (courseId: string) => void;
  onClearAllData: () => void;
  onDeleteAccount: (credential?: { pin?: string; password?: string }) => void | Promise<void>;
  onSyncToSQLite?: () => void;
  onSyncToPostgres?: () => void;
  onOpenVault?: () => void;
  onApplyMidSemCatchup?: (catchup: MidSemCatchupData) => Promise<void>;
}

const PRESET_COLORS = [
  '#3b82f6', // Blue
  '#8b5cf6', // Purple
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#ef4444', // Red
  '#84cc16', // Lime
  '#6366f1', // Indigo
];

export function SettingsModal({
  user,
  state,
  onClose,
  onUpdateUser,
  onSaveAttendancePolicy,
  onUpdateCourse,
  onDeleteCourse,
  onClearAllData,
  onDeleteAccount,
  onSyncToSQLite,
  onSyncToPostgres,
  onOpenVault,
  onApplyMidSemCatchup,
}: SettingsModalProps) {
  const { confirm, showAlert } = useConfirm();
  const handleSync = onSyncToSQLite || onSyncToPostgres;
  const theme = THEMES[state.theme] || THEMES['dark-slate'];

  const [formData, setFormData] = useState<UserAccount>({ ...user });
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteAuthMode, setDeleteAuthMode] = useState<'pin' | 'password'>(user.pin ? 'pin' : 'password');
  const [deleteCredentialInput, setDeleteCredentialInput] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteVerifying, setDeleteVerifying] = useState(false);
  const [deleteIsShaking, setDeleteIsShaking] = useState(false);

  // Institutional Policy & Grading Engine State
  const initialPolicy: UserAttendancePolicy = state.attendancePolicy || {
    ...DEFAULT_ATTENDANCE_POLICY,
    userId: user.id,
    gradingScale: user.gradingScale || '10-point',
    targetCgpa: user.targetCgpa || 8.5,
    debarmentFloor: user.collegeMinAttendance || 75,
  };
  const [policyData, setPolicyData] = useState<UserAttendancePolicy>(initialPolicy);
  const [showLadderPreview, setShowLadderPreview] = useState(false);

  // Mid-Semester Catch-Up Drawer State
  const todayStr = getLocalDateString();
  const isPastTermStart = formData.semesterStartDate && formData.semesterStartDate < todayStr;
  const elapsedDays = isPastTermStart
    ? Math.max(0, Math.floor((new Date(todayStr).getTime() - new Date(formData.semesterStartDate!).getTime()) / (1000 * 60 * 60 * 24)))
    : 0;
  const elapsedWeeks = Math.floor(elapsedDays / 7);

  const [showCatchupDrawer, setShowCatchupDrawer] = useState(false);
  const [catchupAttendancePct, setCatchupAttendancePct] = useState(user.initialAttendancePct || 80);
  const [completedTasksList, setCompletedTasksList] = useState<MidSemCatchupTask[]>([]);
  const [pendingTasksList, setPendingTasksList] = useState<MidSemCatchupTask[]>([]);
  const [conductedExamsList, setConductedExamsList] = useState<MidSemCatchupExam[]>([]);
  const [catchupSaving, setCatchupSaving] = useState(false);
  const [catchupSuccess, setCatchupSuccess] = useState(false);

  const handleApplyCatchup = async () => {
    if (!onApplyMidSemCatchup) return;
    setCatchupSaving(true);
    try {
      await onApplyMidSemCatchup({
        attendancePct: Number(catchupAttendancePct) || 80,
        completedTasks: completedTasksList.filter((t) => t.title && t.title.trim()),
        pendingTasks: pendingTasksList.filter((t) => t.title && t.title.trim()),
        conductedExams: conductedExamsList.filter((e) => e.title && e.title.trim()),
      });
      setCatchupSuccess(true);
      setTimeout(() => setCatchupSuccess(false), 2500);
    } finally {
      setCatchupSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isNativeApp() && formData.username && formData.username.trim()) {
      const uRes = validateUsername(formData.username.trim());
      if (!uRes.isValid) {
        await showAlert(uRes.error || 'Please enter a valid username.', 'Invalid Username');
        return;
      }
    }

    if (formData.pin && formData.pin.trim()) {
      const pRes = validate6DigitPin(formData.pin.trim());
      if (!pRes.isValid) {
        await showAlert(pRes.error || 'PIN must be exactly 6 numeric digits.', 'Invalid PIN');
        return;
      }
    }

    if (formData.semesterStartDate && formData.classesEndDate && formData.classesEndDate < formData.semesterStartDate) {
      await showAlert('Classes End Date cannot be earlier than Classes Start Date.', 'Invalid Date');
      return;
    }

    const updatedUser: UserAccount = {
      ...formData,
      username: formData.username?.trim() || undefined,
      pin: formData.pin?.trim() || undefined,
      semesterStartDate: formData.semesterStartDate?.trim() || undefined,
      classesEndDate: formData.classesEndDate?.trim() || undefined,
      targetCgpa: policyData.targetCgpa,
      gradingScale: policyData.gradingScale,
    };
    await onUpdateUser(updatedUser);
    if (onSaveAttendancePolicy) {
      await onSaveAttendancePolicy({
        ...policyData,
        userId: user.id,
        debarmentFloor: formData.collegeMinAttendance || policyData.debarmentFloor,
      });
    }
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 1000);
  };

  const handleClearData = async () => {
    const ok = await confirm({
      title: 'Erase All Semester Data?',
      message: 'Are you sure you want to erase all your courses, schedule slots, exams, and tasks to start fresh? This cannot be undone.',
      confirmLabel: 'Erase All Data',
    });
    if (ok) {
      onClearAllData();
      onClose();
    }
  };

  const handleOpenDeleteModal = () => {
    setDeleteCredentialInput('');
    setDeleteError('');
    setDeleteAuthMode(user.pin ? 'pin' : 'password');
    setShowDeleteConfirm(true);
  };

  const hasCredentialsForDelete = Boolean(user.pin || user.hasPassword || user.passwordHash);

  const handleConfirmDelete = async () => {
    if (!hasCredentialsForDelete) {
      setShowDeleteConfirm(false);
      await onDeleteAccount();
      return;
    }
    if (!deleteCredentialInput.trim()) {
      setDeleteError(deleteAuthMode === 'pin' ? 'Please enter your 6-digit Security PIN.' : 'Please enter your account password.');
      return;
    }
    setDeleteVerifying(true);
    setDeleteError('');
    try {
      const cred = deleteAuthMode === 'pin' 
        ? { pin: deleteCredentialInput.trim() }
        : { password: deleteCredentialInput.trim() };
      
      const res = await apiVerifyUserCredential(user.id, cred);
      if (res.success) {
        await onDeleteAccount(cred);
        setShowDeleteConfirm(false);
      } else {
        setDeleteError(res.error || 'Incorrect PIN or Password.');
        setDeleteIsShaking(true);
        setTimeout(() => setDeleteIsShaking(false), 600);
      }
    } catch (err: any) {
      setDeleteError(err.message || 'Authorization failed.');
      setDeleteIsShaking(true);
      setTimeout(() => setDeleteIsShaking(false), 600);
    } finally {
      setDeleteVerifying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div 
        className="w-full max-w-xl rounded-3xl p-6 sm:p-8 border shadow-2xl relative my-8"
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
            <User className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold" style={{ color: theme.textPrimary }}>
              Profile & Academic Settings
            </h2>
            <p className="text-xs text-slate-400">
              Update your student profile, academic semester, and course listings.
            </p>
          </div>
        </div>

        {/* Profile Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Student Full Name *
              </label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
              />
            </div>

            {isNativeApp() ? (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    Username Handle
                  </label>
                  <span className="text-[10px] text-indigo-400 font-mono font-bold">Case-Sensitive</span>
                </div>
                <div className="relative">
                  <AtSign className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={formData.username || ''}
                    onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                    placeholder="e.g. Aarif_99 or _developer"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-xs focus:outline-none focus:border-indigo-400"
                  />
                </div>
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  6-25 characters, letters, numbers, and _, -, ., ^ (starts with letter or _)
                </span>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  College / University Name
                </label>
                <input
                  type="text"
                  value={formData.collegeName}
                  onChange={(e) => setFormData({ ...formData, collegeName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                />
              </div>
            )}
          </div>

          {isNativeApp() && (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                College / University Name
              </label>
              <input
                type="text"
                value={formData.collegeName}
                onChange={(e) => setFormData({ ...formData, collegeName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Branch / Major
              </label>
              <input
                type="text"
                value={formData.branch}
                onChange={(e) => setFormData({ ...formData, branch: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Semester / Year
              </label>
              <input
                type="text"
                value={formData.semester}
                onChange={(e) => setFormData({ ...formData, semester: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Student Lab Batch / Section
              </label>
              <input
                type="text"
                placeholder="e.g. Batch B2 / Section 3"
                value={formData.studentBatch || ''}
                onChange={(e) => setFormData({ ...formData, studentBatch: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Classes Start Date (Term Start)
              </label>
              <input
                type="date"
                value={formData.semesterStartDate ? formData.semesterStartDate.split('T')[0] : ''}
                onChange={(e) => setFormData({ ...formData, semesterStartDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Treated as your exact Day 1 class anchor.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-300">
                  Classes End Date (Teaching Ends)
                </label>
                <span className="text-[10px] text-emerald-400 font-mono">Confirmed Date</span>
              </div>
              <input
                type="date"
                value={formData.classesEndDate ? formData.classesEndDate.split('T')[0] : ''}
                onChange={(e) => setFormData({ ...formData, classesEndDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Treated as true (±2–5 day adjustments apply immediately).
              </p>
            </div>
          </div>

          {/* Mid-Semester Catch-Up / Calibration Section */}
          {isPastTermStart && (
            <div className="p-3.5 rounded-2xl bg-amber-950/40 border border-amber-500/30 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    Mid-Semester Calibration ({elapsedWeeks > 0 ? `${elapsedWeeks} week${elapsedWeeks > 1 ? 's' : ''}` : `${elapsedDays} day${elapsedDays > 1 ? 's' : ''}`} elapsed)
                  </span>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    Classes commenced on {formData.semesterStartDate}. Calibrate past attendance baseline, completed assignments, active work, or conducted exams.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCatchupDrawer(!showCatchupDrawer)}
                  className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold whitespace-nowrap"
                >
                  {showCatchupDrawer ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  {showCatchupDrawer ? 'Close' : 'Calibrate'}
                </button>
              </div>

              {showCatchupDrawer && (
                <div className="space-y-4 pt-2 border-t border-amber-500/20">
                  {/* 1. Overall Attendance % till now */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                      1. What is your approximate attendance percentage till now?
                    </label>
                    <div className="flex items-center gap-2">
                      {[70, 75, 80, 85, 90, 95].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setCatchupAttendancePct(pct)}
                          className={`flex-1 py-1 rounded-lg text-xs font-bold transition-all ${
                            catchupAttendancePct === pct
                              ? 'bg-amber-500 text-slate-950 shadow-sm'
                              : 'bg-white/5 text-slate-400 hover:text-white'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                      <div className="w-16">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={catchupAttendancePct}
                          onChange={(e) => setCatchupAttendancePct(Number(e.target.value) || 0)}
                          className="w-full px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs text-center font-bold focus:outline-none"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      Calibrates course baseline classes held & attended to reflect elapsed weeks.
                    </p>
                  </div>

                  {/* 2. Completed Assignments */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                        <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                        2. Any assignments already submitted / completed?
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setCompletedTasksList([
                            ...completedTasksList,
                            {
                              title: `Assignment ${completedTasksList.length + 1}`,
                              dueDate: formData.semesterStartDate || todayStr,
                              status: 'completed',
                            },
                          ]);
                        }}
                        className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-semibold"
                      >
                        <Plus className="w-3 h-3" /> Add Completed
                      </button>
                    </div>

                    {completedTasksList.length === 0 ? (
                      <p className="text-[10px] text-slate-400 italic">None added in this session.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {completedTasksList.map((t, idx) => (
                          <div key={idx} className="flex items-center gap-1.5 bg-black/30 p-1.5 rounded-lg border border-white/5">
                            <input
                              type="text"
                              placeholder="e.g. Lab Report 1"
                              value={t.title}
                              onChange={(e) => {
                                const updated = [...completedTasksList];
                                updated[idx].title = e.target.value;
                                setCompletedTasksList(updated);
                              }}
                              className="flex-1 px-2 py-1 rounded bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                            />
                            <input
                              type="date"
                              value={t.dueDate}
                              onChange={(e) => {
                                const updated = [...completedTasksList];
                                updated[idx].dueDate = e.target.value;
                                setCompletedTasksList(updated);
                              }}
                              className="w-28 px-1.5 py-1 rounded bg-white/5 border border-white/10 text-white text-[11px] focus:outline-none"
                            />
                            {state.courses.length > 0 && (
                              <select
                                value={t.courseId || ''}
                                onChange={(e) => {
                                  const updated = [...completedTasksList];
                                  updated[idx].courseId = e.target.value || undefined;
                                  setCompletedTasksList(updated);
                                }}
                                className="w-24 px-1.5 py-1 rounded bg-white/5 border border-white/10 text-slate-300 text-[11px] focus:outline-none"
                              >
                                <option value="" className="bg-slate-900">Course</option>
                                {state.courses.map((c) => (
                                  <option key={c.id} value={c.id} className="bg-slate-900">{c.code}</option>
                                ))}
                              </select>
                            )}
                            <button
                              type="button"
                              onClick={() => setCompletedTasksList(completedTasksList.filter((_, i) => i !== idx))}
                              className="p-1 text-slate-400 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 3. Pending Assignments */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                        <ClipboardList className="w-3.5 h-3.5 text-amber-400" />
                        3. Any assignments currently pending or ongoing?
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const inOneWeek = getLocalDateString(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
                          setPendingTasksList([
                            ...pendingTasksList,
                            {
                              title: `Assignment ${pendingTasksList.length + 1}`,
                              dueDate: inOneWeek,
                              priority: 'medium',
                              status: 'todo',
                            },
                          ]);
                        }}
                        className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold"
                      >
                        <Plus className="w-3 h-3" /> Add Pending
                      </button>
                    </div>

                    {pendingTasksList.length === 0 ? (
                      <p className="text-[10px] text-slate-400 italic">None added in this session.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {pendingTasksList.map((t, idx) => (
                          <div key={idx} className="flex flex-col gap-1.5 bg-black/30 p-2 rounded-lg border border-white/5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                placeholder="e.g. Operating Systems Paging Problem"
                                value={t.title}
                                onChange={(e) => {
                                  const updated = [...pendingTasksList];
                                  updated[idx].title = e.target.value;
                                  setPendingTasksList(updated);
                                }}
                                className="flex-1 px-2 py-1 rounded bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                              />
                              <input
                                type="date"
                                value={t.dueDate}
                                onChange={(e) => {
                                  const updated = [...pendingTasksList];
                                  updated[idx].dueDate = e.target.value;
                                  setPendingTasksList(updated);
                                }}
                                className="w-28 px-1.5 py-1 rounded bg-white/5 border border-white/10 text-white text-[11px] focus:outline-none"
                              />
                              <select
                                value={t.priority || 'medium'}
                                onChange={(e) => {
                                  const updated = [...pendingTasksList];
                                  updated[idx].priority = e.target.value as TaskPriority;
                                  setPendingTasksList(updated);
                                }}
                                className="w-20 px-1 py-1 rounded bg-white/5 border border-white/10 text-slate-300 text-[11px] focus:outline-none"
                              >
                                <option value="low" className="bg-slate-900">Low</option>
                                <option value="medium" className="bg-slate-900">Medium</option>
                                <option value="high" className="bg-slate-900">High</option>
                                <option value="urgent" className="bg-slate-900">Urgent</option>
                              </select>
                              {state.courses.length > 0 && (
                                <select
                                  value={t.courseId || ''}
                                  onChange={(e) => {
                                    const updated = [...pendingTasksList];
                                    updated[idx].courseId = e.target.value || undefined;
                                    setPendingTasksList(updated);
                                  }}
                                  className="w-24 px-1.5 py-1 rounded bg-white/5 border border-white/10 text-slate-300 text-[11px] focus:outline-none"
                                >
                                  <option value="" className="bg-slate-900">Course</option>
                                  {state.courses.map((c) => (
                                    <option key={c.id} value={c.id} className="bg-slate-900">{c.code}</option>
                                  ))}
                                </select>
                              )}
                              <button
                                type="button"
                                onClick={() => setPendingTasksList(pendingTasksList.filter((_, i) => i !== idx))}
                                className="p-1 text-slate-400 hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <input
                              type="url"
                              placeholder="Optional LMS submission link (Classroom / Moodle / Drive)"
                              value={t.submissionUrl || ''}
                              onChange={(e) => {
                                const updated = [...pendingTasksList];
                                updated[idx].submissionUrl = e.target.value;
                                setPendingTasksList(updated);
                              }}
                              className="w-full px-2 py-1 rounded bg-white/5 border border-white/10 text-slate-300 text-[11px] focus:outline-none placeholder:text-slate-500"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 4. Conducted Exams */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5 flex-wrap gap-1">
                      <label className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-cyan-400" />
                        4. Which exams have already been conducted?
                        {conductedExamsList.length > 0 && (
                          <span className="text-[10px] text-amber-300/80 font-normal">
                            ({conductedExamsList.filter(e => !e.isResultAwaiting && e.marksObtained != null).length} declared, {conductedExamsList.filter(e => e.isResultAwaiting || e.marksObtained == null).length} awaiting)
                          </span>
                        )}
                      </label>
                      <div className="flex items-center gap-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setConductedExamsList([
                              ...conductedExamsList,
                              {
                                title: `CA ${conductedExamsList.filter(e => e.examCategory === 'ca').length + 1}`,
                                examCategory: 'ca',
                                examDate: formData.semesterStartDate || todayStr,
                                maxMarks: 20,
                                marksObtained: 18,
                                isResultAwaiting: false,
                              },
                            ]);
                          }}
                          className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 font-semibold"
                        >
                          <Plus className="w-3 h-3" /> + Declared CA
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConductedExamsList([
                              ...conductedExamsList,
                              {
                                title: `CA ${conductedExamsList.filter(e => e.examCategory === 'ca').length + 1}`,
                                examCategory: 'ca',
                                examDate: formData.semesterStartDate || todayStr,
                                maxMarks: 20,
                                isResultAwaiting: true,
                              },
                            ]);
                          }}
                          className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold"
                        >
                          <Plus className="w-3 h-3" /> + ⏳ Awaiting CA
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConductedExamsList([
                              ...conductedExamsList,
                              {
                                title: `MTT ${conductedExamsList.filter(e => e.examCategory === 'mtt').length + 1}`,
                                examCategory: 'mtt',
                                examDate: formData.semesterStartDate || todayStr,
                                maxMarks: 30,
                                marksObtained: 24,
                                isResultAwaiting: false,
                              },
                            ]);
                          }}
                          className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 font-semibold"
                        >
                          <Plus className="w-3 h-3" /> + MTT
                        </button>
                      </div>
                    </div>

                    {conductedExamsList.length === 0 ? (
                      <p className="text-[10px] text-slate-400 italic">None added in this session.</p>
                    ) : (
                      <div className="space-y-2">
                        {conductedExamsList.map((e, idx) => (
                          <div key={idx} className="p-2.5 rounded-xl bg-black/40 border border-white/10 space-y-2">
                            {/* Row 1: Title, Category, Course, Delete */}
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                placeholder="Exam title (e.g. CA 1, Mid-Term, Viva)"
                                value={e.title}
                                onChange={(ev) => {
                                  const updated = [...conductedExamsList];
                                  updated[idx].title = ev.target.value;
                                  setConductedExamsList(updated);
                                }}
                                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400/50"
                              />
                              <select
                                value={e.examCategory}
                                onChange={(ev) => {
                                  const updated = [...conductedExamsList];
                                  updated[idx].examCategory = ev.target.value as ExamCategory;
                                  setConductedExamsList(updated);
                                }}
                                className="w-24 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-xs focus:outline-none shrink-0"
                              >
                                <option value="ca" className="bg-slate-900">CA</option>
                                <option value="mtt" className="bg-slate-900">MTT</option>
                                <option value="quiz" className="bg-slate-900">Quiz</option>
                                <option value="viva" className="bg-slate-900">Viva</option>
                                <option value="ett" className="bg-slate-900">ETT</option>
                                <option value="project" className="bg-slate-900">Project</option>
                              </select>
                              {state.courses.length > 0 && (
                                <select
                                  value={e.courseId || ''}
                                  onChange={(ev) => {
                                    const updated = [...conductedExamsList];
                                    updated[idx].courseId = ev.target.value || undefined;
                                    setConductedExamsList(updated);
                                  }}
                                  className="w-24 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-xs focus:outline-none shrink-0"
                                >
                                  <option value="" className="bg-slate-900">Course</option>
                                  {state.courses.map((c) => (
                                    <option key={c.id} value={c.id} className="bg-slate-900">{c.code}</option>
                                  ))}
                                </select>
                              )}
                              <button
                                type="button"
                                onClick={() => setConductedExamsList(conductedExamsList.filter((_, i) => i !== idx))}
                                className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-rose-500/10 rounded-lg transition-colors shrink-0"
                                title="Remove exam"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Row 2: Date, Declared / Awaiting Toggle, Marks */}
                            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-between pt-1 border-t border-white/5 text-xs">
                              <div className="flex items-center gap-2 flex-1 min-w-[140px]">
                                <input
                                  type="date"
                                  value={e.examDate}
                                  onChange={(ev) => {
                                    const updated = [...conductedExamsList];
                                    updated[idx].examDate = ev.target.value;
                                    setConductedExamsList(updated);
                                  }}
                                  className="w-32 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none shrink-0"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = [...conductedExamsList];
                                    const nextState = !updated[idx].isResultAwaiting;
                                    updated[idx].isResultAwaiting = nextState;
                                    if (nextState) {
                                      updated[idx].marksObtained = undefined;
                                    } else if (updated[idx].marksObtained === undefined) {
                                      updated[idx].marksObtained = Math.round((updated[idx].maxMarks || 20) * 0.85);
                                    }
                                    setConductedExamsList(updated);
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all whitespace-nowrap shrink-0 ${
                                    e.isResultAwaiting
                                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                  }`}
                                  title="Toggle whether marks have been declared by faculty"
                                >
                                  {e.isResultAwaiting ? '⏳ Awaiting' : '✅ Declared'}
                                </button>
                              </div>

                              <div className="flex items-center gap-1.5 ml-auto">
                                {!e.isResultAwaiting ? (
                                  <>
                                    <span className="text-[10px] text-slate-400 font-medium">Marks:</span>
                                    <input
                                      type="number"
                                      placeholder="Score"
                                      value={e.marksObtained ?? ''}
                                      onChange={(ev) => {
                                        const updated = [...conductedExamsList];
                                        updated[idx].marksObtained = ev.target.value ? Number(ev.target.value) : undefined;
                                        setConductedExamsList(updated);
                                      }}
                                      className="w-14 px-1.5 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs text-center font-bold focus:outline-none"
                                    />
                                    <span className="text-slate-400 text-xs">/</span>
                                  </>
                                ) : (
                                  <span className="text-[10px] text-amber-400 font-mono px-1">Max:</span>
                                )}
                                <input
                                  type="number"
                                  placeholder="Max"
                                  value={e.maxMarks ?? ''}
                                  onChange={(ev) => {
                                    const updated = [...conductedExamsList];
                                    updated[idx].maxMarks = ev.target.value ? Number(ev.target.value) : undefined;
                                    setConductedExamsList(updated);
                                  }}
                                  className="w-14 px-1.5 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs text-center font-bold focus:outline-none"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Apply Catch-Up Button */}
                  <div className="pt-2 flex items-center justify-between">
                    {catchupSuccess && (
                      <span className="text-xs text-emerald-400 font-semibold flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Calibration applied successfully!
                      </span>
                    )}
                    {!catchupSuccess && <div />}
                    <button
                      type="button"
                      disabled={catchupSaving}
                      onClick={handleApplyCatchup}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md transition-all disabled:opacity-50"
                    >
                      {catchupSaving ? 'Applying...' : 'Apply Calibration to Courses'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                College Min Requirement (%)
              </label>
              <input
                type="number"
                min="50"
                max="100"
                value={formData.collegeMinAttendance || 75}
                onChange={(e) => {
                  const collegeVal = parseInt(e.target.value, 10) || 75;
                  setFormData({
                    ...formData,
                    collegeMinAttendance: collegeVal,
                    // Auto-adjust personal goal if it would fall below college minimum
                    personalGoalAttendance: Math.max(collegeVal, formData.personalGoalAttendance || collegeVal),
                  });
                }}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Personal Attendance Goal (%)
              </label>
              <input
                type="number"
                min={formData.collegeMinAttendance || 75}
                max="100"
                value={formData.personalGoalAttendance || formData.collegeMinAttendance || 75}
                onChange={(e) => {
                  const goalVal = parseInt(e.target.value, 10) || (formData.collegeMinAttendance || 75);
                  setFormData({
                    ...formData,
                    personalGoalAttendance: goalVal,
                    targetAttendance: goalVal,
                  });
                }}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
              />
              <span className="text-[10px] text-amber-400/80 mt-0.5 block">
                Must be ≥ {formData.collegeMinAttendance || 75}% (Defaults to College Min)
              </span>
            </div>
          </div>

          {/* Excused / OD Attendance Credit Policy */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              On-Duty (OD) & Medical Leave Policy
            </label>
            <select
              value={formData.excusedPolicy || 'exemption'}
              onChange={(e) => setFormData({ ...formData, excusedPolicy: e.target.value as 'exemption' | 'credit' })}
              className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
            >
              <option value="exemption" className="bg-slate-900">
                Exemption Mode (Default) — Excused classes excluded from held total (0 penalty)
              </option>
              <option value="credit" className="bg-slate-900">
                Full Credit Mode — Excused classes with approved certificate credited as attended (+1 held, +1 attended)
              </option>
            </select>
            <p className="text-[10px] text-slate-400 mt-1">
              Configure according to your university regulations (e.g. SRM / Amity / Manipal vs VTU / Anna Univ).
            </p>
          </div>

          {/* Quick Switch Security PIN */}
          <div className="p-3.5 rounded-2xl bg-indigo-950/30 border border-indigo-500/20 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-indigo-400" />
                Security & Quick Switch PIN
              </label>
              {formData.pin && (
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, pin: '', requirePinOnSwitch: false })}
                  className="text-[10px] text-rose-400 hover:text-rose-300 font-medium"
                >
                  Remove PIN
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div>
                <input
                  type="password"
                  maxLength={6}
                  placeholder="Set 6-digit PIN (optional)"
                  value={formData.pin || ''}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setFormData({
                      ...formData,
                      pin: cleaned,
                      requirePinOnSwitch: cleaned.length > 0 ? (formData.requirePinOnSwitch ?? true) : false,
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono tracking-widest text-center focus:outline-none placeholder:text-slate-500 placeholder:tracking-normal placeholder:text-xs"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300 select-none">
                <input
                  type="checkbox"
                  checked={Boolean(formData.requirePinOnSwitch)}
                  disabled={!formData.pin}
                  onChange={(e) => setFormData({ ...formData, requirePinOnSwitch: e.target.checked })}
                  className="rounded border-white/20 bg-white/5 text-indigo-500 focus:ring-0 disabled:opacity-40"
                />
                <span>Require PIN when switching to this profile</span>
              </label>
            </div>
            <p className="text-[10px] text-slate-400">
              When enabled, other users on this computer must enter your PIN to view or modify your academic data.
            </p>
          </div>

          {/* SECTION: ACADEMIC GRADING SCALE & TARGET CGPA */}
          <div className="p-4 rounded-2xl bg-cyan-950/30 border border-cyan-500/20 space-y-3.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-cyan-400" />
                Academic Grading Scale & Target CGPA Goal
              </label>
              <span className="text-[10px] font-mono text-cyan-400/80 bg-cyan-500/10 px-2 py-0.5 rounded-full border border-cyan-500/20">
                Universal Scale
              </span>
            </div>

            <div className="space-y-2">
              <label className="block text-[11px] font-medium text-slate-300">
                Institutional Grading System
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPolicyData({ ...policyData, gradingScale: '10-point', targetCgpa: (policyData.targetCgpa ?? 8.5) > 4 ? policyData.targetCgpa : 8.5 })}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all text-left flex items-center gap-2 ${
                    policyData.gradingScale === '10-point'
                      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40 shadow-sm'
                      : 'bg-white/5 text-slate-400 border-white/5 hover:text-white'
                  }`}
                >
                  <Scale className="w-3.5 h-3.5 shrink-0" />
                  <div>
                    <div>10-Point Scale</div>
                    <div className="text-[10px] opacity-70 font-normal">India / Europe (O, A+, A...)</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPolicyData({ ...policyData, gradingScale: '4-point', targetCgpa: (policyData.targetCgpa ?? 3.7) <= 4 ? policyData.targetCgpa : 3.7 })}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all text-left flex items-center gap-2 ${
                    policyData.gradingScale === '4-point'
                      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40 shadow-sm'
                      : 'bg-white/5 text-slate-400 border-white/5 hover:text-white'
                  }`}
                >
                  <Scale className="w-3.5 h-3.5 shrink-0" />
                  <div>
                    <div>4-Point GPA</div>
                    <div className="text-[10px] opacity-70 font-normal">US / Global (A, B, C...)</div>
                  </div>
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-slate-300">
                  Target CGPA Goal
                </label>
                <div className="flex items-center gap-1">
                  {(policyData.gradingScale === '4-point' ? [3.5, 3.7, 3.9] : [8.0, 8.5, 9.0, 9.5]).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setPolicyData({ ...policyData, targetCgpa: val })}
                      className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-semibold transition-colors ${
                        policyData.targetCgpa === val ? 'bg-cyan-500 text-slate-950' : 'bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      {val.toFixed(1)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={policyData.gradingScale === '4-point' ? 4.0 : 10.0}
                  value={policyData.targetCgpa ?? (policyData.gradingScale === '4-point' ? 3.7 : 8.5)}
                  onChange={(e) => setPolicyData({ ...policyData, targetCgpa: parseFloat(e.target.value) || 0 })}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono font-bold focus:outline-none"
                  placeholder={policyData.gradingScale === '4-point' ? 'e.g. 3.75' : 'e.g. 8.50'}
                />
                <span className="absolute right-3 top-2.5 text-xs text-slate-400 font-mono">
                  / {policyData.gradingScale === '4-point' ? '4.00' : '10.00'}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                Used by the Reverse Target Calculator to calculate the minimum exam scores required to hit your goal.
              </p>
            </div>
          </div>

          {/* SECTION: ATTENDANCE MARKS INCENTIVE LADDER */}
          <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-500/20 space-y-3.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-emerald-400" />
                Attendance Marks Incentive Ladder
              </label>
              <button
                type="button"
                onClick={() => setShowLadderPreview(!showLadderPreview)}
                className="text-[10px] font-semibold text-emerald-300 hover:text-emerald-200 flex items-center gap-1 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20"
              >
                {showLadderPreview ? 'Hide Brackets' : 'Preview Brackets'}
                {showLadderPreview ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            </div>

            <p className="text-[11px] text-slate-300">
              Configure how your university awards continuous assessment marks based on student attendance percentages.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                  Max Marks
                </label>
                <input
                  type="number"
                  min="0"
                  max="25"
                  value={policyData.maxAttendanceMarks ?? 5}
                  onChange={(e) => setPolicyData({ ...policyData, maxAttendanceMarks: parseInt(e.target.value, 10) || 0 })}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-center font-bold text-xs focus:outline-none"
                />
                <span className="text-[9px] text-slate-400 block mt-0.5 text-center">0 = un-graded</span>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                  Full Marks (≥ %)
                </label>
                <input
                  type="number"
                  min="75"
                  max="100"
                  value={policyData.fullMarksFloor ?? 90}
                  onChange={(e) => setPolicyData({ ...policyData, fullMarksFloor: parseInt(e.target.value, 10) || 90 })}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-center font-bold text-xs focus:outline-none"
                />
                <span className="text-[9px] text-slate-400 block mt-0.5 text-center">e.g. 90% or 95%</span>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                  Decrement Step
                </label>
                <input
                  type="number"
                  min="1"
                  max="15"
                  value={policyData.decrementStepPct ?? 5}
                  onChange={(e) => setPolicyData({ ...policyData, decrementStepPct: parseInt(e.target.value, 10) || 5 })}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-center font-bold text-xs focus:outline-none"
                />
                <span className="text-[9px] text-slate-400 block mt-0.5 text-center">-1 mark per % drop</span>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                  Internal Pass %
                </label>
                <input
                  type="number"
                  min="20"
                  max="60"
                  value={policyData.internalEligibilityThresholdPct ?? 40}
                  onChange={(e) => setPolicyData({ ...policyData, internalEligibilityThresholdPct: parseInt(e.target.value, 10) || 40 })}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-center font-bold text-xs focus:outline-none"
                />
                <span className="text-[9px] text-slate-400 block mt-0.5 text-center">Eligibility Floor</span>
              </div>
            </div>

            {/* Live Calculated Ladder Preview */}
            {showLadderPreview && (
              <div className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-1.5 animate-in fade-in duration-200">
                <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider block mb-1">
                  Live Attendance Marks Ladder Breakdown
                </span>
                {(() => {
                  const maxM = policyData.maxAttendanceMarks ?? 5;
                  const fullF = policyData.fullMarksFloor ?? 90;
                  const step = policyData.decrementStepPct ?? 5;
                  const debF = formData.collegeMinAttendance || 75;

                  if (maxM === 0) {
                    return <p className="text-xs text-slate-400 italic">Attendance is un-graded (0 marks awarded).</p>;
                  }

                  const tiers: { label: string; marks: number; isFull?: boolean; isDebarred?: boolean }[] = [];
                  tiers.push({ label: `≥ ${fullF}%`, marks: maxM, isFull: true });

                  let currentCeil = fullF;
                  let currentMarks = maxM - 1;
                  while (currentMarks > 0 && (currentCeil - step) >= debF) {
                    const floor = Math.max(debF, currentCeil - step);
                    tiers.push({ label: `${floor}% - ${(currentCeil - 0.1).toFixed(1)}%`, marks: currentMarks });
                    currentCeil = floor;
                    currentMarks--;
                  }

                  tiers.push({ label: `< ${debF}%`, marks: 0, isDebarred: true });

                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-xs">
                      {tiers.map((t, idx) => (
                        <div
                          key={idx}
                          className={`p-1.5 rounded-lg border flex items-center justify-between ${
                            t.isFull
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 font-bold'
                              : t.isDebarred
                              ? 'bg-rose-500/15 border-rose-500/30 text-rose-300 font-bold'
                              : 'bg-white/5 border-white/5 text-slate-300'
                          }`}
                        >
                          <span className="font-mono">{t.label}</span>
                          <span className="font-bold">{t.marks}/{maxM} M</span>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Courses List */}
          <div className="pt-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" />
              Registered Courses ({state.courses.length})
            </h4>

            {state.courses.length > 0 ? (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {state.courses.map((course) => (
                  <div
                    key={course.id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-white/5 border border-white/5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span 
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: course.color }}
                      />
                      <span className="font-mono font-bold text-white">{course.code}</span>
                      <span className="text-slate-300 truncate max-w-[180px]">{course.name}</span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingCourse({ ...course })}
                        className="text-slate-400 hover:text-white p-1 rounded hover:bg-white/10 transition-colors"
                        title="Edit Course Details"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await confirm({
                            title: 'Delete Course?',
                            message: `Delete course ${course.code} and its scheduled slots?`,
                            confirmLabel: 'Delete',
                          });
                          if (ok) {
                            onDeleteCourse(course.id);
                          }
                        }}
                        className="text-slate-500 hover:text-rose-400 p-1 rounded hover:bg-rose-950/30 transition-colors"
                        title="Delete Course"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 italic py-2">
                No courses added yet.
              </p>
            )}
          </div>

          {/* Danger Zone: Reset Data & Account Deletion */}
          <div className="p-4 sm:p-5 rounded-2xl border border-rose-500/30 bg-rose-950/20 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-400 font-bold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Account Management & Danger Zone</span>
              </div>
              <span className="text-[10px] uppercase tracking-wider font-extrabold text-rose-400/80 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20">
                Permanent Actions
              </span>
            </div>
            <p className="text-xs text-rose-200/70 leading-relaxed">
              Delete your student profile, or wipe your schedule to start fresh. Deleting your account completely erases all your courses, attendance history, tasks, exam countdowns, and database records.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleClearData}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 flex items-center gap-1.5 transition-colors"
                title="Wipe schedule and start blank while keeping your account"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Timetable Data
              </button>
              <button
                type="button"
                onClick={handleOpenDeleteModal}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-rose-200 bg-rose-600/30 border border-rose-500/50 hover:bg-rose-600/50 flex items-center gap-1.5 transition-colors shadow-sm"
                title="Permanently remove your account and all data"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Account Permanently
              </button>
            </div>
          </div>

          {/* Footer controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-white/10">
            <div className="flex items-center gap-2 flex-wrap">
              {onOpenVault && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenVault();
                  }}
                  className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1.5 py-1 px-2 rounded-lg hover:bg-indigo-950/30 transition-colors"
                  title="View lifetime degree performance, past semesters, and credits"
                >
                  <Award className="w-3.5 h-3.5" />
                  Academic Vault
                </button>
              )}
              {handleSync && (
                <button
                  type="button"
                  onClick={handleSync}
                  className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1.5 py-1 px-2 rounded-lg hover:bg-emerald-950/30 transition-colors"
                  title="Push and synchronize all current timetable and attendance data into the local SQLite database"
                >
                  <Database className="w-3.5 h-3.5" />
                  Sync to SQLite DB
                </button>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl text-xs font-bold text-white shadow-md flex items-center gap-1.5"
                style={{ backgroundColor: theme.accent }}
              >
                {savedSuccess ? <Check className="w-4 h-4" /> : null}
                {savedSuccess ? 'Saved!' : 'Save Settings'}
              </button>
            </div>
          </div>
        </form>

      </div>

      {/* Permanent Account Deletion Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-70 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div 
            className="w-full max-w-md rounded-3xl p-6 sm:p-7 border border-rose-500/40 shadow-2xl relative bg-slate-950 text-white space-y-4"
          >
            <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <Trash2 className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                Delete Student Account?
              </h3>
              <p className="text-xs text-rose-200/80 mt-1 leading-relaxed">
                This will permanently delete the account for <strong className="text-white">{user.name}</strong> ({user.username || user.email || 'Student'}).
              </p>
              <div className="mt-3 p-3 rounded-xl bg-rose-950/40 border border-rose-500/20 text-[11px] text-rose-300 space-y-1">
                <p className="font-semibold">⚠️ All following data will be erased immediately:</p>
                <ul className="list-disc pl-4 space-y-0.5 text-rose-200/70">
                  <li>All courses, credit definitions, and professors</li>
                  <li>Weekly timetable schedule & custom overrides</li>
                  <li>Every lecture attendance log & OD history</li>
                  <li>Assignments, Kanban tasks, and deadlines</li>
                  <li>Exam schedules, seat numbers, and marks</li>
                  <li>Local SQLite database records & backups</li>
                </ul>
              </div>
            </div>

            {/* Credential Authorization Input */}
            {hasCredentialsForDelete ? (
            <div className={`p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2.5 transition-all ${
              deleteIsShaking ? 'animate-bounce border-rose-500/60 bg-rose-950/30' : ''
            }`}>
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {deleteAuthMode === 'pin' ? 'Enter 6-Digit Security PIN *' : 'Enter Account Password *'}
                  </span>
                </label>
                {user.pin && (user.hasPassword || user.passwordHash) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteAuthMode(deleteAuthMode === 'pin' ? 'password' : 'pin');
                      setDeleteCredentialInput('');
                      setDeleteError('');
                    }}
                    className="text-[10px] text-indigo-400 hover:text-indigo-300 font-semibold"
                  >
                    {deleteAuthMode === 'pin' ? 'Use Password instead' : 'Use PIN instead'}
                  </button>
                )}
              </div>

              {deleteAuthMode === 'pin' ? (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••••"
                  value={deleteCredentialInput}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setDeleteCredentialInput(cleaned);
                    setDeleteError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && deleteCredentialInput.trim() && !deleteVerifying) {
                      e.preventDefault();
                      handleConfirmDelete();
                    }
                  }}
                  autoFocus
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-center font-mono tracking-widest text-base focus:outline-none focus:border-rose-400"
                />
              ) : (
                <input
                  type="password"
                  placeholder="Enter account password"
                  value={deleteCredentialInput}
                  onChange={(e) => {
                    setDeleteCredentialInput(e.target.value);
                    setDeleteError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && deleteCredentialInput.trim() && !deleteVerifying) {
                      e.preventDefault();
                      handleConfirmDelete();
                    }
                  }}
                  autoFocus
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs focus:outline-none focus:border-rose-400"
                />
              )}

              {deleteError && (
                <p className="text-[11px] font-semibold text-rose-400 flex items-center gap-1">
                  <span>⚠️</span> {deleteError}
                </p>
              )}
            </div>
            ) : (
              <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                No PIN or password is configured on this demo/legacy profile. Confirm below to remove it cleanly.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={deleteVerifying}
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 transition-colors"
              >
                Keep Account (Cancel)
              </button>
              <button
                type="button"
                disabled={deleteVerifying || (hasCredentialsForDelete && !deleteCredentialInput.trim())}
                onClick={handleConfirmDelete}
                className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-rose-950/50 transition-all flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deleteVerifying ? 'Verifying & Deleting...' : 'Authorize & Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Course Edit Submodal */}
      {editingCourse && (
        <div className="fixed inset-0 z-60 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div 
            className="w-full max-w-md rounded-3xl p-6 border shadow-2xl relative"
            style={{
              backgroundColor: theme.headerBg,
              borderColor: theme.cardBorder,
            }}
          >
            <button
              onClick={() => setEditingCourse(null)}
              className="absolute right-5 top-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/5"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-lg font-bold mb-4 flex items-center gap-2" style={{ color: theme.textPrimary }}>
              <Edit3 className="w-4 h-4 text-indigo-400" />
              Edit Course Details: {editingCourse.code}
            </h3>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (onUpdateCourse && editingCourse) {
                  onUpdateCourse(editingCourse);
                }
                setEditingCourse(null);
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Code</label>
                  <input
                    type="text"
                    value={editingCourse.code}
                    onChange={(e) => setEditingCourse({ ...editingCourse, code: e.target.value.toUpperCase() })}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono uppercase focus:outline-none"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Subject Name</label>
                  <input
                    type="text"
                    value={editingCourse.name}
                    onChange={(e) => setEditingCourse({ ...editingCourse, name: e.target.value })}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Professor</label>
                  <input
                    type="text"
                    value={editingCourse.professor || ''}
                    onChange={(e) => setEditingCourse({ ...editingCourse, professor: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Default Room</label>
                  <input
                    type="text"
                    value={editingCourse.defaultRoom || ''}
                    onChange={(e) => setEditingCourse({ ...editingCourse, defaultRoom: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Badge Color</label>
                <div className="flex items-center gap-2 flex-wrap">
                  {PRESET_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditingCourse({ ...editingCourse, color: c })}
                      className={`w-6 h-6 rounded-xl transition-transform ${
                        editingCourse.color === c ? 'scale-125 ring-2 ring-white shadow-lg' : 'hover:scale-110 opacity-70'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Credits</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={editingCourse.credits || 3}
                    onChange={(e) => setEditingCourse({ ...editingCourse, credits: parseInt(e.target.value, 10) || 3 })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Target Attendance %</label>
                  <input
                    type="number"
                    min={formData.collegeMinAttendance || 75}
                    max="100"
                    value={editingCourse.attendanceGoal || formData.collegeMinAttendance || 75}
                    onChange={(e) => setEditingCourse({ ...editingCourse, attendanceGoal: parseInt(e.target.value, 10) || (formData.collegeMinAttendance || 75) })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingCourse(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white shadow-md"
                  style={{ backgroundColor: theme.accent }}
                >
                  Save Course
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

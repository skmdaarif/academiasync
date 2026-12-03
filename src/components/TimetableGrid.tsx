import { useState, useMemo } from 'react';
import { 
  DayOfWeek, 
  TimeSlot, 
  StudentData, 
  AttendanceStatus,
  Course,
  ScheduleOverride,
  UserAccount
} from '../types';
import { THEMES } from '../styles/themes';
import { DAYS_ORDER, getTodayDayName, formatTime12h, parseTimeToMinutes, getSlotDurationMultiplier, isHolidayDate, getEffectiveDayOfWeek, getLocalDateString } from '../utils/timeUtils';
import { detectAllClashes } from '../utils/clashDetector';
import { getStoredPreference, setStoredPreference } from '../services/platform';
import { useConfirm } from './ConfirmDialog';
import { 
  Clock, 
  MapPin, 
  User, 
  Plus, 
  Trash2, 
  Edit3, 
  Grid, 
  List, 
  CheckCircle2, 
  XCircle, 
  Sparkles, 
  Search,
  BookOpen,
  X,
  Printer,
  CalendarDays,
  FileText,
  Palmtree,
  ArrowRightLeft,
  AlertTriangle,
  GraduationCap,
  RotateCcw,
  ShieldCheck
} from 'lucide-react';

interface TimetableGridProps {
  user?: UserAccount;
  state: StudentData;
  onOpenAddSlot: () => void;
  onOpenAddCourse: () => void;
  onOpenPdfImport?: () => void;
  onOpenHolidays?: () => void;
  onAddScheduleOverride?: (override: Omit<ScheduleOverride, 'id' | 'createdAt'>) => void;
  onDeleteScheduleOverride?: (overrideId: string) => void;
  onEditSlot: (slot: TimeSlot) => void;
  onDeleteSlot: (slotId: string) => void;
  onUpdateCourse?: (course: Course) => void;
  onDeleteCourse?: (courseId: string) => void;
  onMarkAttendance: (courseId: string, status: AttendanceStatus, date?: string, note?: string, documentRef?: string, durationMultiplier?: number) => void;
  onDeleteAttendanceRecord?: (recordId: string) => void;
  onOpenSettings?: () => void;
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

export function TimetableGrid({
  user,
  state,
  onOpenAddSlot,
  onOpenAddCourse,
  onOpenPdfImport,
  onOpenHolidays,
  onAddScheduleOverride,
  onDeleteScheduleOverride,
  onEditSlot,
  onDeleteSlot,
  onUpdateCourse,
  onDeleteCourse,
  onMarkAttendance,
  onDeleteAttendanceRecord,
  onOpenSettings,
}: TimetableGridProps) {
  const { confirm } = useConfirm();
  const todayName = getTodayDayName(state.scheduleOverrides);
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>(todayName);
  const [viewMode, setViewMode] = useState<'daily' | 'weekly'>('daily');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [showExamOverlay, setShowExamOverlay] = useState(true);

  // Scheduled examination & seating room overlay items
  const scheduledExams = useMemo(() => {
    const list: Array<{
      id: string;
      title: string;
      courseCode: string;
      courseName: string;
      color: string;
      category: string;
      examType?: string;
      date?: string;
      time?: string;
      room?: string;
      seatNumber?: string;
      weightagePct?: number;
      maxMarks?: number;
    }> = [];

    (state.assessments || []).forEach((a) => {
      if (a.examDate || a.roomOrLab || a.seatNumber) {
        const c = state.courses.find((x) => x.id === a.courseId);
        list.push({
          id: a.id,
          title: a.customTitle,
          courseCode: c?.code || 'GEN',
          courseName: c?.name || 'Course',
          color: c?.color || '#6366f1',
          category: a.category,
          examType: a.componentTag,
          date: a.examDate,
          time: a.startTime,
          room: a.roomOrLab,
          seatNumber: a.seatNumber,
          weightagePct: a.weightagePercent,
          maxMarks: a.rawMaxMarks,
        });
      }
    });

    (state.exams || []).forEach((e) => {
      const c = state.courses.find((x) => x.id === e.courseId);
      list.push({
        id: e.id,
        title: e.title,
        courseCode: c?.code || 'GEN',
        courseName: c?.name || 'Course',
        color: c?.color || '#ef4444',
        category: e.examCategory || 'exam',
        examType: e.examType,
        date: e.examDate,
        time: e.startTime,
        room: e.roomOrLab,
        seatNumber: e.seatNumber,
        weightagePct: undefined,
        maxMarks: e.maxMarks || 100,
      });
    });

    return list.sort((a, b) => {
      const da = a.date || '9999-99-99';
      const db = b.date || '9999-99-99';
      return da.localeCompare(db);
    });
  }, [state.assessments, state.exams, state.courses]);

  // Schedule Override State
  const [showDaySwapModal, setShowDaySwapModal] = useState(false);
  const [swapDate, setSwapDate] = useState(getLocalDateString());
  const [swapTargetDay, setSwapTargetDay] = useState<DayOfWeek>('Monday');
  const [swapReason, setSwapReason] = useState('');

  const todayStr = getLocalDateString();
  const isBeforeTermStart = user?.semesterStartDate && todayStr < user.semesterStartDate;
  const daysUntilTermStart = user?.semesterStartDate
    ? Math.ceil((new Date(user.semesterStartDate).getTime() - new Date(todayStr).getTime()) / (1000 * 60 * 60 * 24))
    : 0;
  const activeTodayOverride = state.scheduleOverrides?.find((o) => o.date === todayStr);

  const [daysSpan, setDaysSpan] = useState<'5' | '6' | '7'>(() => {
    const saved = getStoredPreference('timetable_days_span', '');
    if (saved === '5' || saved === '6' || saved === '7') return saved;
    if (state.timeSlots.some((s) => s.day === 'Sunday')) return '7';
    if (state.timeSlots.some((s) => s.day === 'Saturday')) return '6';
    return '5';
  });

  const activeDays: DayOfWeek[] = useMemo(() => {
    if (daysSpan === '5') {
      return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    }
    if (daysSpan === '6') {
      return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    }
    return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  }, [daysSpan]);

  const handleDaysSpanChange = (span: '5' | '6' | '7') => {
    setDaysSpan(span);
    setStoredPreference('timetable_days_span', span);
    const newActive = span === '5'
      ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
      : span === '6'
      ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
      : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    if (!newActive.includes(selectedDay)) {
      setSelectedDay(newActive[0] as DayOfWeek);
    }
  };

  const weekendHiddenSlots = useMemo(() => {
    return state.timeSlots.filter((s) => !activeDays.includes(s.day));
  }, [state.timeSlots, activeDays]);

  const theme = THEMES[state.theme] || THEMES['dark-slate'];
  const courseMap = new Map(state.courses.map((c) => [c.id, c]));

  const clashMap = useMemo(() => {
    return detectAllClashes(state.timeSlots, state.courses);
  }, [state.timeSlots, state.courses]);

  if (state.courses.length === 0) {
    return (
      <div 
        className="rounded-3xl p-10 text-center border shadow-xl"
        style={{
          backgroundColor: theme.cardBg,
          borderColor: theme.cardBorder,
        }}
      >
        <BookOpen className="w-12 h-12 text-amber-400 mx-auto mb-3 opacity-80" />
        <h3 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
          No Courses Registered Yet
        </h3>
        <p className="text-xs sm:text-sm max-w-sm mx-auto mt-1" style={{ color: theme.textSecondary }}>
          You need to register at least one subject before scheduling your weekly class timetable slots.
        </p>
        <div className="flex items-center justify-center gap-3 mt-6 flex-wrap">
          {onOpenPdfImport && (
            <button
              onClick={onOpenPdfImport}
              className="px-5 py-2.5 rounded-xl text-xs font-bold text-white shadow-lg hover:scale-105 transition-all flex items-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600"
            >
              <Sparkles className="w-4 h-4" />
              Auto-Scan Timetable PDF (1-Click)
            </button>
          )}
          <button
            onClick={onOpenAddCourse}
            className="px-5 py-2.5 rounded-xl text-xs font-bold text-slate-200 border border-white/15 bg-white/5 hover:bg-white/10 transition-all flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4 inline" />
            Manually Register Course
          </button>
        </div>
      </div>
    );
  }

  // Filter slots for selected day or all
  const filteredSlots = state.timeSlots.filter((slot) => {
    if (viewMode === 'daily' && slot.day !== selectedDay) return false;
    if (filterType !== 'all' && slot.type !== filterType) return false;
    if (searchQuery.trim()) {
      const course = courseMap.get(slot.courseId);
      const query = searchQuery.toLowerCase();
      const matchCourse = course && (course.name.toLowerCase().includes(query) || course.code.toLowerCase().includes(query));
      const matchRoom = slot.room?.toLowerCase().includes(query);
      const matchProf = course?.professor?.toLowerCase().includes(query);
      return matchCourse || matchRoom || matchProf;
    }
    return true;
  });

  const sortedDailySlots = [...filteredSlots].sort(
    (a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime)
  );

  return (
    <div className="space-y-6">
      
      {/* Schedule Clash Warning Banner */}
      {clashMap.size > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 flex items-center justify-between text-xs gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Schedule Clash Detected:</strong> {Math.ceil(clashMap.size / 2)} overlapping class slot{Math.ceil(clashMap.size / 2) > 1 ? 's' : ''} detected on your timetable. Check the highlighted slots below.
            </span>
          </div>
        </div>
      )}

      {/* Top Controls Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-3xl border"
        style={{
          backgroundColor: theme.cardBg,
          borderColor: theme.cardBorder,
        }}
      >
        {/* Left: View Switcher, Days Span & Search */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center p-1 rounded-2xl bg-white/5 border border-white/5">
            <button
              onClick={() => setViewMode('daily')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                viewMode === 'daily' ? 'text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
              style={{
                backgroundColor: viewMode === 'daily' ? theme.accent : 'transparent',
              }}
            >
              <List className="w-3.5 h-3.5" />
              Daily View
            </button>
            <button
              onClick={() => setViewMode('weekly')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                viewMode === 'weekly' ? 'text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
              style={{
                backgroundColor: viewMode === 'weekly' ? theme.accent : 'transparent',
              }}
            >
              <Grid className="w-3.5 h-3.5" />
              Weekly Matrix
            </button>
          </div>

          {/* 5-day / 6-day / 7-day selector */}
          <div className="flex items-center p-1 rounded-2xl bg-white/5 border border-white/5 text-[11px] font-semibold" title="Cycle through 5-Day (Mon-Fri), 6-Day (Mon-Sat), or 7-Day Week view">
            <button
              type="button"
              onClick={() => handleDaysSpanChange('5')}
              className={`px-2.5 py-1 rounded-xl transition-all ${
                daysSpan === '5' ? 'text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
              style={{
                backgroundColor: daysSpan === '5' ? theme.accent : 'transparent',
              }}
            >
              5 Days
            </button>
            <button
              type="button"
              onClick={() => handleDaysSpanChange('6')}
              className={`px-2.5 py-1 rounded-xl transition-all ${
                daysSpan === '6' ? 'text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
              style={{
                backgroundColor: daysSpan === '6' ? theme.accent : 'transparent',
              }}
            >
              6 Days
            </button>
            <button
              type="button"
              onClick={() => handleDaysSpanChange('7')}
              className={`px-2.5 py-1 rounded-xl transition-all ${
                daysSpan === '7' ? 'text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
              style={{
                backgroundColor: daysSpan === '7' ? theme.accent : 'transparent',
              }}
            >
              7 Days
            </button>
          </div>

          <div className="relative flex-1 sm:w-60">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search course, room, prof..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-400 focus:outline-none focus:border-indigo-400"
            />
          </div>
        </div>

        {/* Right: Slot Type Filter, Print & Add Class Button */}
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/5 border border-white/10 text-white focus:outline-none"
          >
            <option value="all" className="bg-slate-900">All Slot Types</option>
            <option value="Lecture" className="bg-slate-900">Lectures</option>
            <option value="Lab" className="bg-slate-900">Labs & Practicals</option>
            <option value="Tutorial" className="bg-slate-900">Tutorials</option>
            <option value="Seminar" className="bg-slate-900">Seminars</option>
            <option value="Club / Activity" className="bg-slate-900">Clubs / Activities</option>
          </select>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-300 bg-white/5 border border-white/10 hover:text-white hover:bg-white/10 transition-colors"
            title="Print Timetable or Save to PDF"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>

          {onOpenPdfImport && (
            <button
              type="button"
              onClick={onOpenPdfImport}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-indigo-300 bg-indigo-500/10 border border-indigo-500/30 hover:bg-indigo-500/20 hover:text-white transition-colors"
              title="Upload University Timetable PDF to auto-populate courses & slots"
            >
              <FileText className="w-3.5 h-3.5" />
              Scan PDF
            </button>
          )}

          {onOpenHolidays && (
            <button
              type="button"
              onClick={onOpenHolidays}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 hover:text-white transition-colors"
              title="Manage Institutional Holidays & Semester Recess"
            >
              <Palmtree className="w-3.5 h-3.5" />
              Breaks
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowDaySwapModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 hover:text-white transition-colors"
            title="Override Day Order (e.g. Run Monday Timetable on Saturday)"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Day Swap</span>
          </button>

          <button
            onClick={onOpenAddCourse}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-300 bg-white/5 border border-white/10 hover:text-white hover:bg-white/10 transition-colors"
            title="Register New Subject"
          >
            <BookOpen className="w-3.5 h-3.5" />
            + Subject
          </button>

          <button
            onClick={onOpenAddSlot}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-white shadow-md transition-all hover:scale-105"
            style={{
              backgroundColor: theme.accent,
              boxShadow: `0 0 10px ${theme.accentGlow}`,
            }}
          >
            <Plus className="w-4 h-4" />
            Add Class
          </button>
        </div>
      </div>

      {/* Classes Commencement Countdown Banner */}
      {isBeforeTermStart && (
        <div className="p-4 rounded-2xl bg-indigo-950/40 border border-indigo-500/30 flex items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                Classes Start in {daysUntilTermStart} Day{daysUntilTermStart === 1 ? '' : 's'}
                <span className="text-[10px] font-mono font-normal px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300">
                  {user?.semesterStartDate}
                </span>
              </h4>
              <p className="text-xs text-slate-400">
                You can design, import, and configure your course timetable matrix ahead of Day 1.
              </p>
            </div>
          </div>
          {onOpenSettings && (
            <button
              onClick={onOpenSettings}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-indigo-200 text-xs font-bold transition-colors shrink-0"
            >
              Change Dates
            </button>
          )}
        </div>
      )}

      {/* Live Active Schedule Day Order Swap Banner */}
      {activeTodayOverride && (
        <div className="p-3.5 rounded-2xl bg-emerald-950/40 border border-emerald-500/30 flex items-center justify-between gap-3 shadow-md">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                Active Day Order Swap: Following {activeTodayOverride.runDaySchedule}'s Timetable
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-200">
                  {activeTodayOverride.date}
                </span>
              </h4>
              {activeTodayOverride.reason && (
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Reason: {activeTodayOverride.reason}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDaySwapModal(true)}
            className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 underline shrink-0"
          >
            Manage Swaps
          </button>
        </div>
      )}

      {/* Quick Subject Chip Bar with Edit & Delete options */}
      {state.courses.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
          <span className="text-[11px] font-semibold text-slate-400 whitespace-nowrap uppercase tracking-wider flex items-center gap-1">
            <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
            Subjects:
          </span>
          {state.courses.map((course) => (
            <div
              key={course.id}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/5 border border-white/10 hover:border-white/20 transition-all group shrink-0"
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: course.color }}
              />
              <span className="font-mono font-bold text-white text-[11px]">{course.code}</span>
              <span className="text-slate-300 truncate max-w-[120px] text-[11px]">{course.name}</span>

              <button
                type="button"
                onClick={() => setEditingCourse({ ...course })}
                className="text-slate-400 hover:text-white p-0.5 rounded opacity-70 group-hover:opacity-100 transition-opacity ml-1"
                title="Edit Course Details"
              >
                <Edit3 className="w-3 h-3" />
              </button>

              {onDeleteCourse && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await confirm({
                      title: 'Delete Course?',
                      message: `Delete course ${course.code} (${course.name}) and all its timetable class slots?`,
                      confirmLabel: 'Delete',
                    });
                    if (ok) {
                      onDeleteCourse(course.id);
                    }
                  }}
                  className="text-slate-500 hover:text-rose-400 p-0.5 rounded opacity-70 group-hover:opacity-100 transition-opacity"
                  title="Delete Course"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Timetable Examination & Seating Room Overlay */}
      {scheduledExams.length > 0 && (
        <div 
          className="rounded-3xl p-4 sm:p-5 border shadow-xl relative overflow-hidden transition-all backdrop-blur-xl mb-4"
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.04)',
            borderColor: 'rgba(239, 68, 68, 0.25)',
          }}
        >
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-extrabold text-sm sm:text-base text-white tracking-tight">
                    Examination & Seating Room Overlay
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                    {scheduledExams.length} Scheduled
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Timetable overlay with confirmed examination hall, lab, and desk seat numbers.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowExamOverlay(!showExamOverlay)}
              className="text-xs font-semibold px-3 py-1 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 transition-colors"
            >
              {showExamOverlay ? 'Collapse Overlay' : 'Expand Overlay'}
            </button>
          </div>

          {showExamOverlay && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
              {scheduledExams.map((ex) => (
                <div
                  key={ex.id}
                  className="rounded-2xl p-3.5 border bg-slate-900/60 border-white/10 hover:border-rose-500/40 transition-all flex flex-col justify-between gap-3 relative overflow-hidden"
                >
                  <div className="absolute top-0 left-0 bottom-0 w-1 rounded-l-2xl" style={{ backgroundColor: ex.color }} />
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1 pl-2">
                      <span className="font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-white/10 text-slate-300">
                        {ex.courseCode}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {ex.examType && ex.examType !== 'none' && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded uppercase ${
                            ex.examType === 'practical' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sky-500/20 text-sky-300'
                          }`}>
                            {ex.examType}
                          </span>
                        )}
                        <span className="text-[10px] font-semibold text-rose-400 capitalize">
                          {ex.category === 'mid' ? 'Mid-Term' : ex.category === 'end' ? 'End-Term' : ex.category}
                        </span>
                      </div>
                    </div>

                    <h4 className="text-xs font-bold text-white truncate pl-2" title={ex.title}>
                      {ex.title}
                    </h4>
                    <p className="text-[11px] text-slate-400 truncate pl-2 mb-2">
                      {ex.courseName}
                    </p>
                  </div>

                  {/* Seating and Schedule details */}
                  <div className="pt-2 border-t border-white/5 pl-2 grid grid-cols-2 gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 text-slate-300">
                      <CalendarDays className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
                      <span className="truncate">{ex.date || 'Date TBD'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-300">
                      <Clock className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                      <span className="truncate">{ex.time || 'Time TBD'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-300">
                      <MapPin className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                      <span className="truncate font-semibold">{ex.room ? `Room ${ex.room}` : 'Room TBD'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-300">
                      <User className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                      <span className="truncate font-bold text-rose-300">{ex.seatNumber ? `Seat ${ex.seatNumber}` : 'Seat TBD'}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Day Selector Tabs (For Daily Mode) */}
      {viewMode === 'daily' && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
            {activeDays.map((day) => {
              const isSelected = selectedDay === day;
              const isToday = todayName === day;
              const daySlotCount = state.timeSlots.filter((s) => s.day === day).length;

              return (
                <button
                  key={day}
                  onClick={() => setSelectedDay(day)}
                  className={`flex-1 min-w-[105px] py-3 px-3 rounded-2xl border text-center transition-all flex flex-col items-center gap-1 ${
                    isSelected
                      ? 'shadow-lg ring-2 ring-indigo-500/50'
                      : 'hover:bg-white/5 opacity-80'
                  }`}
                  style={{
                    backgroundColor: isSelected ? theme.headerBg : theme.cardBg,
                    borderColor: isSelected ? theme.accent : theme.cardBorder,
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <span className={`text-xs font-bold ${isSelected ? 'text-white' : ''}`} style={{ color: isSelected ? '#ffffff' : theme.textPrimary }}>
                      {day.slice(0, 3)}
                    </span>
                    {isToday && (
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" title="Today" />
                    )}
                  </div>
                  <span className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
                    {daySlotCount} {daySlotCount === 1 ? 'class' : 'classes'}
                  </span>
                </button>
              );
            })}
          </div>

          {weekendHiddenSlots.length > 0 && (
            <div className="flex items-center justify-between px-3.5 py-2 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs">
              <span>Notice: You have {weekendHiddenSlots.length} class{weekendHiddenSlots.length > 1 ? 'es' : ''} on weekend days currently hidden from this view.</span>
              <button
                type="button"
                onClick={() => handleDaysSpanChange('7')}
                className="underline font-bold hover:text-white ml-2"
              >
                Switch to 7-Day View
              </button>
            </div>
          )}
        </div>
      )}

      {/* DAILY VIEW: Timeline Cards */}
      {viewMode === 'daily' && (
        <div className="space-y-4">
          {sortedDailySlots.length > 0 ? (
            sortedDailySlots.map((slot) => {
              const course = courseMap.get(slot.courseId);
              if (!course) return null;

              return (
                <div
                  key={slot.id}
                  className="rounded-3xl p-5 border shadow-md transition-all hover:translate-y-[-2px] flex flex-col md:flex-row md:items-center justify-between gap-4 relative overflow-hidden"
                  style={{
                    backgroundColor: theme.cardBg,
                    borderColor: theme.cardBorder,
                  }}
                >
                  {/* Left Color Accent Bar */}
                  <div 
                    className="absolute left-0 top-0 bottom-0 w-2"
                    style={{ backgroundColor: course.color }}
                  />

                  {/* Class Info */}
                  <div className="pl-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                      <span 
                        className="px-2.5 py-0.5 rounded-lg text-xs font-mono font-bold text-white shadow-sm"
                        style={{ backgroundColor: course.color }}
                      >
                        {course.code}
                      </span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-white/10 text-slate-300">
                        {slot.type}
                      </span>
                      {slot.recurrence && slot.recurrence !== 'all' && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                          {slot.recurrence === 'odd_weeks' ? 'Odd Weeks' : 'Even Weeks'}
                        </span>
                      )}
                      {slot.isOneOff && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          ⚡ Makeup {slot.specificDate ? `(${slot.specificDate})` : ''}
                        </span>
                      )}
                      {slot.batch && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 border border-purple-500/30">
                          {slot.batch}
                        </span>
                      )}
                      {getSlotDurationMultiplier(slot) > 1 && (
                        <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          ⚡ {getSlotDurationMultiplier(slot)} Periods Block
                        </span>
                      )}
                      {slot.notes && (
                        <span className="text-[11px] text-amber-300 bg-amber-950/30 px-2 py-0.5 rounded border border-amber-500/20">
                          📌 {slot.notes}
                        </span>
                      )}
                      {clashMap.has(slot.id) && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/25 text-amber-300 border border-amber-500/40 flex items-center gap-1 shadow-sm">
                          <AlertTriangle className="w-3 h-3 text-amber-400" />
                          <span>Clash: {clashMap.get(slot.id)?.[0]?.clashingCourseCode}</span>
                        </span>
                      )}
                    </div>

                    <h3 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
                      {course.name}
                    </h3>

                    {/* Meta Row: Time, Room, Professor */}
                    <div className="flex flex-wrap items-center gap-4 mt-3 text-xs font-medium" style={{ color: theme.textSecondary }}>
                      <span className="flex items-center gap-1.5 font-mono text-indigo-400">
                        <Clock className="w-4 h-4" />
                        {formatTime12h(slot.startTime)} - {formatTime12h(slot.endTime)}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <MapPin className="w-4 h-4 text-rose-400" />
                        {slot.room || course.defaultRoom || 'Room TBA'}
                      </span>
                      {course.professor && (
                        <span className="flex items-center gap-1.5">
                          <User className="w-4 h-4 text-sky-400" />
                          {course.professor}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions Right */}
                  <div className="flex items-center gap-2 pl-2 md:pl-0 border-t md:border-t-0 pt-3 md:pt-0 border-white/5">
                    {/* Quick Attendance */}
                    {(() => {
                      const todayRec = state.attendanceRecords?.find((r) => r.courseId === course.id && r.date === getLocalDateString());
                      const mult = getSlotDurationMultiplier(slot);
                      if (!todayRec) {
                        return (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              onClick={() => {
                                onMarkAttendance(course.id, 'present', undefined, undefined, undefined, mult);
                              }}
                              className="p-1.5 px-2.5 rounded-xl text-xs font-semibold text-emerald-400 bg-emerald-950/40 border border-emerald-500/30 hover:bg-emerald-900/60 transition-all flex items-center gap-1"
                              title="Log Present"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Present</span>
                            </button>

                            <button
                              onClick={() => {
                                onMarkAttendance(course.id, 'absent', undefined, undefined, undefined, mult);
                              }}
                              className="p-1.5 px-2.5 rounded-xl text-xs font-semibold text-rose-400 bg-rose-950/40 border border-rose-500/30 hover:bg-rose-900/60 transition-all flex items-center gap-1"
                              title="Log Absent / Bunk"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Missed</span>
                            </button>

                            <button
                              onClick={() => {
                                onMarkAttendance(course.id, 'excused', undefined, 'On-Duty (OD)', undefined, mult);
                              }}
                              className="p-1.5 px-2.5 rounded-xl text-xs font-semibold text-amber-300 bg-amber-950/40 border border-amber-500/30 hover:bg-amber-900/60 transition-all flex items-center gap-1"
                              title="Log On-Duty (OD / Medical / Hackathon)"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">OD</span>
                            </button>

                            <button
                              onClick={() => {
                                onMarkAttendance(course.id, 'cancelled', undefined, undefined, undefined, mult);
                              }}
                              className="p-1.5 px-2 rounded-xl text-xs font-semibold text-slate-300 bg-slate-800/80 border border-slate-600/40 hover:bg-slate-700/80 transition-all flex items-center gap-1"
                              title="Class Not Conducted / Holiday / Half-Day (0 safe bunk penalty)"
                            >
                              <span>⚪</span>
                              <span className="hidden sm:inline">Not Held</span>
                            </button>
                          </div>
                        );
                      }
                      const isPresent = todayRec.status === 'present';
                      const isExcused = todayRec.status === 'excused';
                      const isCancelled = todayRec.status === 'cancelled';
                      return (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border flex items-center gap-1 ${
                            isPresent 
                              ? 'text-emerald-300 bg-emerald-950/40 border-emerald-500/30'
                              : isExcused
                              ? 'text-amber-300 bg-amber-950/40 border-amber-500/30'
                              : isCancelled
                              ? 'text-slate-300 bg-slate-800/60 border-slate-600/40'
                              : 'text-rose-300 bg-rose-950/40 border-rose-500/30'
                          }`}>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">
                              {isPresent ? 'Present ✓' : isExcused ? 'On-Duty 🛡️' : isCancelled ? 'Not Held ⚪' : 'Missed ✕'}
                            </span>
                          </span>

                          {/* Quick Switch Buttons */}
                          <div className="flex items-center gap-1 bg-white/5 p-0.5 rounded-xl border border-white/10 text-[10px]">
                            <button
                              onClick={() => onMarkAttendance(course.id, 'present', undefined, undefined, undefined, mult)}
                              className={`px-1.5 py-0.5 rounded font-bold transition-colors ${
                                isPresent ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-emerald-300'
                              }`}
                              title="Switch to Present"
                            >
                              P
                            </button>
                            <button
                              onClick={() => onMarkAttendance(course.id, 'absent', undefined, undefined, undefined, mult)}
                              className={`px-1.5 py-0.5 rounded font-bold transition-colors ${
                                todayRec.status === 'absent' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-rose-300'
                              }`}
                              title="Switch to Missed"
                            >
                              M
                            </button>
                            <button
                              onClick={() => onMarkAttendance(course.id, 'excused', undefined, 'On-Duty (OD)', undefined, mult)}
                              className={`px-1.5 py-0.5 rounded font-bold transition-colors ${
                                isExcused ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-amber-300'
                              }`}
                              title="Switch to OD"
                            >
                              OD
                            </button>
                            <button
                              onClick={() => onMarkAttendance(course.id, 'cancelled', undefined, undefined, undefined, mult)}
                              className={`px-1.5 py-0.5 rounded font-bold transition-colors ${
                                isCancelled ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                              }`}
                              title="Switch to Not Held"
                            >
                              ⚪
                            </button>
                            {onDeleteAttendanceRecord && (
                              <button
                                onClick={() => onDeleteAttendanceRecord(todayRec.id)}
                                className="px-1.5 py-0.5 rounded font-bold text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 transition-colors"
                                title="Reset to Not Marked (Delete entry)"
                              >
                                <RotateCcw className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Edit & Delete */}
                    <button
                      onClick={() => onEditSlot(slot)}
                      className="p-2 rounded-xl border transition-colors hover:bg-white/10"
                      style={{ borderColor: theme.cardBorder, color: theme.textSecondary }}
                      title="Edit slot"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>

                    <button
                      onClick={() => onDeleteSlot(slot.id)}
                      className="p-2 rounded-xl border border-rose-500/20 text-rose-400 hover:bg-rose-950/30 transition-colors"
                      title="Delete slot"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          ) : (
            <div 
              className="rounded-3xl p-10 text-center border"
              style={{
                backgroundColor: theme.cardBg,
                borderColor: theme.cardBorder,
              }}
            >
              <Sparkles className="w-10 h-10 text-indigo-400 mx-auto mb-3 opacity-70" />
              <h3 className="text-base font-bold" style={{ color: theme.textPrimary }}>
                No classes scheduled for {selectedDay}
              </h3>
              <p className="text-xs mt-1 max-w-sm mx-auto" style={{ color: theme.textSecondary }}>
                Click below to add a class period to your {selectedDay} timetable.
              </p>
              <button
                onClick={onOpenAddSlot}
                className="mt-4 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-md transition-transform hover:scale-105"
                style={{ backgroundColor: theme.accent }}
              >
                + Add Class to {selectedDay}
              </button>
            </div>
          )}
        </div>
      )}

      {/* WEEKLY MATRIX VIEW */}
      {viewMode === 'weekly' && (
        <div className="space-y-4">
          {weekendHiddenSlots.length > 0 && (
            <div className="flex items-center justify-between px-3.5 py-2 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs">
              <span>Notice: You have {weekendHiddenSlots.length} class{weekendHiddenSlots.length > 1 ? 'es' : ''} on weekend days currently hidden from this matrix.</span>
              <button
                type="button"
                onClick={() => handleDaysSpanChange('7')}
                className="underline font-bold hover:text-white ml-2"
              >
                Switch to 7-Day View
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {activeDays.map((day) => {
              const daySlots = state.timeSlots
                .filter((s) => s.day === day)
                .sort((a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime));
              const isToday = todayName === day;

            return (
              <div
                key={day}
                className={`rounded-3xl p-5 border flex flex-col justify-between shadow-lg ${
                  isToday ? 'ring-2 ring-indigo-500/40' : ''
                }`}
                style={{
                  backgroundColor: theme.cardBg,
                  borderColor: isToday ? theme.accent : theme.cardBorder,
                }}
              >
                <div>
                  {/* Day Header */}
                  <div className="flex items-center justify-between pb-3 mb-3 border-b"
                    style={{ borderColor: theme.cardBorder }}
                  >
                    <div className="flex items-center gap-2">
                      <h4 className="font-extrabold text-sm" style={{ color: theme.textPrimary }}>
                        {day}
                      </h4>
                      {isToday && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                          TODAY
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-medium" style={{ color: theme.textSecondary }}>
                      {daySlots.length} items
                    </span>
                  </div>

                  {/* Day Slots List */}
                  <div className="space-y-2.5">
                    {daySlots.length > 0 ? (
                      daySlots.map((slot) => {
                        const course = courseMap.get(slot.courseId);
                        if (!course) return null;

                        return (
                          <div
                            key={slot.id}
                            className="p-3 rounded-2xl bg-white/5 border border-white/5 hover:border-white/10 transition-all text-left group relative"
                          >
                            <div className="flex items-center justify-between">
                              <span 
                                className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md text-white"
                                style={{ backgroundColor: course.color }}
                              >
                                {course.code}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                {formatTime12h(slot.startTime)}
                              </span>
                            </div>

                            <p className="text-xs font-bold mt-1.5 line-clamp-1" style={{ color: theme.textPrimary }}>
                              {course.name}
                            </p>

                            <div className="flex items-center justify-between mt-2 text-[10px] gap-1 flex-wrap" style={{ color: theme.textSecondary }}>
                              <span>📍 {slot.room || course.defaultRoom || 'TBA'}</span>
                              <div className="flex items-center gap-1">
                                {slot.recurrence && slot.recurrence !== 'all' && (
                                  <span className="text-[9px] px-1 rounded bg-indigo-500/20 text-indigo-300">
                                    {slot.recurrence === 'odd_weeks' ? 'Odd' : 'Even'}
                                  </span>
                                )}
                                {slot.isOneOff && (
                                  <span className="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300">
                                    ⚡
                                  </span>
                                )}
                                <span className="font-medium text-slate-300">{slot.type}</span>
                              </div>
                            </div>

                            {clashMap.has(slot.id) && (
                              <div className="mt-1 flex items-center gap-1 text-[9px] font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded px-1.5 py-0.5">
                                <AlertTriangle className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                                <span className="truncate">Clash with {clashMap.get(slot.id)?.[0]?.clashingCourseCode}</span>
                              </div>
                            )}

                            {/* Hover Edit/Delete shortcut */}
                            <div className="absolute right-2 top-2 hidden group-hover:flex items-center gap-1 bg-slate-900/90 p-1 rounded-lg border border-white/10">
                              <button
                                onClick={() => onEditSlot(slot)}
                                className="p-1 hover:text-indigo-400 text-slate-400"
                                title="Edit"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                              <button
                                onClick={() => onDeleteSlot(slot.id)}
                                className="p-1 hover:text-rose-400 text-slate-400"
                                title="Delete"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-xs italic py-4 text-center text-slate-500">
                        No scheduled classes
                      </p>
                    )}
                  </div>
                </div>

                <button
                  onClick={() => {
                    setSelectedDay(day);
                    onOpenAddSlot();
                  }}
                  className="mt-4 w-full py-1.5 rounded-xl text-[11px] font-semibold border border-dashed border-white/15 text-slate-400 hover:text-white hover:border-white/30 transition-all"
                >
                  + Add to {day.slice(0, 3)}
                </button>
              </div>
            );
          })}
          </div>
        </div>
      )}

      {/* Edit Course Modal */}
      {editingCourse && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div 
            className="w-full max-w-lg rounded-3xl p-6 sm:p-7 border shadow-2xl relative my-8"
            style={{
              backgroundColor: theme.headerBg,
              borderColor: theme.cardBorder,
            }}
          >
            <button
              onClick={() => setEditingCourse(null)}
              className="absolute right-5 top-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/5 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-white shadow-md"
                style={{ backgroundColor: editingCourse.color || theme.accent }}
              >
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-xl font-bold" style={{ color: theme.textPrimary }}>
                  Edit Subject: {editingCourse.code}
                </h3>
                <p className="text-xs text-slate-400">
                  Update name, professor, classroom location, or theme color.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (onUpdateCourse && editingCourse) {
                  onUpdateCourse(editingCourse);
                }
                setEditingCourse(null);
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Subject Code *
                  </label>
                  <input
                    type="text"
                    value={editingCourse.code}
                    onChange={(e) => setEditingCourse({ ...editingCourse, code: e.target.value.toUpperCase() })}
                    required
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono uppercase focus:outline-none"
                  />
                </div>

                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Subject Name *
                  </label>
                  <input
                    type="text"
                    value={editingCourse.name}
                    onChange={(e) => setEditingCourse({ ...editingCourse, name: e.target.value })}
                    required
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Professor Name
                  </label>
                  <input
                    type="text"
                    value={editingCourse.professor || ''}
                    onChange={(e) => setEditingCourse({ ...editingCourse, professor: e.target.value })}
                    placeholder="e.g. Dr. Turing"
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Default Room
                  </label>
                  <input
                    type="text"
                    value={editingCourse.defaultRoom || ''}
                    onChange={(e) => setEditingCourse({ ...editingCourse, defaultRoom: e.target.value })}
                    placeholder="e.g. Hall 301"
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Color options */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Badge & Accent Color
                </label>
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Credits
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={editingCourse.credits || 3}
                    onChange={(e) => setEditingCourse({ ...editingCourse, credits: parseInt(e.target.value, 10) || 3 })}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Target Attendance (%)
                  </label>
                  <input
                    type="number"
                    min="50"
                    max="100"
                    value={editingCourse.attendanceGoal || 75}
                    onChange={(e) => setEditingCourse({ ...editingCourse, attendanceGoal: parseInt(e.target.value, 10) || 75 })}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-white/10">
                {onDeleteCourse && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirm({
                        title: 'Delete Course?',
                        message: `Delete course ${editingCourse.code} (${editingCourse.name}) and all its scheduled class slots?`,
                        confirmLabel: 'Delete',
                      });
                      if (ok) {
                        onDeleteCourse(editingCourse.id);
                        setEditingCourse(null);
                      }
                    }}
                    className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1.5 py-1 px-2 rounded-lg hover:bg-rose-950/30 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Subject
                  </button>
                )}

                <div className="flex items-center gap-2 ml-auto">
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
                    Save Changes
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Day Order Swap Modal */}
      {showDaySwapModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div 
            className="w-full max-w-md rounded-3xl p-6 border shadow-2xl relative"
            style={{
              backgroundColor: theme.headerBg,
              borderColor: theme.cardBorder,
            }}
          >
            <button
              onClick={() => setShowDaySwapModal(false)}
              className="absolute right-5 top-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/5"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-lg font-bold mb-1 flex items-center gap-2" style={{ color: theme.textPrimary }}>
              <ArrowRightLeft className="w-4 h-4 text-emerald-400" />
              Day Order Swap & Schedule Override
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Override what timetable runs on a specific date (e.g. follow Monday's timetable on Saturday for holiday compensation).
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (onAddScheduleOverride && swapDate) {
                  onAddScheduleOverride({
                    date: swapDate,
                    runDaySchedule: swapTargetDay,
                    reason: swapReason.trim() || undefined,
                  });
                  setSwapReason('');
                  setShowDaySwapModal(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Target Calendar Date *
                </label>
                <input
                  type="date"
                  value={swapDate}
                  onChange={(e) => setSwapDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Timetable Schedule to Run *
                </label>
                <select
                  value={swapTargetDay}
                  onChange={(e) => setSwapTargetDay(e.target.value as DayOfWeek)}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                >
                  {DAYS_ORDER.map((d) => (
                    <option key={d} value={d} className="bg-slate-900">
                      Run {d}'s Timetable
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Reason / Purpose (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Monday Holiday Compensation"
                  value={swapReason}
                  onChange={(e) => setSwapReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDaySwapModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl shadow-md"
                >
                  Apply Day Swap
                </button>
              </div>
            </form>

            {/* Active Overrides List */}
            {state.scheduleOverrides && state.scheduleOverrides.length > 0 && (
              <div className="mt-5 pt-4 border-t border-white/10">
                <h4 className="text-xs font-bold text-slate-300 mb-2">
                  Active Scheduled Swaps ({state.scheduleOverrides.length})
                </h4>
                <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
                  {state.scheduleOverrides.map((ovr) => (
                    <div
                      key={ovr.id}
                      className="p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-bold text-white font-mono">{ovr.date}</span>
                        <span className="text-emerald-400 font-semibold ml-2">→ {ovr.runDaySchedule}</span>
                        {ovr.reason && <p className="text-[10px] text-slate-400 mt-0.5">{ovr.reason}</p>}
                      </div>
                      {onDeleteScheduleOverride && (
                        <button
                          type="button"
                          onClick={() => onDeleteScheduleOverride(ovr.id)}
                          className="p-1 rounded text-rose-400 hover:text-rose-300 hover:bg-rose-950/30 transition-colors"
                          title="Remove swap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}

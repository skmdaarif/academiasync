import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { 
  StudentData, 
  Course, 
  TimeSlot, 
  Task, 
  UserAccount, 
  ThemeKey, 
  AttendanceStatus,
  Exam,
  AcademicHoliday,
  ScheduleOverride,
  MidSemCatchupData,
  UserAttendancePolicy,
  CourseAssessmentScheme,
  AssessmentItem
} from './types';
import { 
  apiFetchStudentData, 
  apiAddCourse, 
  apiUpdateCourse, 
  apiDeleteCourse, 
  apiAddSlot, 
  apiUpdateSlot,
  apiDeleteSlot, 
  apiAddTask, 
  apiUpdateTask, 
  apiDeleteTask, 
  apiAddExam,
  apiUpdateExam,
  apiDeleteExam,
  apiAddHoliday,
  apiDeleteHoliday,
  apiAddScheduleOverride,
  apiDeleteScheduleOverride,
  apiLogAttendance, 
  apiUndoAttendance,
  apiDeleteAttendanceRecord,
  apiUpdateProfile, 
  apiWipeData,
  apiDeleteAccount,
  apiRestoreStudentData,
  apiBackfillSemesters,
  apiPromoteSemester,
  apiApplyMidSemCatchup,
  apiGetSavedProfiles,
  apiSaveAttendancePolicy,
  apiSaveAssessmentScheme,
  apiSaveAssessmentItem,
  apiDeleteAssessmentItem,
  apiCreateSnapshot
} from './services/api';
import { THEMES } from './styles/themes';
import { AuthScreen } from './components/AuthScreen';
import { Header } from './components/Header';
import { LiveHero } from './components/LiveHero';
import { TimetableGrid } from './components/TimetableGrid';
import { EmptyState } from './components/EmptyState';
import { getTodayDayName, getLocalDateString } from './utils/timeUtils';
import { AcademicSemester } from './types';
import { History, TrendingUp } from 'lucide-react';
import { isNativeApp } from './services/platform';

const TaskManager = lazy(() => import('./components/TaskManager').then((m) => ({ default: m.TaskManager })));
const AttendanceCalculator = lazy(() => import('./components/AttendanceCalculator').then((m) => ({ default: m.AttendanceCalculator })));
const AttendanceHistoryModal = lazy(() => import('./components/AttendanceHistoryModal').then((m) => ({ default: m.AttendanceHistoryModal })));
const ExamCountdownHub = lazy(() => import('./components/ExamCountdownHub').then((m) => ({ default: m.ExamCountdownHub })));
const AcademicPerformanceHub = lazy(() => import('./components/AcademicPerformanceHub').then((m) => ({ default: m.AcademicPerformanceHub })));
const HolidayManagerModal = lazy(() => import('./components/HolidayManagerModal').then((m) => ({ default: m.HolidayManagerModal })));
const AddModal = lazy(() => import('./components/AddModal').then((m) => ({ default: m.AddModal })));
const ExportModal = lazy(() => import('./components/ExportModal').then((m) => ({ default: m.ExportModal })));
const CalendarSyncModal = lazy(() => import('./components/CalendarSyncModal').then((m) => ({ default: m.CalendarSyncModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const PdfImportModal = lazy(() => import('./components/PdfImportModal').then((m) => ({ default: m.PdfImportModal })));
const PromoteSemesterModal = lazy(() => import('./components/PromoteSemesterModal').then((m) => ({ default: m.PromoteSemesterModal })));
const AcademicVaultModal = lazy(() => import('./components/AcademicVaultModal').then((m) => ({ default: m.AcademicVaultModal })));
const ProfileSwitcherModal = lazy(() => import('./components/ProfileSwitcherModal').then((m) => ({ default: m.ProfileSwitcherModal })));

const SESSION_KEY = 'academiasync_active_user_v3';
const VIEW_PREF_PREFIX = 'as_view_';
const SEM_PREF_PREFIX = 'as_sem_';
const VALID_VIEWS: StudentData['activeView'][] = ['dashboard', 'timetable', 'tasks', 'attendance', 'exams', 'performance'];
const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

export function App() {
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    try {
      const stored = localStorage.getItem(SESSION_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const [state, setState] = useState<StudentData>({
    courses: [],
    timeSlots: [],
    tasks: [],
    attendanceRecords: [],
    scheduleOverrides: [],
    theme: 'dark-slate',
    activeView: 'dashboard',
  });
  
  // Modals state
  const [addModalType, setAddModalType] = useState<'slot' | 'task' | 'course' | 'exam' | null>(null);
  const [editingSlot, setEditingSlot] = useState<TimeSlot | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showCalendarSyncModal, setShowCalendarSyncModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showAttendanceHistory, setShowAttendanceHistory] = useState(false);
  const [showPdfImportModal, setShowPdfImportModal] = useState(false);
  const [showPromoteModal, setShowPromoteModal] = useState(false);
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [showHolidayModal, setShowHolidayModal] = useState(false);
  const [showProfileSwitcher, setShowProfileSwitcher] = useState(false);
  const [savedProfiles, setSavedProfiles] = useState<UserAccount[]>([]);
  const [selectedSemesterNumber, setSelectedSemesterNumber] = useState<number | null>(() => {
    try {
      if (!currentUser?.id) return null;
      const raw = localStorage.getItem(`${SEM_PREF_PREFIX}${currentUser.id}`);
      const parsed = raw ? parseInt(raw, 10) : NaN;
      return !Number.isNaN(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  });
  const [focusedGradeCourseId, setFocusedGradeCourseId] = useState<string | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' | 'warning' } | null>(null);
  const latestStateRef = useRef<StudentData>(state);
  const justAuthenticatedUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    latestStateRef.current = state;
  }, [state]);

  const showToast = (text: string, type: 'success' | 'error' | 'info' | 'warning' = 'info') => {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  const handleOpenProfileSwitcher = async () => {
    try {
      const profiles = await apiGetSavedProfiles();
      setSavedProfiles(profiles);
      setShowProfileSwitcher(true);
    } catch (err: any) {
      console.error('Failed to load profiles:', err);
      showToast(err?.message || 'Failed to load profiles.', 'error');
    }
  };

  const handleSwitchUser = async (targetUser: UserAccount) => {
    try {
      const data = await apiFetchStudentData(targetUser.id);
      let savedView: StudentData['activeView'] | null = null;
      let savedSem: number | null = null;
      try {
        const rawView = localStorage.getItem(`${VIEW_PREF_PREFIX}${targetUser.id}`) as StudentData['activeView'] | null;
        if (rawView && VALID_VIEWS.includes(rawView)) savedView = rawView;
        const rawSem = localStorage.getItem(`${SEM_PREF_PREFIX}${targetUser.id}`);
        const parsedSem = rawSem ? parseInt(rawSem, 10) : NaN;
        if (!Number.isNaN(parsedSem) && parsedSem > 0) savedSem = parsedSem;
      } catch {
        // Ignore storage errors
      }
      justAuthenticatedUserIdRef.current = targetUser.id;
      setSelectedSemesterNumber(savedSem);
      const nextUser = data.profile ? { ...targetUser, ...data.profile } : targetUser;
      setCurrentUser(nextUser);
      setState({
        ...data,
        activeView: savedView || data.activeView || 'dashboard',
        theme: nextUser.theme || data.theme || 'dark-slate',
      });
      showToast(`Switched profile to ${nextUser.name}`, 'success');
    } catch (err: any) {
      console.error('Failed to switch user:', err);
      showToast(err?.message || 'Failed to load student data', 'error');
    }
  };

  const handleAddNewProfile = () => {
    setShowProfileSwitcher(false);
    setSelectedSemesterNumber(null);
    setCurrentUser(null);
    setState({
      courses: [],
      timeSlots: [],
      tasks: [],
      attendanceRecords: [],
      scheduleOverrides: [],
      theme: 'dark-slate',
      activeView: 'dashboard',
    });
  };

  // Sync active user to session
  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser?.id) return;
    if (justAuthenticatedUserIdRef.current === currentUser.id) {
      justAuthenticatedUserIdRef.current = null;
      return;
    }
    let cancelled = false;
    apiFetchStudentData(currentUser.id)
      .then((data) => {
        if (cancelled) return;
        let savedView: StudentData['activeView'] | null = null;
        try {
          const rawView = localStorage.getItem(`${VIEW_PREF_PREFIX}${currentUser.id}`) as StudentData['activeView'] | null;
          if (rawView && VALID_VIEWS.includes(rawView)) {
            savedView = rawView;
          }
        } catch {
          // Ignore storage error
        }
        if (data.profile) {
          setCurrentUser((prev) =>
            prev && prev.id === data.profile!.id
              ? { ...prev, ...data.profile, staySignedIn: prev.staySignedIn ?? data.profile!.staySignedIn }
              : prev
          );
        }
        setState({
          ...data,
          activeView: savedView || data.activeView || 'dashboard',
        });
      })
      .catch((err: any) => {
        if (cancelled) return;
        console.error('Failed to load student data:', err);
        if (err?.isAuthError) {
          localStorage.removeItem(SESSION_KEY);
          setSessionExpiredNotice(true);
          setCurrentUser(null);
          return;
        }
        showToast(err?.message || 'Failed to load student data from database.', 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  // Automated daily rolling snapshot capture (debounced so rapid course setup settles before snapshotting)
  useEffect(() => {
    if (!currentUser?.id || state.courses.length === 0) return;
    const todayDate = getLocalDateString();
    const lastAutoSnapKey = `as_autosnap_${currentUser.id}_${todayDate}`;
    if (localStorage.getItem(lastAutoSnapKey)) return;

    const timer = setTimeout(() => {
      apiCreateSnapshot(currentUser.id, `Daily Auto-Snapshot (${todayDate})`, latestStateRef.current)
        .then(() => localStorage.setItem(lastAutoSnapKey, 'true'))
        .catch((err) => console.warn('Daily auto-snapshot deferred:', err));
    }, 3000);
    return () => clearTimeout(timer);
  }, [currentUser?.id, state.courses.length]);

  // Automatic Inactivity Logout:
  // Active ONLY in web browser mode when staySignedIn is false.
  // In the offline desktop app (Tauri), accounts never automatically sign out.
  useEffect(() => {
    if (isNativeApp() || !currentUser || currentUser.staySignedIn) return;

    let timeoutId: ReturnType<typeof setTimeout>;

    const resetTimer = () => {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        // Auto-logout after 10 minutes of inactivity
        setCurrentUser(null);
        setState({
          courses: [],
          timeSlots: [],
          tasks: [],
          attendanceRecords: [],
          scheduleOverrides: [],
          theme: 'dark-slate',
          activeView: 'dashboard',
        });
        localStorage.removeItem(SESSION_KEY);
        setSessionExpiredNotice(true);
      }, INACTIVITY_TIMEOUT_MS);
    };

    // User activity listeners
    const activityEvents = [
      'mousedown',
      'mousemove',
      'keydown',
      'scroll',
      'touchstart',
      'click',
      'keypress',
      'visibilitychange',
    ];

    resetTimer();

    const onUserActivity = () => {
      resetTimer();
    };

    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, onUserActivity, { passive: true });
    });

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, onUserActivity);
      });
    };
  }, [currentUser]);

  const currentTheme = THEMES[state.theme] || THEMES['dark-slate'];

  // Update Body style dynamically based on theme
  useEffect(() => {
    if (currentUser) {
      document.body.style.backgroundColor = currentTheme.bodyBg;
      document.body.style.backgroundImage = currentTheme.bgGradient;
    } else {
      document.body.style.backgroundColor = '#070b14';
      document.body.style.backgroundImage = 'none';
    }
  }, [state.theme, currentTheme, currentUser]);

  // If user is not logged in, render Authentication screen
  if (!currentUser) {
    return (
      <AuthScreen
        sessionExpiredNotice={sessionExpiredNotice}
        onAuthenticated={(user, data) => {
          setSessionExpiredNotice(false);
          let savedView: StudentData['activeView'] | null = null;
          try {
            const rawView = localStorage.getItem(`${VIEW_PREF_PREFIX}${user.id}`) as StudentData['activeView'] | null;
            if (rawView && VALID_VIEWS.includes(rawView)) savedView = rawView;
          } catch {
            // Ignore storage errors
          }
          justAuthenticatedUserIdRef.current = user.id;
          setCurrentUser(user);
          setState({
            ...data,
            activeView: savedView || data.activeView || 'dashboard',
          });
        }}
      />
    );
  }

  // View Switcher
  const handleViewChange = (activeView: StudentData['activeView']) => {
    if (currentUser?.id) {
      try {
        localStorage.setItem(`${VIEW_PREF_PREFIX}${currentUser.id}`, activeView);
      } catch {
        // Ignore storage errors
      }
    }
    setState((prev) => ({ ...prev, activeView }));
  };

  const handleSelectSemesterNumber = (semNum: number | null) => {
    setSelectedSemesterNumber(semNum);
    if (currentUser?.id) {
      try {
        if (semNum !== null) {
          localStorage.setItem(`${SEM_PREF_PREFIX}${currentUser.id}`, String(semNum));
        } else {
          localStorage.removeItem(`${SEM_PREF_PREFIX}${currentUser.id}`);
        }
      } catch {
        // Ignore storage errors
      }
    }
  };

  // Theme Switcher
  const handleThemeChange = async (theme: ThemeKey) => {
    setState((prev) => ({ ...prev, theme }));
    try {
      await apiUpdateProfile({ ...currentUser, theme });
    } catch (e) {
      console.error('Failed to save theme preference:', e);
    }
  };

  // Logout Handler
  const handleLogout = () => {
    setSessionExpiredNotice(false);
    setSelectedSemesterNumber(null);
    setCurrentUser(null);
    setState({
      courses: [],
      timeSlots: [],
      tasks: [],
      attendanceRecords: [],
      scheduleOverrides: [],
      theme: 'dark-slate',
      activeView: 'dashboard',
    });
  };

  // Attendance Logger
  const handleMarkAttendance = async (
    courseId: string, 
    status: AttendanceStatus, 
    date?: string, 
    note?: string,
    documentRef?: string,
    durationMultiplier?: number
  ) => {
    try {
      const activeSem = currentUser.activeSemesterNumber || parseInt(String(currentUser.semester).replace(/\D/g, ''), 10) || 1;
      const res = await apiLogAttendance(currentUser.id, courseId, status, date, note, activeSem, documentRef, durationMultiplier);
      setState((prev) => ({
        ...prev,
        courses: prev.courses.map((c) => (c.id === courseId ? { ...c, totalClasses: res.updatedCourse.totalClasses, attendedClasses: res.updatedCourse.attendedClasses } : c)),
        attendanceRecords: [res.record, ...prev.attendanceRecords.filter((r) => r.id !== res.record.id)],
      }));
      const periodsLabel = durationMultiplier && durationMultiplier > 1 ? ` (${durationMultiplier} periods)` : '';
      showToast(`Logged attendance as ${status.toUpperCase()}${periodsLabel}`, 'success');
    } catch (err) {
      console.error('Error logging attendance in database:', err);
      showToast('Failed to log attendance.', 'error');
    }
  };

  const handleAddHoliday = async (holiday: Omit<AcademicHoliday, 'id' | 'createdAt'>) => {
    try {
      const created = await apiAddHoliday({ ...holiday, userId: currentUser.id });
      setState((prev) => ({
        ...prev,
        holidays: [...(prev.holidays || []), created],
      }));
      showToast(`Added holiday: ${created.title}`, 'success');
    } catch (err) {
      console.error('Error adding holiday:', err);
      showToast('Failed to add holiday.', 'error');
    }
  };

  const handleDeleteHoliday = async (holidayId: string) => {
    try {
      await apiDeleteHoliday(holidayId, currentUser.id);
      setState((prev) => ({
        ...prev,
        holidays: (prev.holidays || []).filter((h) => h.id !== holidayId),
      }));
      showToast('Holiday period removed.', 'info');
    } catch (err) {
      console.error('Error removing holiday:', err);
      showToast('Failed to remove holiday.', 'error');
    }
  };

  const handleAddScheduleOverride = async (override: Omit<ScheduleOverride, 'id' | 'createdAt'>) => {
    if (!currentUser) return;
    try {
      const created = await apiAddScheduleOverride({ ...override, userId: currentUser.id });
      setState((prev) => {
        const list = prev.scheduleOverrides || [];
        const filtered = list.filter((o) => o.date !== created.date);
        return {
          ...prev,
          scheduleOverrides: [...filtered, created],
        };
      });
      showToast(`Applied day swap: ${created.date} follows ${created.runDaySchedule} timetable`, 'success');
    } catch (err) {
      console.error('Error applying schedule override:', err);
      showToast('Failed to apply schedule override.', 'error');
    }
  };

  const handleDeleteScheduleOverride = async (overrideId: string) => {
    if (!currentUser) return;
    try {
      await apiDeleteScheduleOverride(overrideId, currentUser.id);
      setState((prev) => ({
        ...prev,
        scheduleOverrides: (prev.scheduleOverrides || []).filter((o) => o.id !== overrideId),
      }));
      showToast('Removed day order override.', 'info');
    } catch (err) {
      console.error('Error deleting schedule override:', err);
      showToast('Failed to remove override.', 'error');
    }
  };

  const handleDeleteAttendanceRecord = async (recordId: string) => {
    try {
      const res = await apiDeleteAttendanceRecord(currentUser.id, recordId);
      setState((prev) => ({
        ...prev,
        courses: res.updatedCourse
          ? prev.courses.map((c) => (c.id === res.updatedCourse!.id ? { ...c, totalClasses: res.updatedCourse!.totalClasses, attendedClasses: res.updatedCourse!.attendedClasses } : c))
          : prev.courses,
        attendanceRecords: prev.attendanceRecords.filter((r) => r.id !== recordId),
      }));
      showToast('Attendance record removed.', 'info');
    } catch (err) {
      console.error('Error deleting attendance record:', err);
      showToast('Failed to delete attendance record.', 'error');
    }
  };

  const handleUndoAttendance = async (courseId: string) => {
    try {
      const res = await apiUndoAttendance(currentUser.id, courseId);
      setState((prev) => ({
        ...prev,
        courses: prev.courses.map((c) => (c.id === courseId ? { ...c, totalClasses: res.updatedCourse.totalClasses, attendedClasses: res.updatedCourse.attendedClasses } : c)),
        attendanceRecords: res.deletedRecordId
          ? prev.attendanceRecords.filter((r) => r.id !== res.deletedRecordId)
          : prev.attendanceRecords,
      }));
      showToast('Undid latest attendance entry.', 'info');
    } catch (err) {
      console.error('Error undoing attendance in database:', err);
      showToast('Failed to undo attendance.', 'error');
    }
  };

  // Slot Handlers
  const handleAddSlot = async (newSlot: Omit<TimeSlot, 'id' | 'userId'>): Promise<boolean> => {
    try {
      const activeSem = currentUser.activeSemesterNumber || parseInt(String(currentUser.semester).replace(/\D/g, ''), 10) || 1;
      const created = await apiAddSlot({ ...newSlot, userId: currentUser.id, semesterNumber: activeSem });
      setState((prev) => ({
        ...prev,
        timeSlots: [...prev.timeSlots, created],
      }));
      showToast('Class slot added to schedule.', 'success');
      return true;
    } catch (err: any) {
      console.error('Error adding slot in database:', err);
      showToast(err?.message || 'Failed to save slot to database.', 'error');
      return false;
    }
  };

  const handleUpdateSlot = async (slot: TimeSlot): Promise<boolean> => {
    try {
      const updated = await apiUpdateSlot(slot);
      setState((prev) => ({
        ...prev,
        timeSlots: prev.timeSlots.map((s) => (s.id === slot.id ? updated : s)),
      }));
      setEditingSlot(null);
      showToast('Class slot updated successfully.', 'success');
      return true;
    } catch (err: any) {
      console.error('Error updating slot in database:', err);
      showToast(err?.message || 'Failed to update class slot.', 'error');
      return false;
    }
  };

  const handleDeleteSlot = async (slotId: string) => {
    try {
      await apiDeleteSlot(slotId, currentUser?.id);
      setState((prev) => ({
        ...prev,
        timeSlots: prev.timeSlots.filter((s) => s.id !== slotId),
      }));
      showToast('Class slot deleted.', 'info');
    } catch (err) {
      console.error('Error deleting slot in database:', err);
      showToast('Failed to delete class slot.', 'error');
    }
  };

  // Helper: map Exam -> Assessment category/componentTag and reverse
  const mapExamCategoryToAssessment = (exam: Exam): { category: AssessmentItem['category']; componentTag: AssessmentItem['componentTag'] } => {
    const category: AssessmentItem['category'] =
      exam.examCategory === 'ett' ? 'end' : exam.examCategory === 'mtt' ? 'mid' : 'continuous';
    const componentTag: AssessmentItem['componentTag'] =
      exam.examType === 'practical' || exam.examCategory === 'viva'
        ? exam.examCategory === 'viva'
          ? 'viva'
          : 'practical'
        : exam.examCategory === 'project'
        ? 'project'
        : 'theory';
    return { category, componentTag };
  };

  const mapAssessmentCategoryToExam = (item: AssessmentItem): { examCategory: Exam['examCategory']; examType: Exam['examType'] } => {
    const examCategory: Exam['examCategory'] =
      item.category === 'end'
        ? 'ett'
        : item.category === 'mid'
        ? 'mtt'
        : item.componentTag === 'viva'
        ? 'viva'
        : item.componentTag === 'project'
        ? 'project'
        : 'ca';
    const examType: Exam['examType'] =
      item.componentTag === 'practical' || item.componentTag === 'viva'
        ? 'practical'
        : item.componentTag === 'project'
        ? 'hybrid'
        : 'theory';
    return { examCategory, examType };
  };

  // Helper: mirror course-linked Task CA scores into AcademicPerformanceHub assessment_items
  const syncTaskCaToAssessment = async (task: Task, existingAssessments: AssessmentItem[]) => {
    if (!currentUser || !task.courseId || !task.caComponentId?.trim() || !task.maxScore) return;
    const linkedId = `taskca_${task.id}`;
    const existing = existingAssessments.find((a) => a.id === linkedId);
    const savedItem = await apiSaveAssessmentItem({
      id: linkedId,
      userId: currentUser.id,
      courseId: task.courseId,
      schemeId: existing?.schemeId,
      category: 'continuous',
      customTitle: task.caComponentId.trim(),
      componentTag: 'general',
      rawMaxMarks: Number(task.maxScore),
      score: task.scoreObtained !== undefined && task.scoreObtained !== null ? Number(task.scoreObtained) : undefined,
      weightagePercent: existing?.weightagePercent,
      examDate: task.dueDate || undefined,
      status: task.scoreObtained !== undefined && task.scoreObtained !== null ? 'declared' : task.status === 'completed' ? 'completed' : 'upcoming',
      semesterNumber: task.semesterNumber || 1,
    });
    setState((prev) => {
      const list = prev.assessments || [];
      const idx = list.findIndex((a) => a.id === savedItem.id);
      return {
        ...prev,
        assessments: idx >= 0 ? list.map((a, i) => (i === idx ? savedItem : a)) : [...list, savedItem],
      };
    });
  };

  // Helper: mirror Exam -> AssessmentItem (updates source item if exam came from Academics via acitem_)
  const syncExamToAssessment = async (exam: Exam, existingAssessments: AssessmentItem[]) => {
    if (!currentUser) return;
    const isFromAcademics = exam.id.startsWith('acitem_');
    const linkedId = isFromAcademics ? exam.id.slice(7) : `exitem_${exam.id}`;
    const existing = existingAssessments.find((a) => a.id === linkedId);
    const resolvedCourseId = exam.courseId || existing?.courseId;
    if (!resolvedCourseId) return;

    const { category, componentTag } = mapExamCategoryToAssessment(exam);

    const savedItem = await apiSaveAssessmentItem({
      id: linkedId,
      userId: currentUser.id,
      courseId: resolvedCourseId,
      schemeId: existing?.schemeId,
      category,
      customTitle: exam.title.trim(),
      componentTag,
      rawMaxMarks: Number(exam.maxMarks) || (category === 'end' ? 100 : category === 'mid' ? 50 : 30),
      score:
        !exam.isResultAwaiting && exam.marksObtained !== undefined && exam.marksObtained !== null
          ? Number(exam.marksObtained)
          : undefined,
      weightagePercent: existing?.weightagePercent,
      isCompulsory: existing?.isCompulsory,
      examDate: exam.examDate || undefined,
      startTime: exam.startTime || undefined,
      endTime: exam.endTime || undefined,
      roomOrLab: exam.roomOrLab || undefined,
      seatNumber: exam.seatNumber || undefined,
      status:
        !exam.isResultAwaiting && exam.marksObtained !== undefined && exam.marksObtained !== null
          ? 'declared'
          : 'upcoming',
      semesterNumber: exam.semesterNumber || existing?.semesterNumber || 1,
    });
    setState((prev) => {
      const list = prev.assessments || [];
      const idx = list.findIndex((a) => a.id === savedItem.id);
      return {
        ...prev,
        assessments: idx >= 0 ? list.map((a, i) => (i === idx ? savedItem : a)) : [...list, savedItem],
      };
    });
  };

  // Helper: mirror AssessmentItem -> Exam (updates source Exam for exitem_, upserts acitem_ otherwise)
  const syncAssessmentToExam = async (item: AssessmentItem, existingExams: Exam[]) => {
    if (!currentUser || item.id.startsWith('taskca_')) return;
    const isFromExams = item.id.startsWith('exitem_');
    const linkedExamId = isFromExams ? item.id.slice(7) : `acitem_${item.id}`;
    const existingExam = existingExams.find((e) => e.id === linkedExamId);

    const shouldSyncToExams =
      isFromExams ||
      item.category === 'mid' ||
      item.category === 'end' ||
      Boolean(item.examDate);

    if (!shouldSyncToExams) {
      if (existingExam) {
        await apiDeleteExam(linkedExamId, currentUser.id);
        setState((prev) => ({
          ...prev,
          exams: (prev.exams || []).filter((e) => e.id !== linkedExamId),
        }));
      }
      return;
    }

    const { examCategory, examType } = mapAssessmentCategoryToExam(item);
    const hasScore = item.score !== undefined && item.score !== null;
    const examPayload = {
      id: linkedExamId,
      userId: currentUser.id,
      courseId: item.courseId,
      title: item.customTitle.trim(),
      examCategory: existingExam && isFromExams ? (item.category === 'mid' ? 'mtt' : item.category === 'end' ? 'ett' : existingExam.examCategory) : examCategory,
      examType,
      examDate: item.examDate || existingExam?.examDate || getLocalDateString(),
      startTime: item.startTime ?? existingExam?.startTime,
      endTime: item.endTime ?? existingExam?.endTime,
      roomOrLab: item.roomOrLab ?? existingExam?.roomOrLab,
      seatNumber: item.seatNumber ?? existingExam?.seatNumber,
      session: existingExam?.session || 'morning',
      maxMarks: Number(item.rawMaxMarks) || existingExam?.maxMarks || 30,
      marksObtained: hasScore ? Number(item.score) : undefined,
      isResultAwaiting: !hasScore && item.status === 'completed',
      syllabusUnits: existingExam?.syllabusUnits,
      allowedMaterials: existingExam?.allowedMaterials,
      semesterNumber: item.semesterNumber || existingExam?.semesterNumber || 1,
      notes: existingExam?.notes,
    };

    const savedExam = existingExam && isFromExams
      ? await apiUpdateExam({ ...existingExam, ...examPayload, id: linkedExamId })
      : await apiAddExam(examPayload);

    setState((prev) => {
      const list = prev.exams || [];
      const idx = list.findIndex((e) => e.id === savedExam.id);
      return {
        ...prev,
        exams: idx >= 0 ? list.map((e, i) => (i === idx ? savedExam : e)) : [...list, savedExam],
      };
    });
  };

  const removeLinkedAssessment = async (linkedId: string) => {
    try {
      await apiDeleteAssessmentItem(linkedId, currentUser?.id);
    } catch (err) {
      console.warn('Linked assessment delete skipped/failed:', err);
    }
    setState((prev) => ({
      ...prev,
      assessments: (prev.assessments || []).filter((a) => a.id !== linkedId),
    }));
  };

  // Task Handlers
  const handleAddTask = async (newTask: Omit<Task, 'id' | 'createdAt' | 'userId'>): Promise<boolean> => {
    try {
      const activeSem = currentUser.activeSemesterNumber || parseInt(String(currentUser.semester).replace(/\D/g, ''), 10) || 1;
      const created = await apiAddTask({ ...newTask, userId: currentUser.id, semesterNumber: activeSem });
      setState((prev) => ({
        ...prev,
        tasks: [created, ...prev.tasks],
      }));
      await syncTaskCaToAssessment(created, latestStateRef.current.assessments || []);
      return true;
    } catch (err: any) {
      console.error('Error creating task in database:', err);
      showToast(err?.message || 'Failed to save task.', 'error');
      return false;
    }
  };

  const handleUpdateTask = async (updatedTask: Task) => {
    try {
      const res = await apiUpdateTask(updatedTask);
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === res.id ? res : t)),
      }));
      if (res.courseId && res.caComponentId?.trim() && res.maxScore) {
        await syncTaskCaToAssessment(res, latestStateRef.current.assessments || []);
      } else {
        await removeLinkedAssessment(`taskca_${res.id}`);
      }
    } catch (err: any) {
      console.error('Error updating task in database:', err);
      showToast(err?.message || 'Failed to update task.', 'error');
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      await apiDeleteTask(taskId, currentUser?.id);
      await removeLinkedAssessment(`taskca_${taskId}`);
      setState((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== taskId),
      }));
    } catch (err: any) {
      console.error('Error deleting task in database:', err);
      showToast(err?.message || 'Failed to delete task.', 'error');
    }
  };

  // Exam Handlers
  const handleAddExam = async (newExam: Omit<Exam, 'id' | 'createdAt'>): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const activeSem = currentUser.activeSemesterNumber || parseInt(String(currentUser.semester).replace(/\D/g, ''), 10) || 1;
      const created = await apiAddExam({ ...newExam, userId: currentUser.id, semesterNumber: activeSem });
      setState((prev) => ({
        ...prev,
        exams: [...(prev.exams || []), created],
      }));
      await syncExamToAssessment(created, latestStateRef.current.assessments || []);
      showToast('Assessment scheduled successfully!', 'success');
      return true;
    } catch (err: any) {
      console.error('Error adding exam:', err);
      showToast(err?.message || 'Failed to schedule exam', 'error');
      return false;
    }
  };

  const handleUpdateExam = async (exam: Exam) => {
    if (!currentUser) return;
    try {
      const updated = await apiUpdateExam(exam);
      setState((prev) => ({
        ...prev,
        exams: (prev.exams || []).map((e) => (e.id === updated.id ? updated : e)),
      }));
      if (updated.courseId || updated.id.startsWith('acitem_')) {
        await syncExamToAssessment(updated, latestStateRef.current.assessments || []);
      } else {
        await removeLinkedAssessment(`exitem_${updated.id}`);
      }
      showToast('Exam updated!', 'info');
    } catch (err: any) {
      console.error('Error updating exam:', err);
      showToast(err?.message || 'Failed to update exam', 'error');
    }
  };

  const handleDeleteExam = async (examId: string) => {
    if (!currentUser) return;
    try {
      await apiDeleteExam(examId, currentUser.id);
      const linkedAssessmentId = examId.startsWith('acitem_') ? examId.slice(7) : `exitem_${examId}`;
      await removeLinkedAssessment(linkedAssessmentId);
      setState((prev) => ({
        ...prev,
        exams: (prev.exams || []).filter((e) => e.id !== examId),
      }));
      showToast('Exam removed', 'info');
    } catch (err: any) {
      console.error('Error deleting exam:', err);
      showToast(err?.message || 'Failed to delete exam', 'error');
    }
  };

  // Course Handlers
  const handleAddCourse = async (newCourse: Omit<Course, 'id' | 'totalClasses' | 'attendedClasses' | 'userId'>): Promise<boolean> => {
    try {
      const activeSem = currentUser.activeSemesterNumber || parseInt(String(currentUser.semester).replace(/\D/g, ''), 10) || 1;
      const created = await apiAddCourse({ ...newCourse, userId: currentUser.id, semesterNumber: activeSem });
      setState((prev) => ({
        ...prev,
        courses: [...prev.courses, created],
      }));
      return true;
    } catch (err: any) {
      console.error('Error adding course in database:', err);
      showToast(err?.message || 'Failed to add course.', 'error');
      return false;
    }
  };

  const handleUpdateCourse = async (updatedCourse: Course) => {
    try {
      const res = await apiUpdateCourse(updatedCourse);
      setState((prev) => ({
        ...prev,
        courses: prev.courses.map((c) => (c.id === res.id ? res : c)),
      }));
    } catch (err: any) {
      console.error('Error updating course in database:', err);
      showToast(err?.message || 'Failed to update course.', 'error');
    }
  };

  const handleDeleteCourse = async (courseId: string) => {
    try {
      await apiDeleteCourse(courseId, currentUser?.id);
      setState((prev) => ({
        ...prev,
        courses: prev.courses.filter((c) => c.id !== courseId),
        timeSlots: prev.timeSlots.filter((s) => s.courseId !== courseId),
        tasks: prev.tasks.map((t) => (t.courseId === courseId ? { ...t, courseId: undefined } : t)),
        exams: (prev.exams || []).filter((e) => e.courseId !== courseId),
        attendanceRecords: (prev.attendanceRecords || []).filter((a) => a.courseId !== courseId),
        assessmentSchemes: (prev.assessmentSchemes || []).filter((s) => s.courseId !== courseId),
        assessments: (prev.assessments || []).filter((a) => a.courseId !== courseId),
      }));
    } catch (err: any) {
      console.error('Error deleting course in database:', err);
      showToast(err?.message || 'Failed to delete course.', 'error');
    }
  };

  // User Profile Handler
  const handleUpdateUser = async (updatedUser: UserAccount) => {
    try {
      const res = await apiUpdateProfile(updatedUser);
      setCurrentUser(res);
    } catch (err: any) {
      console.error('Error updating user profile in database:', err);
      showToast(err?.message || 'Failed to save user profile.', 'error');
    }
  };

  const handleUpdateGoals = async (collegeMin: number, personalGoal: number) => {
    if (currentUser) {
      const updated = {
        ...currentUser,
        collegeMinAttendance: collegeMin,
        personalGoalAttendance: personalGoal,
        targetAttendance: personalGoal,
      };
      await handleUpdateUser(updated);
      // Synchronize and persist any courses that held the uncustomized default target
      const coursesToUpdate = state.courses.filter(
        (c) => !c.attendanceGoal || c.attendanceGoal <= collegeMin
      );
      if (coursesToUpdate.length > 0) {
        await Promise.all(
          coursesToUpdate.map((c) => apiUpdateCourse({ ...c, attendanceGoal: personalGoal }))
        );
      }
      setState((prev) => ({
        ...prev,
        courses: prev.courses.map((c) =>
          !c.attendanceGoal || c.attendanceGoal <= collegeMin
            ? { ...c, attendanceGoal: personalGoal }
            : c
        ),
      }));
    }
  };

  const handleSaveAttendancePolicy = async (policy: UserAttendancePolicy) => {
    if (!currentUser) return;
    try {
      const saved = await apiSaveAttendancePolicy({ ...policy, userId: currentUser.id });
      setState((prev) => ({ ...prev, attendancePolicy: saved }));
      setCurrentUser((prev) => prev ? { ...prev, targetCgpa: saved.targetCgpa, gradingScale: saved.gradingScale } : null);
      showToast('Institutional grading and attendance policy updated.', 'success');
    } catch (err) {
      console.error('Error saving attendance policy:', err);
      showToast('Failed to save policy.', 'error');
    }
  };

  const handleSaveAssessmentScheme = async (scheme: CourseAssessmentScheme) => {
    try {
      const saved = await apiSaveAssessmentScheme({
        ...scheme,
        userId: scheme.userId || currentUser?.id || '',
      });
      setState((prev) => {
        const existing = prev.assessmentSchemes || [];
        const index = existing.findIndex((s) => s.id === saved.id || (s.courseId === saved.courseId && s.semesterNumber === saved.semesterNumber));
        const updated = index >= 0 
          ? existing.map((s, i) => i === index ? saved : s)
          : [...existing, saved];
        return { ...prev, assessmentSchemes: updated };
      });
      showToast('Assessment evaluation rules saved.', 'success');
      return saved;
    } catch (err) {
      console.error('Failed to save assessment scheme', err);
      showToast('Failed to save assessment scheme.', 'error');
    }
  };

  const handleSaveAssessmentItem = async (item: AssessmentItem) => {
    try {
      const saved = await apiSaveAssessmentItem({
        ...item,
        userId: item.userId || currentUser?.id || '',
      });
      setState((prev) => {
        const existing = prev.assessments || [];
        const index = existing.findIndex((a) => a.id === saved.id);
        const updated = index >= 0
          ? existing.map((a, i) => i === index ? saved : a)
          : [...existing, saved];
        return { ...prev, assessments: updated };
      });
      if (saved.id.startsWith('taskca_')) {
        const linkedTask = latestStateRef.current.tasks.find((t) => t.id === saved.id.slice(7));
        if (linkedTask) {
          const syncedTask = await apiUpdateTask({
            ...linkedTask,
            caComponentId: saved.customTitle,
            maxScore: saved.rawMaxMarks,
            scoreObtained: saved.score,
          });
          setState((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) => (t.id === syncedTask.id ? syncedTask : t)),
          }));
        }
      } else {
        await syncAssessmentToExam(saved, latestStateRef.current.exams || []);
      }
      showToast(`Assessment "${item.customTitle}" recorded.`, 'success');
      return saved;
    } catch (err: any) {
      console.error('Failed to save assessment item', err);
      showToast(err?.message || 'Failed to save assessment item.', 'error');
    }
  };

  const handleDeleteAssessmentItem = async (itemId: string) => {
    try {
      await apiDeleteAssessmentItem(itemId, currentUser?.id);
      setState((prev) => ({
        ...prev,
        assessments: (prev.assessments || []).filter((a) => a.id !== itemId),
      }));

      if (itemId.startsWith('taskca_')) {
        const linkedTask = latestStateRef.current.tasks.find((t) => t.id === itemId.slice(7));
        if (linkedTask) {
          const clearedTask = await apiUpdateTask({
            ...linkedTask,
            caComponentId: undefined,
            maxScore: undefined,
            scoreObtained: undefined,
          });
          setState((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) => (t.id === clearedTask.id ? clearedTask : t)),
          }));
        }
      } else {
        const linkedExamId = itemId.startsWith('exitem_') ? itemId.slice(7) : `acitem_${itemId}`;
        const hasLinkedExam = (latestStateRef.current.exams || []).some((e) => e.id === linkedExamId);
        if (hasLinkedExam) {
          await apiDeleteExam(linkedExamId, currentUser?.id);
          setState((prev) => ({
            ...prev,
            exams: (prev.exams || []).filter((e) => e.id !== linkedExamId),
          }));
        }
      }

      showToast('Assessment deleted.', 'success');
    } catch (err: any) {
      console.error('Failed to delete assessment item', err);
      showToast(err?.message || 'Failed to delete assessment item.', 'error');
    }
  };

  const handleApplyMidSemCatchup = async (catchup: MidSemCatchupData) => {
    if (!currentUser) return;
    try {
      const res = await apiApplyMidSemCatchup(currentUser.id, catchup, true);
      if (res.success && res.data) {
        setState(res.data);
        if (catchup.attendancePct != null) {
          setCurrentUser((prev) => prev ? { ...prev, initialAttendancePct: catchup.attendancePct } : null);
        }
        showToast('Mid-semester calibration applied successfully!', 'success');
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to apply calibration.', 'error');
    }
  };

  // Multi-Semester Advancement & Performance Vault Handlers
  const handlePromoteSemester = async (
    nextSemesterNumber: number,
    summary: {
      finalAttendancePct?: number;
      creditsEarned: number;
      sgpa?: number;
      notes?: string;
      newSemesterStartDate?: string;
      newClassesEndDate?: string;
    }
  ) => {
    if (!currentUser) return;
    try {
      const res = await apiPromoteSemester(currentUser.id, nextSemesterNumber, summary);
      if (res.success && res.user && res.data) {
        setCurrentUser(res.user);
        setState(res.data);
        handleSelectSemesterNumber(null);
        localStorage.setItem(SESSION_KEY, JSON.stringify(res.user));
        showToast(`🎉 Promoted to Semester ${nextSemesterNumber}! Welcome to your new semester.`, 'success');
      }
    } catch (err: any) {
      console.error('Promotion error:', err);
      showToast(err.message || 'Failed to promote semester.', 'error');
    }
  };

  const handleUpdateSemesters = async (semesters: AcademicSemester[]) => {
    if (!currentUser) return;
    try {
      const res = await apiBackfillSemesters(currentUser.id, semesters);
      if (res.success) {
        setState((prev) => ({
          ...prev,
          semesters: res.semesters,
        }));
        showToast('Semester performance records updated in Vault.', 'success');
      }
    } catch (err: any) {
      console.error('Update semesters error:', err);
      showToast(err.message || 'Failed to update semester records.', 'error');
    }
  };

  // Clear all data (preserves historical semester vault & attendance policy)
  const handleClearAllData = async () => {
    try {
      await apiWipeData(currentUser.id);
      handleSelectSemesterNumber(null);
      try {
        localStorage.removeItem(`${VIEW_PREF_PREFIX}${currentUser.id}`);
      } catch {
        // Ignore storage errors
      }
      setState((prev) => ({
        ...prev,
        courses: [],
        timeSlots: [],
        tasks: [],
        attendanceRecords: [],
        exams: [],
        holidays: [],
        scheduleOverrides: [],
        assessmentSchemes: [],
        assessments: [],
        activeView: 'dashboard',
      }));
    } catch (err: any) {
      console.error('Error wiping student data:', err);
      showToast(err?.message || 'Failed to erase student data.', 'error');
    }
  };

  // Permanently delete user account
  const handleDeleteAccount = async (credential?: { pin?: string; password?: string }) => {
    if (!currentUser) return;
    try {
      await apiDeleteAccount(currentUser.id, credential, true);
      try {
        localStorage.removeItem(`${VIEW_PREF_PREFIX}${currentUser.id}`);
        localStorage.removeItem(`${SEM_PREF_PREFIX}${currentUser.id}`);
      } catch {
        // Ignore storage errors
      }
      setSavedProfiles((prev) => prev.filter((p) => p.id !== currentUser.id));
      setSelectedSemesterNumber(null);
      setCurrentUser(null);
      setState({
        courses: [],
        timeSlots: [],
        tasks: [],
        attendanceRecords: [],
        exams: [],
        holidays: [],
        scheduleOverrides: [],
        theme: 'dark-slate',
        activeView: 'dashboard',
      });
      localStorage.removeItem(SESSION_KEY);
      setShowSettingsModal(false);
      showToast('Your account and all associated data have been permanently deleted.', 'info');
    } catch (err: any) {
      console.error('Error deleting account:', err);
      showToast(err?.message || 'Failed to delete account. Please try again.', 'error');
      throw err;
    }
  };

  // Permanently delete a profile from ProfileSwitcherModal
  const handleDeleteProfile = async (userId: string, credential?: { pin?: string; password?: string }) => {
    try {
      const isActiveUser = Boolean(currentUser && currentUser.id === userId);
      await apiDeleteAccount(userId, credential, isActiveUser);
      try {
        localStorage.removeItem(`${VIEW_PREF_PREFIX}${userId}`);
        localStorage.removeItem(`${SEM_PREF_PREFIX}${userId}`);
      } catch {
        // Ignore storage errors
      }
      const remainingProfiles = savedProfiles.filter((p) => p.id !== userId);
      setSavedProfiles(remainingProfiles);

      if (isActiveUser) {
        setSelectedSemesterNumber(null);
        if (remainingProfiles.length > 0) {
          const nextUser = remainingProfiles[0];
          const data = await apiFetchStudentData(nextUser.id);
          setCurrentUser(nextUser);
          setState(data);
          localStorage.setItem(SESSION_KEY, JSON.stringify(nextUser));
          showToast(`Account deleted. Switched to ${nextUser.name}.`, 'info');
        } else {
          setCurrentUser(null);
          setState({
            courses: [],
            timeSlots: [],
            tasks: [],
            attendanceRecords: [],
            exams: [],
            holidays: [],
            scheduleOverrides: [],
            theme: 'dark-slate',
            activeView: 'dashboard',
          });
          localStorage.removeItem(SESSION_KEY);
          setShowProfileSwitcher(false);
          showToast('Your account and all associated data have been permanently deleted.', 'info');
        }
      } else {
        showToast('Profile deleted successfully.', 'info');
      }
    } catch (err: any) {
      console.error('Error deleting profile:', err);
      showToast(err?.message || 'Failed to delete profile. Please try again.', 'error');
      throw err;
    }
  };

  // 1-Click Sync Local Data to SQLite Database
  const handleSyncToSQLite = async () => {
    if (!currentUser) return;
    try {
      const res = await apiRestoreStudentData(currentUser.id, state);
      if (res.success) {
        const updatedUser: UserAccount = { ...currentUser, storageMode: 'sqlite' };
        setCurrentUser(updatedUser);
        localStorage.setItem(SESSION_KEY, JSON.stringify(updatedUser));
        showToast('All timetable data & attendance records synchronized to SQLite database!', 'success');
      }
    } catch (err) {
      console.error('Error synchronizing to SQLite:', err);
      showToast('Failed to sync to SQLite database.', 'error');
    }
  };

  // Auto-Scan Timetable PDF Importer Handler
  const handleApplyPdfImport = async (
    newCourses: Course[],
    newSlots: TimeSlot[],
    updatedProfile?: Partial<UserAccount>,
    options?: { replaceExisting?: boolean }
  ): Promise<boolean> => {
    if (!currentUser) return false;

    const activeSem = currentUser.activeSemesterNumber || parseInt(String(currentUser.semester).replace(/\D/g, ''), 10) || 1;
    const otherCourses = state.courses.filter((c) => (c.semesterNumber || 1) !== activeSem);
    const otherSlots = state.timeSlots.filter((s) => (s.semesterNumber || 1) !== activeSem);

    // Code-based matching to prevent regenerating new IDs & preserving existing attendance records & baselines
    const existingActiveCourses = state.courses.filter((c) => (c.semesterNumber || 1) === activeSem);
    const existingActiveSlots = state.timeSlots.filter((s) => (s.semesterNumber || 1) === activeSem);
    const existingCourseByCode = new Map(existingActiveCourses.map((c) => [c.code.trim().toUpperCase(), c]));
    const importedCodeSet = new Set(newCourses.map((c) => c.code.trim().toUpperCase()));
    const idRemap = new Map<string, string>();

    const finalizedCourses: Course[] = [];

    for (const nc of newCourses) {
      const codeKey = nc.code.trim().toUpperCase();
      const existing = existingCourseByCode.get(codeKey);
      if (existing) {
        idRemap.set(nc.id, existing.id);
        finalizedCourses.push({
          ...existing,
          name: nc.name || existing.name,
          professor: nc.professor || existing.professor,
          defaultRoom: nc.defaultRoom || existing.defaultRoom,
          color: existing.color || nc.color,
          credits: nc.credits || existing.credits,
          semesterNumber: activeSem,
        });
      } else {
        let held = nc.baselineClassesHeld || 0;
        let attended = nc.baselineAttendedClasses || 0;
        if (held === 0 && currentUser.initialAttendancePct != null) {
          held = 30;
          attended = Math.round(held * (currentUser.initialAttendancePct / 100));
        }
        finalizedCourses.push({
          ...nc,
          baselineClassesHeld: held,
          baselineAttendedClasses: attended,
          semesterNumber: activeSem,
        });
      }
    }

    const replaceAll = options?.replaceExisting === true;
    const preservedManualCourses = replaceAll
      ? []
      : existingActiveCourses.filter((c) => !importedCodeSet.has(c.code.trim().toUpperCase()));
    const preservedCourseIds = new Set(preservedManualCourses.map((c) => c.id));
    const preservedManualSlots = replaceAll
      ? []
      : existingActiveSlots.filter((s) => preservedCourseIds.has(s.courseId));

    const finalizedSlots: TimeSlot[] = newSlots.map((s) => ({
      ...s,
      courseId: idRemap.get(s.courseId) || s.courseId,
      semesterNumber: activeSem,
    }));

    const mergedState: StudentData = {
      ...state,
      courses: [...otherCourses, ...preservedManualCourses, ...finalizedCourses],
      timeSlots: [...otherSlots, ...preservedManualSlots, ...finalizedSlots],
    };

    try {
      const restored = await apiRestoreStudentData(currentUser.id, mergedState);
      setState((prev) => ({
        ...(restored.data || mergedState),
        activeView: prev.activeView,
      }));
    } catch (err: any) {
      console.error('Failed to sync imported PDF timetable to database:', err);
      showToast(err?.message || 'Failed to save imported timetable to database.', 'error');
      return false;
    }

    if (updatedProfile && Object.keys(updatedProfile).length > 0) {
      const updatedUser: UserAccount = { ...currentUser, ...updatedProfile };
      setCurrentUser(updatedUser);
      localStorage.setItem(SESSION_KEY, JSON.stringify(updatedUser));
      try {
        await apiUpdateProfile(updatedUser);
      } catch (err) {
        console.error('Failed to update student profile from PDF metadata:', err);
      }
    }

    showToast(`Successfully imported ${newCourses.length} courses & ${newSlots.length} timetable slots for Semester ${activeSem}!`, 'success');
    return true;
  };

  const activeSemesterNumber = currentUser?.activeSemesterNumber || parseInt(String(currentUser?.semester).replace(/\D/g, ''), 10) || 1;
  const currentViewSemesterNumber = selectedSemesterNumber ?? activeSemesterNumber;
  const isViewingHistorical = currentViewSemesterNumber !== activeSemesterNumber;

  const viewCourses = state.courses.filter((c) => (c.semesterNumber || 1) === currentViewSemesterNumber);
  const viewSlots = state.timeSlots.filter((s) => (s.semesterNumber || 1) === currentViewSemesterNumber);
  const viewTasks = state.tasks.filter((t) => (t.semesterNumber || 1) === currentViewSemesterNumber);
  const viewAttendance = state.attendanceRecords.filter((a) => (a.semesterNumber || 1) === currentViewSemesterNumber);
  const viewExams = (state.exams || []).filter((e) => (e.semesterNumber || 1) === currentViewSemesterNumber);
  const viewHolidays = (state.holidays || []).filter((h) => (h.semesterNumber || 1) === currentViewSemesterNumber);
  const viewAssessmentSchemes = (state.assessmentSchemes || []).filter((s) => (s.semesterNumber || 1) === currentViewSemesterNumber);
  const viewAssessments = (state.assessments || []).filter((a) => (a.semesterNumber || 1) === currentViewSemesterNumber);

  const viewState: StudentData = {
    ...state,
    courses: viewCourses,
    timeSlots: viewSlots,
    tasks: viewTasks,
    attendanceRecords: viewAttendance,
    exams: viewExams,
    holidays: viewHolidays,
    assessmentSchemes: viewAssessmentSchemes,
    assessments: viewAssessments,
  };

  return (
    <div className="min-h-screen flex flex-col font-sans transition-colors duration-300">
      
      {/* Sticky Top Header */}
      <Header
        user={currentUser}
        state={state}
        selectedSemesterNumber={currentViewSemesterNumber}
        onSelectSemester={(semNum) => handleSelectSemesterNumber(semNum === activeSemesterNumber ? null : semNum)}
        onOpenVault={() => setShowVaultModal(true)}
        onOpenPromoteModal={() => setShowPromoteModal(true)}
        onViewChange={handleViewChange}
        onThemeChange={handleThemeChange}
        onOpenAddModal={(type) => {
          if (isViewingHistorical) {
            showToast(`Viewing historical archive (Semester ${currentViewSemesterNumber}). Switch to active semester in header to add entries.`, 'warning');
            return;
          }
          setAddModalType(type);
        }}
        onOpenExport={() => setShowExportModal(true)}
        onOpenSettings={() => setShowSettingsModal(true)}
        onLogout={handleLogout}
        onOpenProfileSwitcher={handleOpenProfileSwitcher}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">

        {/* Historical Archive Banner */}
        {isViewingHistorical && (
          <div className="mb-6 p-4 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0 font-bold">
                🏛️
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                    Historical Archive View
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold">
                    Semester {currentViewSemesterNumber} (Read-Only)
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  You are viewing preserved timetable matrices, courses, and attendance logs from Semester {currentViewSemesterNumber}.
                </p>
              </div>
            </div>

            <button
              onClick={() => handleSelectSemesterNumber(null)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 shadow-md transition-all shrink-0 flex items-center gap-1.5"
            >
              <span>← Return to Active Semester ({activeSemesterNumber})</span>
            </button>
          </div>
        )}

        {/* Backfilled Semester Performance Notice (if no weekly timetable logged) */}
        {(() => {
          const currentSemRecord = state.semesters?.find((s) => s.semesterNumber === currentViewSemesterNumber);
          if (currentSemRecord && currentSemRecord.status === 'backfilled' && viewCourses.length === 0) {
            return (
              <div className="mb-6 p-5 rounded-2xl bg-indigo-950/40 border border-indigo-500/30">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-indigo-300 flex items-center gap-2">
                    <History className="w-4 h-4 text-indigo-400" />
                    <span>Semester {currentViewSemesterNumber} Performance Snapshot (Backfilled Record)</span>
                  </h3>
                  <button
                    onClick={() => setShowVaultModal(true)}
                    className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold"
                  >
                    Edit in Vault →
                  </button>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  This semester was logged during smart onboarding as a prior completed semester.
                </p>
                <div className="grid grid-cols-3 gap-3 mt-3">
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-[10px] text-slate-400">Attendance</span>
                    <div className="text-base font-bold text-white">
                      {currentSemRecord.finalAttendancePct !== undefined && currentSemRecord.finalAttendancePct !== null
                        ? `${currentSemRecord.finalAttendancePct.toFixed(1)}%`
                        : 'N/A'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-[10px] text-slate-400">Credits Earned</span>
                    <div className="text-base font-bold text-white">{currentSemRecord.creditsEarned} Cr</div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                    <span className="text-[10px] text-slate-400">SGPA</span>
                    <div className="text-base font-bold text-white">{currentSemRecord.sgpa ? currentSemRecord.sgpa.toFixed(2) : '—'}</div>
                  </div>
                </div>
              </div>
            );
          }
          return null;
        })()}
        
        {/* VIEW 1: DASHBOARD */}
        {state.activeView === 'dashboard' && (
          <div>
            <LiveHero
              user={currentUser}
              state={viewState}
              onMarkAttendance={handleMarkAttendance}
              onDeleteAttendanceRecord={handleDeleteAttendanceRecord}
              onViewChange={handleViewChange}
              onOpenHolidays={() => setShowHolidayModal(true)}
              onOpenSettings={() => setShowSettingsModal(true)}
              onOpenAddTask={(courseId) => setAddModalType('task')}
              onOpenAddModal={(type) => {
          if (isViewingHistorical) {
            showToast(`Viewing historical archive (Semester ${currentViewSemesterNumber}). Switch to active semester in header to add entries.`, 'warning');
            return;
          }
          setAddModalType(type);
        }}
            />

            {/* If zero courses, show empty setup state */}
            {viewState.courses.length === 0 ? (
              <EmptyState
                type="courses"
                themeKey={state.theme}
                studentName={currentUser.name}
                onAction={() => setAddModalType('course')}
              />
            ) : (
              <div className="mt-8 space-y-8">
                {/* Daily Schedule Section */}
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-extrabold tracking-tight" style={{ color: currentTheme.textPrimary }}>
                      Today's Lecture Schedule ({getTodayDayName()})
                    </h2>
                    <button
                      onClick={() => handleViewChange('timetable')}
                      className="text-xs font-semibold text-indigo-400 hover:text-indigo-300"
                    >
                      View Weekly Matrix →
                    </button>
                  </div>
                  <TimetableGrid
                    user={currentUser}
                    state={viewState}
                    onOpenAddSlot={() => setAddModalType('slot')}
                    onOpenAddCourse={() => setAddModalType('course')}
                    onOpenHolidays={() => setShowHolidayModal(true)}
                    onAddScheduleOverride={handleAddScheduleOverride}
                    onDeleteScheduleOverride={handleDeleteScheduleOverride}
                    onEditSlot={(slot) => setEditingSlot(slot)}
                    onDeleteSlot={handleDeleteSlot}
                    onUpdateCourse={handleUpdateCourse}
                    onDeleteCourse={handleDeleteCourse}
                    onMarkAttendance={handleMarkAttendance}
                    onDeleteAttendanceRecord={handleDeleteAttendanceRecord}
                    onOpenSettings={() => setShowSettingsModal(true)}
                  />
                </div>

                {/* Task Section */}
                <div className="pt-4">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-extrabold tracking-tight" style={{ color: currentTheme.textPrimary }}>
                      Assignments & Milestones
                    </h2>
                    <button
                      onClick={() => handleViewChange('tasks')}
                      className="text-xs font-semibold text-indigo-400 hover:text-indigo-300"
                    >
                      Open Kanban Board →
                    </button>
                  </div>
                  <TaskManager
                    state={viewState}
                    onAddTask={handleAddTask}
                    onUpdateTask={handleUpdateTask}
                    onDeleteTask={handleDeleteTask}
                    onOpenAddModal={() => setAddModalType('task')}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* VIEW 2: FULL TIMETABLE */}
        {state.activeView === 'timetable' && (
          <div>
            <div className="mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight" style={{ color: currentTheme.textPrimary }}>
                  {isViewingHistorical ? `Semester ${currentViewSemesterNumber} Timetable Archive` : 'My Academic Timetable'}
                </h1>
                <p className="text-xs sm:text-sm mt-1" style={{ color: currentTheme.textSecondary }}>
                  {isViewingHistorical
                    ? `Viewing saved schedule slots and labs from Semester ${currentViewSemesterNumber}.`
                    : 'Manage your weekly lecture halls, lab sessions, and tutorial periods.'}
                </p>
              </div>

              {!isViewingHistorical && (
                <button
                  onClick={() => setShowPromoteModal(true)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md transition-all flex items-center gap-1.5"
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Advance Semester</span>
                </button>
              )}
            </div>
            <TimetableGrid
              user={currentUser}
              state={viewState}
              onOpenAddSlot={() => {
                if (isViewingHistorical) {
                  showToast(`Semester ${currentViewSemesterNumber} is archived (Read-Only). Switch to active semester to add slots.`, 'warning');
                  return;
                }
                setAddModalType('slot');
              }}
              onOpenAddCourse={() => {
                if (isViewingHistorical) {
                  showToast(`Semester ${currentViewSemesterNumber} is archived (Read-Only). Switch to active semester to add courses.`, 'warning');
                  return;
                }
                setAddModalType('course');
              }}
              onOpenPdfImport={() => {
                if (isViewingHistorical) {
                  showToast(`Cannot import timetable into archived Semester ${currentViewSemesterNumber}.`, 'warning');
                  return;
                }
                setShowPdfImportModal(true);
              }}
              onOpenHolidays={() => setShowHolidayModal(true)}
              onAddScheduleOverride={handleAddScheduleOverride}
              onDeleteScheduleOverride={handleDeleteScheduleOverride}
              onEditSlot={(slot) => {
                if (isViewingHistorical) {
                  showToast(`Semester ${currentViewSemesterNumber} records are preserved (Read-Only).`, 'info');
                  return;
                }
                setEditingSlot(slot);
              }}
              onDeleteSlot={(id) => {
                if (isViewingHistorical) {
                  showToast(`Cannot delete archived classes from Semester ${currentViewSemesterNumber}.`, 'warning');
                  return;
                }
                handleDeleteSlot(id);
              }}
              onUpdateCourse={handleUpdateCourse}
              onDeleteCourse={handleDeleteCourse}
              onMarkAttendance={handleMarkAttendance}
              onDeleteAttendanceRecord={handleDeleteAttendanceRecord}
              onOpenSettings={() => setShowSettingsModal(true)}
            />
          </div>
        )}

        {/* VIEW 3: TASKS & KANBAN */}
        {state.activeView === 'tasks' && (
          <Suspense fallback={<div className="py-12 text-center text-xs text-slate-400">Loading tasks...</div>}>
            <div>
              <div className="mb-6">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight" style={{ color: currentTheme.textPrimary }}>
                  Assignment & Task Kanban
                </h1>
                <p className="text-xs sm:text-sm mt-1" style={{ color: currentTheme.textSecondary }}>
                  Keep track of homework deliverables, checklists, and project deadlines for Semester {currentViewSemesterNumber}.
                </p>
              </div>
              <TaskManager
                state={viewState}
                onAddTask={handleAddTask}
                onUpdateTask={handleUpdateTask}
                onDeleteTask={handleDeleteTask}
                onOpenAddModal={() => setAddModalType('task')}
              />
            </div>
          </Suspense>
        )}

        {/* VIEW 4: ATTENDANCE CALCULATOR */}
        {state.activeView === 'attendance' && (
          <Suspense fallback={<div className="py-12 text-center text-xs text-slate-400">Loading attendance engine...</div>}>
            <div>
              <div className="mb-6">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight" style={{ color: currentTheme.textPrimary }}>
                  Attendance & Safe Bunk Engine
                </h1>
                <p className="text-xs sm:text-sm mt-1" style={{ color: currentTheme.textSecondary }}>
                  Real-time percentage calculations and safe bunk margin predictions for Semester {currentViewSemesterNumber}.
                </p>
              </div>
              <AttendanceCalculator
                user={currentUser}
                state={viewState}
                onUpdateUser={handleUpdateUser}
                onUpdateCourse={handleUpdateCourse}
                onDeleteCourse={handleDeleteCourse}
                onUpdateGoals={handleUpdateGoals}
                onMarkAttendance={handleMarkAttendance}
                onUndoAttendance={handleUndoAttendance}
                onOpenAddCourse={() => setAddModalType('course')}
                onOpenHistory={() => setShowAttendanceHistory(true)}
              />
            </div>
          </Suspense>
        )}

        {/* VIEW 5: EXAM COUNTDOWN HUB */}
        {state.activeView === 'exams' && (
          <Suspense fallback={<div className="py-12 text-center text-xs text-slate-400">Loading exam hub...</div>}>
            <div>
              <div className="mb-6">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight" style={{ color: currentTheme.textPrimary }}>
                  Exam & Viva Countdown Hub
                </h1>
                <p className="text-xs sm:text-sm mt-1" style={{ color: currentTheme.textSecondary }}>
                  Live countdown timers and syllabus topic checklists for upcoming college examinations.
                </p>
              </div>
              <ExamCountdownHub
                user={currentUser}
                state={viewState}
                onOpenAddModal={() => setAddModalType('task')}
                onUpdateTask={handleUpdateTask}
                onAddExam={handleAddExam}
                onUpdateExam={handleUpdateExam}
                onDeleteExam={handleDeleteExam}
                onNavigateToGradeHub={(courseId) => {
                  setFocusedGradeCourseId(courseId);
                  handleViewChange('performance');
                }}
              />
            </div>
          </Suspense>
        )}

        {/* VIEW 6: ACADEMIC PERFORMANCE & CGPA OPTIMIZATION HUB */}
        {state.activeView === 'performance' && currentUser && (
          <Suspense fallback={<div className="py-12 text-center text-xs text-slate-400">Loading academic performance hub...</div>}>
            <div>
              <AcademicPerformanceHub
                key={focusedGradeCourseId || 'default'}
                user={currentUser}
                state={viewState}
                initialCourseId={focusedGradeCourseId}
                onSaveAssessmentScheme={handleSaveAssessmentScheme}
                onSaveAssessmentItem={handleSaveAssessmentItem}
                onDeleteAssessmentItem={handleDeleteAssessmentItem}
                onOpenSettings={() => setShowSettingsModal(true)}
                onOpenVault={() => setShowVaultModal(true)}
              />
            </div>
          </Suspense>
        )}

      </main>

      {/* MODALS */}
      <Suspense fallback={null}>
        {(addModalType || editingSlot) && (
          <AddModal
            type={addModalType || 'slot'}
            user={currentUser}
            initialSlot={editingSlot}
            state={viewState}
            defaultTargetAttendance={currentUser.personalGoalAttendance || currentUser.collegeMinAttendance || 75}
            onClose={() => {
              setAddModalType(null);
              setEditingSlot(null);
            }}
            onAddSlot={handleAddSlot}
            onUpdateSlot={handleUpdateSlot}
            onAddTask={handleAddTask}
            onAddCourse={handleAddCourse}
            onAddExam={handleAddExam}
          />
        )}

        {showExportModal && (
          <ExportModal
            user={currentUser}
            state={state}
            onClose={() => setShowExportModal(false)}
            onRestoreState={(restored) => {
              setState(restored);
              handleSelectSemesterNumber(null);
              if (currentUser) {
                const updatedUser: UserAccount = {
                  ...currentUser,
                  activeSemesterNumber: restored.activeSemesterNumber || currentUser.activeSemesterNumber,
                  semester: restored.activeSemesterNumber
                    ? `Semester ${restored.activeSemesterNumber}`
                    : currentUser.semester,
                  theme: restored.theme || currentUser.theme,
                };
                setCurrentUser(updatedUser);
                localStorage.setItem(SESSION_KEY, JSON.stringify(updatedUser));
              }
            }}
            onOpenPdfImport={() => setShowPdfImportModal(true)}
            onOpenCalendarSync={() => setShowCalendarSyncModal(true)}
          />
        )}

        {showCalendarSyncModal && currentUser && (
          <CalendarSyncModal
            user={currentUser}
            state={state}
            onClose={() => setShowCalendarSyncModal(false)}
          />
        )}

        {showPdfImportModal && (
          <PdfImportModal
            user={currentUser}
            state={state}
            onClose={() => setShowPdfImportModal(false)}
            onApplyImport={handleApplyPdfImport}
          />
        )}

        {showPromoteModal && (
          <PromoteSemesterModal
            user={currentUser}
            state={state}
            onClose={() => setShowPromoteModal(false)}
            onPromote={handlePromoteSemester}
            onOpenPdfScanner={() => setShowPdfImportModal(true)}
          />
        )}

        {showHolidayModal && (
          <HolidayManagerModal
            state={state}
            onClose={() => setShowHolidayModal(false)}
            onAddHoliday={handleAddHoliday}
            onDeleteHoliday={handleDeleteHoliday}
          />
        )}

        {showVaultModal && (
          <AcademicVaultModal
            user={currentUser}
            state={state}
            onClose={() => setShowVaultModal(false)}
            onSelectSemesterForViewing={(semNum) => handleSelectSemesterNumber(semNum === activeSemesterNumber ? null : semNum)}
            onUpdateSemesters={handleUpdateSemesters}
            onOpenPromoteModal={() => setShowPromoteModal(true)}
          />
        )}

        {showSettingsModal && (
          <SettingsModal
            user={currentUser}
            state={state}
            onClose={() => setShowSettingsModal(false)}
            onUpdateUser={handleUpdateUser}
            onSaveAttendancePolicy={handleSaveAttendancePolicy}
            onUpdateCourse={handleUpdateCourse}
            onDeleteCourse={handleDeleteCourse}
            onClearAllData={handleClearAllData}
            onDeleteAccount={handleDeleteAccount}
            onSyncToSQLite={handleSyncToSQLite}
            onOpenVault={() => setShowVaultModal(true)}
            onApplyMidSemCatchup={handleApplyMidSemCatchup}
          />
        )}

        {showAttendanceHistory && (
          <AttendanceHistoryModal
            state={viewState}
            onClose={() => setShowAttendanceHistory(false)}
            onLogAttendance={handleMarkAttendance}
            onDeleteRecord={handleDeleteAttendanceRecord}
          />
        )}

        {showProfileSwitcher && currentUser && (
          <ProfileSwitcherModal
            currentUser={currentUser}
            allUsers={savedProfiles}
            themeKey={state.theme}
            onClose={() => setShowProfileSwitcher(false)}
            onSwitchUser={handleSwitchUser}
            onAddNewProfile={handleAddNewProfile}
            onDeleteProfile={handleDeleteProfile}
          />
        )}
      </Suspense>

      {/* Toast Notification Banner */}
      {toastMessage && (
        <div className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-2xl shadow-2xl border text-xs font-bold flex items-center gap-2 transition-all ${
          toastMessage.type === 'success'
            ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/40 shadow-emerald-900/30'
            : toastMessage.type === 'error'
            ? 'bg-rose-950/90 text-rose-300 border-rose-500/40 shadow-rose-900/30'
            : toastMessage.type === 'warning'
            ? 'bg-amber-950/90 text-amber-300 border-amber-500/40 shadow-amber-900/30'
            : 'bg-slate-900/90 text-white border-white/20'
        }`}>
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Footer */}
      <footer className="mt-auto py-6 border-t text-center text-xs"
        style={{ borderColor: currentTheme.cardBorder, color: currentTheme.textSecondary }}
      >
        <p className="font-medium">
          AcademiaSync v3.0.0 • Connected to Local SQLite Database • Student: {currentUser.name} ({currentUser.collegeName})
        </p>
      </footer>

    </div>
  );
}

export default App;

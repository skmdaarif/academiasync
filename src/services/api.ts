import { 
  UserAccount, 
  StudentData, 
  Course, 
  TimeSlot, 
  Task, 
  AttendanceStatus, 
  AttendanceRecord, 
  AcademicSemester, 
  AdmissionType, 
  Exam, 
  AcademicHoliday, 
  ScheduleOverride, 
  MidSemCatchupData,
  CourseAssessmentScheme,
  AssessmentItem,
  UserAttendancePolicy,
  LocalSnapshot
} from '../types';
import { getLocalDateString } from '../utils/timeUtils';
import { isNativeApp } from './platform';
import bcrypt from 'bcryptjs';
import { hashPassword } from './auth';
import {
  nativeGetUsers,
  nativeSaveUser,
  nativeDeleteUser,
  nativeFetchStudentData,
  nativeAddCourse,
  nativeUpdateCourse,
  nativeDeleteCourse,
  nativeAddTimeSlot,
  nativeUpdateTimeSlot,
  nativeDeleteTimeSlot,
  nativeAddTask,
  nativeUpdateTask,
  nativeDeleteTask,
  nativeLogAttendance,
  nativeDeleteAttendanceRecord,
  nativeUndoAttendance,
  nativeAddExam,
  nativeUpdateExam,
  nativeDeleteExam,
  nativeAddHoliday,
  nativeDeleteHoliday,
  nativeAddScheduleOverride,
  nativeDeleteScheduleOverride,
  nativeUpdateProfile,
  nativeWipeData,
  nativeRestoreStudentData,
  nativeBackfillSemesters,
  nativePromoteSemester,
  nativeApplyMidSemCatchup,
  nativeSaveAssessmentScheme,
  nativeDeleteAssessmentScheme,
  nativeSaveAssessmentItem,
  nativeDeleteAssessmentItem,
  nativeSaveAttendancePolicy,
  nativeCreateSnapshot,
  nativeGetSnapshots,
  nativeRestoreSnapshot,
  nativeDeleteSnapshot,
  nativeVerifyUserCredential
} from './nativeDb';

const API_BASE = '/api';
const TOKEN_KEY = 'academiasync_auth_token';
const LOCAL_STORAGE_DATA_PREFIX = 'academiasync_local_data_';
const LOCAL_USERS_KEY = 'academiasync_local_users_v2';
const ACTIVE_USER_SESSION_KEY = 'academiasync_active_user_v3';

function getActiveSessionUserId(fallback: string = 'local_user'): string {
  try {
    if (typeof window !== 'undefined') {
      const raw = localStorage.getItem(ACTIVE_USER_SESSION_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed?.id && typeof parsed.id === 'string') return parsed.id;
    }
  } catch {
    // Ignore parse error
  }
  return fallback;
}

async function buildServerRejectionError(res: Response, defaultMsg: string): Promise<Error> {
  const errJson = await res.json().catch(() => ({}));
  const err = new Error(errJson.error || `${defaultMsg} (HTTP ${res.status})`);
  (err as any).status = res.status;
  (err as any).isServerRejection = true;
  (err as any).isAuthError = res.status === 401 || res.status === 403;
  return err;
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = getAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

// ----------------------------------------------------------------------------
// Local Storage Fallback Engine
// ----------------------------------------------------------------------------
export function getLocalUsers(): UserAccount[] {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function getLocalUser(userId: string): UserAccount | undefined {
  return getLocalUsers().find((u) => u.id === userId);
}

export function saveLocalUser(user: UserAccount) {
  try {
    const users = getLocalUsers().filter((u) => u.id !== user.id && (!user.email || u.email !== user.email) && (!user.username || u.username !== user.username));
    users.push(user);
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  } catch {
    // Ignore
  }
}

export function getLocalStudentData(userId: string): StudentData {
  try {
    const raw = localStorage.getItem(`${LOCAL_STORAGE_DATA_PREFIX}${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!parsed.exams) parsed.exams = [];
      if (!parsed.holidays) parsed.holidays = [];
      if (!parsed.scheduleOverrides) parsed.scheduleOverrides = [];
      return parsed;
    }
  } catch {
    // Ignore
  }
  return {
    courses: [],
    timeSlots: [],
    tasks: [],
    attendanceRecords: [],
    semesters: [],
    exams: [],
    holidays: [],
    scheduleOverrides: [],
    activeSemesterNumber: 1,
    theme: 'dark-slate',
    activeView: 'dashboard',
  };
}

export function saveLocalStudentData(userId: string, data: StudentData) {
  try {
    localStorage.setItem(`${LOCAL_STORAGE_DATA_PREFIX}${userId}`, JSON.stringify(data));
  } catch {
    // Ignore
  }
}

// ----------------------------------------------------------------------------
// API Endpoints with Automatic Local Fallback
// ----------------------------------------------------------------------------

export async function apiCheckHealth(): Promise<{ isOnline: boolean; mode: 'sqlite' | 'local'; message?: string }> {
  if (isNativeApp()) {
    return { isOnline: true, mode: 'sqlite', message: 'Tauri Native SQLite Engine' };
  }
  try {
    const res = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { isOnline: false, mode: 'local' };
    const json = await res.json();
    return { isOnline: true, mode: json.mode || 'local', message: json.message };
  } catch {
    return { isOnline: false, mode: 'local' };
  }
}

export interface RegisterPayload {
  name: string;
  email?: string;
  username?: string;
  password?: string;
  pin?: string;
  requirePinOnSwitch?: boolean;
  country: string;
  collegeName: string;
  branch: string;
  degreeType: string;
  semester: string;
  targetAttendance?: number;
  collegeMinAttendance?: number;
  personalGoalAttendance?: number;
  staySignedIn?: boolean;
  admissionType?: AdmissionType;
  semesterStartDate?: string;
  classesEndDate?: string;
  backfilledSemesters?: AcademicSemester[];
  midSemCatchup?: MidSemCatchupData;
}

export async function apiRegister(payload: RegisterPayload): Promise<{ success: boolean; error?: string; token?: string; user?: UserAccount; data?: StudentData; mode: 'sqlite' | 'local' }> {
  const hashedPassword = payload.password ? bcrypt.hashSync(payload.password, 10) : undefined;
  const cleanUsername = payload.username ? payload.username.trim() : undefined;
  const cleanEmail = payload.email ? payload.email.trim().toLowerCase() : undefined;

  if (isNativeApp()) {
    try {
      const existingUsers = await nativeGetUsers();
      if (cleanUsername && existingUsers.some((u) => u.username === cleanUsername)) {
        return { success: false, error: 'That username is already taken. Choose another.', mode: 'sqlite' };
      }
      if (cleanEmail && existingUsers.some((u) => u.email?.toLowerCase() === cleanEmail)) {
        return { success: false, error: 'An account with this email already exists.', mode: 'sqlite' };
      }

      const localId = `u_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const parsedSem = parseInt(String(payload.semester).replace(/\D/g, ''), 10) || 1;
      const admissionType = payload.admissionType || (parsedSem > 1 ? 'continuing' : 'fresh');

      const newUserWithHash: UserAccount = {
        id: localId,
        name: payload.name.trim(),
        email: cleanEmail,
        username: cleanUsername,
        passwordHash: hashedPassword,
        hasPassword: Boolean(hashedPassword),
        country: payload.country || 'India',
        collegeName: payload.collegeName || 'University',
        branch: payload.branch || 'Computer Science',
        degreeType: payload.degreeType || 'B.Tech / B.E.',
        semester: payload.semester || `Semester ${parsedSem}`,
        totalSemesters: 8,
        admissionType,
        activeSemesterNumber: parsedSem,
        semesterStartDate: payload.semesterStartDate,
        classesEndDate: payload.classesEndDate,
        collegeMinAttendance: payload.collegeMinAttendance || payload.targetAttendance || 75,
        personalGoalAttendance: payload.personalGoalAttendance || Math.max(85, payload.collegeMinAttendance || payload.targetAttendance || 75),
        targetAttendance: payload.collegeMinAttendance || payload.targetAttendance || 75,
        theme: 'dark-slate',
        staySignedIn: payload.staySignedIn ?? true,
        pin: payload.pin,
        requirePinOnSwitch: Boolean(payload.pin),
        storageMode: 'sqlite',
      };

      await nativeSaveUser(newUserWithHash);
      const { passwordHash: _omitted, ...safeUser } = newUserWithHash;

      const activeSemRecord: AcademicSemester = {
        id: `sem_${Date.now()}_${parsedSem}`,
        userId: localId,
        semesterNumber: parsedSem,
        title: payload.semester || `Semester ${parsedSem}`,
        status: 'active',
        creditsEarned: 0,
        startDate: payload.semesterStartDate || getLocalDateString(),
      };
      const semestersToSave =
        payload.backfilledSemesters && payload.backfilledSemesters.length > 0
          ? [...payload.backfilledSemesters.filter((s) => s.semesterNumber !== parsedSem), activeSemRecord]
          : [activeSemRecord];
      await nativeBackfillSemesters(localId, semestersToSave);

      if (payload.midSemCatchup) {
        await nativeApplyMidSemCatchup(localId, payload.midSemCatchup);
      }

      const data = await nativeFetchStudentData(localId);
      return {
        success: true,
        user: safeUser,
        data,
        mode: 'sqlite',
      };
    } catch (err: any) {
      console.error('Native registration error:', err);
      return { success: false, error: err?.message || 'Failed to save account in SQLite database.', mode: 'sqlite' };
    }
  }

  try {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (res.ok && json.success) {
      if (json.token) setAuthToken(json.token);
      return { ...json, mode: 'sqlite' };
    }
    if (res.status === 400 || res.status === 409) {
      return { success: false, error: json.error, mode: 'sqlite' };
    }
  } catch {
    // Network or server down: fallback to local storage
  }

  // Local Storage Account Creation Fallback
  const existingLocal = getLocalUsers();
  if (cleanUsername && existingLocal.some((u) => u.username === cleanUsername)) {
    return { success: false, error: 'That username is already taken. Choose another.', mode: 'local' };
  }
  if (cleanEmail && existingLocal.some((u) => u.email?.toLowerCase() === cleanEmail)) {
    return { success: false, error: 'An account with this email already exists.', mode: 'local' };
  }

  const localId = `local_${Date.now()}`;
  const parsedSem = parseInt(String(payload.semester).replace(/\D/g, ''), 10) || 1;
  const admissionType = payload.admissionType || (parsedSem > 1 ? 'continuing' : 'fresh');

  const localUser: UserAccount = {
    id: localId,
    name: payload.name.trim(),
    email: cleanEmail,
    username: cleanUsername,
    passwordHash: hashedPassword,
    hasPassword: Boolean(hashedPassword),
    country: payload.country || 'India',
    collegeName: payload.collegeName || 'University',
    branch: payload.branch || 'Computer Science',
    degreeType: payload.degreeType || 'B.Tech / B.E.',
    semester: payload.semester || `Semester ${parsedSem}`,
    totalSemesters: 8,
    admissionType,
    activeSemesterNumber: parsedSem,
    semesterStartDate: payload.semesterStartDate,
    classesEndDate: payload.classesEndDate,
    collegeMinAttendance: payload.collegeMinAttendance || payload.targetAttendance || 75,
    personalGoalAttendance: payload.personalGoalAttendance || Math.max(85, payload.collegeMinAttendance || payload.targetAttendance || 75),
    targetAttendance: payload.collegeMinAttendance || payload.targetAttendance || 75,
    theme: 'dark-slate',
    staySignedIn: payload.staySignedIn ?? true,
    pin: payload.pin,
    requirePinOnSwitch: Boolean(payload.pin),
    storageMode: 'local',
  };

  const initialSemesters: AcademicSemester[] = [];
  if (Array.isArray(payload.backfilledSemesters) && payload.backfilledSemesters.length > 0) {
    initialSemesters.push(...payload.backfilledSemesters);
  }
  initialSemesters.push({
    id: `sem_${Date.now()}_${parsedSem}`,
    userId: localId,
    semesterNumber: parsedSem,
    title: payload.semester || `Semester ${parsedSem}`,
    status: 'active',
    creditsEarned: 0,
    startDate: getLocalDateString(),
  });

  const blankData: StudentData = {
    ...getLocalStudentData(localId),
    semesters: initialSemesters,
    activeSemesterNumber: parsedSem,
  };

  if (payload.midSemCatchup) {
    if (payload.midSemCatchup.attendancePct != null) {
      localUser.initialAttendancePct = payload.midSemCatchup.attendancePct;
    }
    if (payload.midSemCatchup.completedTasks?.length) {
      for (const t of payload.midSemCatchup.completedTasks) {
        blankData.tasks.push({
          id: `t_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          userId: localId,
          title: t.title.trim(),
          dueDate: t.dueDate || getLocalDateString(),
          dueTime: t.dueTime || '23:59',
          priority: 'medium',
          status: 'completed',
          category: 'assignment',
          semesterNumber: parsedSem,
          createdAt: new Date().toISOString(),
        });
      }
    }
    if (payload.midSemCatchup.pendingTasks?.length) {
      for (const t of payload.midSemCatchup.pendingTasks) {
        blankData.tasks.push({
          id: `t_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          userId: localId,
          title: t.title.trim(),
          dueDate: t.dueDate || getLocalDateString(),
          dueTime: t.dueTime || '23:59',
          priority: t.priority || 'medium',
          status: t.status || 'todo',
          category: 'assignment',
          submissionUrl: t.submissionUrl,
          semesterNumber: parsedSem,
          createdAt: new Date().toISOString(),
        });
      }
    }
    if (payload.midSemCatchup.conductedExams?.length) {
      if (!blankData.exams) blankData.exams = [];
      if (!blankData.assessments) blankData.assessments = [];
      for (const e of payload.midSemCatchup.conductedExams) {
        const isAwaiting = Boolean(e.isResultAwaiting);
        const examId = `ex_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        const examDateVal = e.examDate || getLocalDateString();
        const examCat = e.examCategory || 'mtt';
        const examTyp = e.examType || 'theory';
        blankData.exams.push({
          id: examId,
          userId: localId,
          courseId: e.courseId || undefined,
          title: e.title.trim(),
          examCategory: examCat,
          examType: examTyp,
          examDate: examDateVal,
          maxMarks: e.maxMarks,
          marksObtained: !isAwaiting ? e.marksObtained : undefined,
          isResultAwaiting: isAwaiting,
          semesterNumber: parsedSem,
          notes: 'Conducted prior to onboarding',
          createdAt: new Date().toISOString(),
        });
        if (e.courseId) {
          const assessCat = examCat === 'ett' ? 'end' : examCat === 'mtt' ? 'mid' : 'continuous';
          const compTag =
            examTyp === 'practical' || examCat === 'viva'
              ? (examCat === 'viva' ? 'viva' : 'practical')
              : examCat === 'project'
              ? 'project'
              : 'theory';
          blankData.assessments.push({
            id: `exitem_${examId}`,
            userId: localId,
            courseId: e.courseId,
            category: assessCat,
            customTitle: e.title.trim(),
            componentTag: compTag,
            rawMaxMarks: e.maxMarks ?? 30,
            score: !isAwaiting ? e.marksObtained : undefined,
            weightagePercent: assessCat === 'continuous' ? 12.5 : undefined,
            examDate: examDateVal,
            status: !isAwaiting && e.marksObtained !== undefined ? 'declared' : 'completed',
            semesterNumber: parsedSem,
            createdAt: new Date().toISOString(),
          });
        }
      }
    }
  }

  saveLocalUser(localUser);
  saveLocalStudentData(localId, blankData);

  return {
    success: true,
    user: localUser,
    data: blankData,
    mode: 'local',
  };
}

export async function apiLogin(identifier: string, password: string, staySignedIn?: boolean): Promise<{ success: boolean; error?: string; token?: string; user?: UserAccount; data?: StudentData; mode: 'sqlite' | 'local' }> {
  const raw = identifier.trim();
  const normalizedLower = raw.toLowerCase();

  if (isNativeApp()) {
    try {
      const users = await nativeGetUsers();
      // Case-sensitive exact match on username, or case-insensitive match on legacy email:
      const matched = users.find((u) => u.username === raw || (u.email && u.email.toLowerCase() === normalizedLower));
      if (!matched) {
        return {
          success: false,
          error: 'Account not found in local database. Please create an account or check your username.',
          mode: 'sqlite',
        };
      }
      if (matched.hasPassword) {
        const check = await nativeVerifyUserCredential(matched.id, { password });
        if (!check.success) {
          return { success: false, error: 'Incorrect password. Please try again.', mode: 'sqlite' };
        }
      }
      matched.staySignedIn = staySignedIn ?? true;
      const data = await nativeFetchStudentData(matched.id);
      return {
        success: true,
        user: matched,
        data,
        mode: 'sqlite',
      };
    } catch (err: any) {
      console.error('Native login error:', err);
      return {
        success: false,
        error: err?.message || 'Failed to read local SQLite account database.',
        mode: 'sqlite',
      };
    }
  }

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: raw, username: raw, password }),
    });
    const json = await res.json();
    if (res.ok && json.success) {
      if (json.token) setAuthToken(json.token);
      return { ...json, mode: 'sqlite' };
    }
    if (res.status === 401 || res.status === 404) {
      return { success: false, error: json.error, mode: 'sqlite' };
    }
  } catch {
    // Network or server down: check local storage
  }

  // Check local storage accounts
  const localUsers = getLocalUsers();
  const matched = localUsers.find((u) => u.username === raw || (u.email && u.email.toLowerCase() === normalizedLower));
  if (matched) {
    if (matched.passwordHash) {
      const valid = matched.passwordHash.startsWith('$2')
        ? bcrypt.compareSync(password, matched.passwordHash)
        : matched.passwordHash === password || matched.passwordHash === hashPassword(password);
      if (!valid) {
        return { success: false, error: 'Incorrect password. Please try again.', mode: 'local' };
      }
    }
    matched.staySignedIn = staySignedIn ?? true;
    const localData = getLocalStudentData(matched.id);
    return {
      success: true,
      user: matched,
      data: localData,
      mode: 'local',
    };
  }

  return {
    success: false,
    error: 'Account not found. Please create an account or try Demo Mode.',
    mode: 'local',
  };
}

export async function apiGetSavedProfiles(): Promise<UserAccount[]> {
  if (isNativeApp()) {
    return await nativeGetUsers();
  }
  return getLocalUsers();
}

export async function apiSeedDemoUser(demoUser: UserAccount, demoData: StudentData): Promise<StudentData> {
  if (isNativeApp()) {
    await nativeSaveUser({ ...demoUser, storageMode: 'sqlite' });
    const existing = await nativeFetchStudentData(demoUser.id);
    if (existing.courses.length === 0 && (!existing.semesters || existing.semesters.length === 0)) {
      await nativeRestoreStudentData(demoUser.id, demoData, true);
      return await nativeFetchStudentData(demoUser.id);
    }
    return existing;
  }

  saveLocalUser(demoUser);
  const existingLocal = getLocalStudentData(demoUser.id);
  if (existingLocal.courses.length === 0) {
    saveLocalStudentData(demoUser.id, demoData);
    return demoData;
  }
  return existingLocal;
}

export async function apiFetchStudentData(userId: string): Promise<StudentData> {
  if (isNativeApp()) {
    return await nativeFetchStudentData(userId);
  }

  try {
    const res = await fetch(`${API_BASE}/data/${userId}`, {
      headers: getAuthHeaders(),
    });
    if (res.ok) return await res.json();
    if (res.status === 401 || res.status === 403) {
      throw await buildServerRejectionError(res, 'Session expired or unauthorized');
    }
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }
  return getLocalStudentData(userId);
}

export async function apiAddCourse(course: Omit<Course, 'id' | 'totalClasses' | 'attendedClasses'>): Promise<Course> {
  if (isNativeApp()) {
    return await nativeAddCourse(course);
  }

  try {
    const res = await fetch(`${API_BASE}/courses`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(course),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to add course');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = course.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  const newCourse: Course = {
    ...course,
    userId,
    id: `c_${Date.now()}`,
    semesterNumber: course.semesterNumber || data.activeSemesterNumber || 1,
    totalClasses: 0,
    attendedClasses: 0,
    baselineClassesHeld: course.baselineClassesHeld || 0,
    baselineAttendedClasses: course.baselineAttendedClasses || 0,
  };
  data.courses.push(newCourse);
  if (!data.exams) data.exams = [];
  saveLocalStudentData(userId, data);
  return newCourse;
}

export async function apiUpdateCourse(course: Course): Promise<Course> {
  if (isNativeApp()) {
    return await nativeUpdateCourse(course);
  }

  try {
    const res = await fetch(`${API_BASE}/courses/${course.id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(course),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to update course');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = course.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  data.courses = data.courses.map((c) => (c.id === course.id ? { ...course, userId } : c));
  if (!data.exams) data.exams = [];
  saveLocalStudentData(userId, data);
  return { ...course, userId };
}

export async function apiDeleteCourse(courseId: string, userId?: string): Promise<void> {
  const effectiveUserId = userId || getActiveSessionUserId();
  if (isNativeApp()) {
    await nativeDeleteCourse(courseId);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/courses/${courseId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) return;
    throw await buildServerRejectionError(res, 'Failed to delete course');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(effectiveUserId);
  data.courses = data.courses.filter((c) => c.id !== courseId);
  data.timeSlots = data.timeSlots.filter((s) => s.courseId !== courseId);
  data.attendanceRecords = data.attendanceRecords.filter((a) => a.courseId !== courseId);
  data.tasks = data.tasks.map((t) => (t.courseId === courseId ? { ...t, courseId: undefined } : t));
  if (!data.exams) data.exams = [];
  data.exams = data.exams.filter((e) => e.courseId !== courseId);
  if (data.assessmentSchemes) {
    data.assessmentSchemes = data.assessmentSchemes.filter((s) => s.courseId !== courseId);
  }
  if (data.assessments) {
    data.assessments = data.assessments.filter((a) => a.courseId !== courseId);
  }
  saveLocalStudentData(effectiveUserId, data);
}

export async function apiAddSlot(slot: Omit<TimeSlot, 'id'>): Promise<TimeSlot> {
  if (isNativeApp()) {
    return await nativeAddTimeSlot(slot);
  }

  try {
    const res = await fetch(`${API_BASE}/slots`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(slot),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to add slot');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = slot.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  const newSlot: TimeSlot = {
    ...slot,
    userId,
    id: `s_${Date.now()}`,
    semesterNumber: slot.semesterNumber || data.activeSemesterNumber || 1,
  };
  data.timeSlots.push(newSlot);
  if (!data.exams) data.exams = [];
  saveLocalStudentData(userId, data);
  return newSlot;
}

export async function apiUpdateSlot(slot: TimeSlot): Promise<TimeSlot> {
  if (isNativeApp()) {
    return await nativeUpdateTimeSlot(slot);
  }

  try {
    const res = await fetch(`${API_BASE}/slots/${slot.id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(slot),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to update slot');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = slot.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  data.timeSlots = data.timeSlots.map((s) => (s.id === slot.id ? { ...slot, userId } : s));
  if (!data.exams) data.exams = [];
  saveLocalStudentData(userId, data);
  return { ...slot, userId };
}

export async function apiDeleteSlot(slotId: string, userId?: string): Promise<void> {
  const effectiveUserId = userId || getActiveSessionUserId();
  if (isNativeApp()) {
    await nativeDeleteTimeSlot(slotId);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/slots/${slotId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) return;
    throw await buildServerRejectionError(res, 'Failed to delete slot');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(effectiveUserId);
  data.timeSlots = data.timeSlots.filter((s) => s.id !== slotId);
  if (!data.exams) data.exams = [];
  saveLocalStudentData(effectiveUserId, data);
}

export async function apiAddTask(task: Omit<Task, 'id' | 'createdAt'>): Promise<Task> {
  if (isNativeApp()) {
    return await nativeAddTask(task);
  }

  try {
    const res = await fetch(`${API_BASE}/tasks`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(task),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to add task');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = task.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  const newTask: Task = {
    ...task,
    userId,
    id: `t_${Date.now()}`,
    createdAt: getLocalDateString(),
    semesterNumber: task.semesterNumber || data.activeSemesterNumber || 1,
  };
  data.tasks.unshift(newTask);
  if (!data.exams) data.exams = [];
  saveLocalStudentData(userId, data);
  return newTask;
}

export async function apiUpdateTask(task: Task): Promise<Task> {
  if (isNativeApp()) {
    return await nativeUpdateTask(task);
  }

  try {
    const res = await fetch(`${API_BASE}/tasks/${task.id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(task),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to update task');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = task.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  data.tasks = data.tasks.map((t) => (t.id === task.id ? { ...task, userId } : t));
  if (!data.exams) data.exams = [];
  saveLocalStudentData(userId, data);
  return { ...task, userId };
}

export async function apiDeleteTask(taskId: string, userId?: string): Promise<void> {
  const effectiveUserId = userId || getActiveSessionUserId();
  if (isNativeApp()) {
    await nativeDeleteTask(taskId);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/tasks/${taskId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) return;
    throw await buildServerRejectionError(res, 'Failed to delete task');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(effectiveUserId);
  data.tasks = data.tasks.filter((t) => t.id !== taskId);
  if (!data.exams) data.exams = [];
  saveLocalStudentData(effectiveUserId, data);
}

// ----------------------------------------------------------------------------
// Exam Operations
// ----------------------------------------------------------------------------

export async function apiGetExams(userId: string): Promise<Exam[]> {
  if (isNativeApp()) {
    const data = await nativeFetchStudentData(userId);
    return data.exams || [];
  }

  try {
    const res = await fetch(`${API_BASE}/exams/${userId}`, {
      headers: getAuthHeaders(),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to fetch exams');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(userId);
  return data.exams || [];
}

export async function apiAddExam(exam: Omit<Exam, 'id' | 'createdAt'> & { id?: string }): Promise<Exam> {
  if (isNativeApp()) {
    return await nativeAddExam(exam);
  }

  try {
    const res = await fetch(`${API_BASE}/exams`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(exam),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to add exam');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = exam.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  if (!data.exams) data.exams = [];
  const examId = exam.id && exam.id.length > 5 ? exam.id : `exam_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const existingIdx = data.exams.findIndex((e) => e.id === examId);
  const savedExam: Exam = {
    ...exam,
    userId,
    id: examId,
    createdAt: existingIdx >= 0 ? data.exams[existingIdx].createdAt : new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    data.exams[existingIdx] = savedExam;
  } else {
    data.exams.push(savedExam);
  }
  saveLocalStudentData(userId, data);
  return savedExam;
}

export async function apiUpdateExam(exam: Exam): Promise<Exam> {
  if (isNativeApp()) {
    return await nativeUpdateExam(exam);
  }

  try {
    const res = await fetch(`${API_BASE}/exams/${exam.id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(exam),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to update exam');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = exam.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  if (!data.exams) data.exams = [];
  data.exams = data.exams.map((e) => (e.id === exam.id ? { ...exam, userId } : e));
  saveLocalStudentData(userId, data);
  return { ...exam, userId };
}

export async function apiDeleteExam(examId: string, userId?: string): Promise<void> {
  const effectiveUserId = userId || getActiveSessionUserId();
  if (isNativeApp()) {
    await nativeDeleteExam(examId);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/exams/${examId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) return;
    throw await buildServerRejectionError(res, 'Failed to delete exam');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(effectiveUserId);
  if (data.exams) {
    data.exams = data.exams.filter((e) => e.id !== examId);
    saveLocalStudentData(effectiveUserId, data);
  }
}

// ----------------------------------------------------------------------------
// Academic Holidays & Recess Operations
// ----------------------------------------------------------------------------

export async function apiGetHolidays(userId: string): Promise<AcademicHoliday[]> {
  if (isNativeApp()) {
    const data = await nativeFetchStudentData(userId);
    return data.holidays || [];
  }

  try {
    const res = await fetch(`${API_BASE}/holidays/${userId}`, {
      headers: getAuthHeaders(),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to fetch holidays');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(userId);
  return data.holidays || [];
}

export async function apiAddHoliday(holiday: Omit<AcademicHoliday, 'id' | 'createdAt'>): Promise<AcademicHoliday> {
  if (isNativeApp()) {
    return await nativeAddHoliday(holiday);
  }

  try {
    const res = await fetch(`${API_BASE}/holidays`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(holiday),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to add holiday');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = holiday.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  if (!data.holidays) data.holidays = [];
  const newHoliday: AcademicHoliday = {
    ...holiday,
    userId,
    id: `hol_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  data.holidays.push(newHoliday);
  saveLocalStudentData(userId, data);
  return newHoliday;
}

export async function apiDeleteHoliday(holidayId: string, userId?: string): Promise<void> {
  const effectiveUserId = userId || getActiveSessionUserId();
  if (isNativeApp()) {
    await nativeDeleteHoliday(holidayId);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/holidays/${holidayId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) return;
    throw await buildServerRejectionError(res, 'Failed to delete holiday');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(effectiveUserId);
  if (data.holidays) {
    data.holidays = data.holidays.filter((h) => h.id !== holidayId);
    saveLocalStudentData(effectiveUserId, data);
  }
}

export async function apiAddScheduleOverride(override: Omit<ScheduleOverride, 'id' | 'createdAt'>): Promise<ScheduleOverride> {
  if (isNativeApp()) {
    return await nativeAddScheduleOverride(override);
  }

  try {
    const res = await fetch(`${API_BASE}/schedule-overrides`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(override),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to add schedule override');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = override.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  if (!data.scheduleOverrides) data.scheduleOverrides = [];
  const existingIdx = data.scheduleOverrides.findIndex((o) => o.date === override.date);
  const newOverride: ScheduleOverride = {
    ...override,
    userId,
    id: existingIdx >= 0 ? data.scheduleOverrides[existingIdx].id : `ovr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    data.scheduleOverrides[existingIdx] = newOverride;
  } else {
    data.scheduleOverrides.push(newOverride);
  }
  saveLocalStudentData(userId, data);
  return newOverride;
}

export async function apiDeleteScheduleOverride(overrideId: string, userId?: string): Promise<void> {
  const effectiveUserId = userId || getActiveSessionUserId();
  if (isNativeApp()) {
    await nativeDeleteScheduleOverride(overrideId);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/schedule-overrides/${overrideId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) return;
    throw await buildServerRejectionError(res, 'Failed to delete schedule override');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(effectiveUserId);
  if (data.scheduleOverrides) {
    data.scheduleOverrides = data.scheduleOverrides.filter((o) => o.id !== overrideId);
    saveLocalStudentData(effectiveUserId, data);
  }
}

export async function apiLogAttendance(
  userId: string,
  courseId: string,
  status: AttendanceStatus,
  date?: string,
  note?: string,
  semesterNumber?: number,
  documentRef?: string,
  durationMultiplier?: number
): Promise<{ record: AttendanceRecord; updatedCourse: Course }> {
  const mult = Math.max(1, Number(durationMultiplier) || 1);
  const effectiveDate = date || getLocalDateString();
  if (isNativeApp()) {
    return await nativeLogAttendance(userId, courseId, status, effectiveDate, note, semesterNumber, documentRef, mult);
  }

  try {
    const res = await fetch(`${API_BASE}/attendance`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ userId, courseId, status, date: effectiveDate, note, semesterNumber, documentRef, durationMultiplier: mult }),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to log attendance');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(userId);
  const course = data.courses.find((c) => c.id === courseId);
  const nowStr = date || getLocalDateString();
  const existingIndex = data.attendanceRecords.findIndex((r) => r.courseId === courseId && r.date === nowStr);

  let record: AttendanceRecord;

  if (existingIndex !== -1) {
    const existing = data.attendanceRecords[existingIndex];
    const oldMult = existing.periodsCount || 1;
    const oldWasPresent = existing.status === 'present';
    const oldWasCounted = existing.status === 'present' || existing.status === 'absent';

    const newIsPresent = status === 'present';
    const newIsCounted = status === 'present' || status === 'absent';

    if (course) {
      if (oldWasCounted) {
        course.totalClasses = Math.max(0, (course.totalClasses || 0) - oldMult);
      }
      if (oldWasPresent) {
        course.attendedClasses = Math.max(0, (course.attendedClasses || 0) - oldMult);
      }
      if (newIsCounted) {
        course.totalClasses = (course.totalClasses || 0) + mult;
      }
      if (newIsPresent) {
        course.attendedClasses = (course.attendedClasses || 0) + mult;
      }
    }

    existing.status = status;
    existing.periodsCount = mult;
    if (note !== undefined) existing.note = note;
    if (documentRef !== undefined) existing.documentRef = documentRef;
    if (semesterNumber) existing.semesterNumber = semesterNumber;
    record = existing;
  } else {
    record = {
      id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      courseId,
      date: nowStr,
      status,
      note,
      documentRef,
      periodsCount: mult,
      semesterNumber: semesterNumber || data.activeSemesterNumber || 1,
    };
    data.attendanceRecords.unshift(record);

    const isCounted = status === 'present' || status === 'absent';
    if (course && isCounted) {
      course.totalClasses = (course.totalClasses || 0) + mult;
      if (status === 'present') {
        course.attendedClasses = (course.attendedClasses || 0) + mult;
      }
    }
  }

  if (!data.exams) data.exams = [];
  if (!data.holidays) data.holidays = [];
  saveLocalStudentData(userId, data);
  return {
    record,
    updatedCourse: course || {
      id: courseId,
      code: 'COURSE',
      name: 'Course',
      color: '#3b82f6',
      totalClasses: (status === 'present' || status === 'absent') ? mult : 0,
      attendedClasses: status === 'present' ? mult : 0,
    },
  };
}

export async function apiDeleteAttendanceRecord(
  userId: string,
  recordId: string
): Promise<{ deletedRecordId: string; updatedCourse?: Course }> {
  if (isNativeApp()) {
    const updatedCourse = await nativeDeleteAttendanceRecord(recordId);
    return { deletedRecordId: recordId, updatedCourse };
  }
  try {
    const res = await fetch(`${API_BASE}/attendance/${recordId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to delete attendance record');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(userId);
  const recordIndex = data.attendanceRecords.findIndex((r) => r.id === recordId);
  if (recordIndex === -1) {
    return { deletedRecordId: recordId };
  }

  const rec = data.attendanceRecords[recordIndex];
  data.attendanceRecords.splice(recordIndex, 1);

  const course = data.courses.find((c) => c.id === rec.courseId);
  if (course) {
    const isPresent = rec.status === 'present';
    const isCounted = rec.status === 'present' || rec.status === 'absent';
    const mult = rec.periodsCount || 1;
    if (isCounted) {
      course.totalClasses = Math.max(0, (course.totalClasses || 0) - mult);
    }
    if (isPresent) {
      course.attendedClasses = Math.max(0, (course.attendedClasses || 0) - mult);
    }
  }

  if (!data.exams) data.exams = [];
  saveLocalStudentData(userId, data);
  return { deletedRecordId: recordId, updatedCourse: course };
}

export async function apiUndoAttendance(userId: string, courseId: string): Promise<{ deletedRecordId: string | null; updatedCourse: Course }> {
  if (isNativeApp()) {
    return await nativeUndoAttendance(userId, courseId);
  }

  try {
    const res = await fetch(`${API_BASE}/attendance/undo`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ userId, courseId }),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to undo attendance');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(userId);
  const recordIndex = data.attendanceRecords.findIndex((r) => r.courseId === courseId);
  let deletedRecordId: string | null = null;
  let wasPresent = false;
  let wasCounted = false;

  if (recordIndex !== -1) {
    const rec = data.attendanceRecords[recordIndex];
    deletedRecordId = rec.id;
    wasPresent = rec.status === 'present';
    wasCounted = rec.status === 'present' || rec.status === 'absent';
    data.attendanceRecords.splice(recordIndex, 1);
  } else {
    wasPresent = true;
    wasCounted = true;
  }

  const course = data.courses.find((c) => c.id === courseId);
  if (course) {
    if (wasCounted) {
      course.totalClasses = Math.max(0, (course.totalClasses || 0) - 1);
    }
    if (wasPresent) {
      course.attendedClasses = Math.max(0, (course.attendedClasses || 0) - 1);
    }
  }

  if (!data.exams) data.exams = [];
  saveLocalStudentData(userId, data);
  return {
    deletedRecordId,
    updatedCourse: course || {
      id: courseId,
      code: 'COURSE',
      name: 'Course',
      color: '#3b82f6',
      totalClasses: 0,
      attendedClasses: 0,
    },
  };
}

export async function apiUpdateProfile(user: UserAccount): Promise<UserAccount> {
  if (isNativeApp()) {
    const updated = await nativeUpdateProfile(user.id, user);
    if (updated) return updated;
    await nativeSaveUser(user);
    return user;
  }

  try {
    const res = await fetch(`${API_BASE}/users/profile`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        ...user,
        pin: user.pin ?? null,
        username: user.username ?? null,
        semesterStartDate: user.semesterStartDate ?? null,
        classesEndDate: user.classesEndDate ?? null,
      }),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to update profile');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  saveLocalUser(user);
  return user;
}

export async function apiWipeData(userId: string): Promise<void> {
  if (isNativeApp()) {
    await nativeWipeData(userId);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/data/wipe`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ userId }),
    });
    if (res.ok) return;
    throw await buildServerRejectionError(res, 'Failed to wipe student data');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  saveLocalStudentData(userId, {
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
}

export async function apiRestoreStudentData(userId: string, data: StudentData): Promise<{ success: boolean; data: StudentData }> {
  if (isNativeApp()) {
    await nativeRestoreStudentData(userId, data);
    const restored = await nativeFetchStudentData(userId);
    return { success: true, data: restored };
  }

  try {
    const res = await fetch(`${API_BASE}/data/restore`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ userId, data }),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to restore student data');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  if (!data.exams) data.exams = [];
  saveLocalStudentData(userId, data);
  return { success: true, data };
}

export async function apiVerifyUserCredential(
  userId: string,
  credential: { pin?: string; password?: string }
): Promise<{ success: boolean; error?: string }> {
  if (isNativeApp()) {
    return await nativeVerifyUserCredential(userId, credential);
  }

  try {
    const res = await fetch(`${API_BASE}/auth/verify-credential`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify({ userId, ...credential }),
    });
    if (res.ok) {
      const json = await res.json();
      return { success: Boolean(json.success && json.verified) };
    }
    const errJson = await res.json().catch(() => ({}));
    return { success: false, error: errJson.error || 'Incorrect PIN or Password.' };
  } catch {
    // Fallback to local storage
  }

  const users = getLocalUsers();
  const u = users.find((user) => user.id === userId);
  if (!u) return { success: false, error: 'User not found.' };

  if (credential.pin && u.pin && u.pin.trim() === credential.pin.trim()) {
    return { success: true };
  }
  if (credential.password && u.passwordHash) {
    const match = u.passwordHash.startsWith('$2')
      ? bcrypt.compareSync(credential.password, u.passwordHash)
      : u.passwordHash === credential.password || u.passwordHash === hashPassword(credential.password);
    if (match) return { success: true };
  } else if (credential.password && (u as any).password === credential.password) {
    return { success: true };
  }

  return { success: false, error: 'Incorrect PIN or Password.' };
}

function purgeLocalUserArtifacts(userId: string, clearToken: boolean) {
  try {
    const users = getLocalUsers().filter((u) => u.id !== userId);
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
    localStorage.removeItem(`${LOCAL_STORAGE_DATA_PREFIX}${userId}`);
    localStorage.removeItem(`as_cal_token_${userId}`);

    const rawSnaps = localStorage.getItem(`as_snapshots_${userId}`);
    if (rawSnaps) {
      try {
        const snaps = JSON.parse(rawSnaps);
        if (Array.isArray(snaps)) {
          snaps.forEach((s: any) => {
            if (s?.id) localStorage.removeItem(`as_snap_data_${s.id}`);
          });
        }
      } catch {
        // Ignore malformed snapshot list
      }
      localStorage.removeItem(`as_snapshots_${userId}`);
    }

    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`as_autosnap_${userId}_`)) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage cleanup errors
  }
  if (clearToken) {
    setAuthToken(null);
  }
}

export async function apiDeleteAccount(
  userId: string,
  credential?: { pin?: string; password?: string },
  isCurrentUser: boolean = true
): Promise<void> {
  if (isNativeApp()) {
    await nativeDeleteUser(userId);
    purgeLocalUserArtifacts(userId, isCurrentUser);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/users/${userId}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: credential ? JSON.stringify(credential) : undefined,
    });
    if (res.ok) {
      purgeLocalUserArtifacts(userId, isCurrentUser);
      return;
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      const errJson = await res.json().catch(() => ({}));
      const rejErr = new Error(errJson.error || 'Authorization failed while deleting account.');
      (rejErr as any).isServerRejection = true;
      throw rejErr;
    }
  } catch (err: any) {
    if (err?.isServerRejection) {
      throw err;
    }
    // Network or server unreachable: fallback to local storage cleanup
  }

  purgeLocalUserArtifacts(userId, isCurrentUser);
}

// ----------------------------------------------------------------------------
// Academic Semesters & Vault API
// ----------------------------------------------------------------------------

export async function apiFetchSemesters(userId: string): Promise<AcademicSemester[]> {
  if (isNativeApp()) {
    const data = await nativeFetchStudentData(userId);
    return data.semesters || [];
  }

  try {
    const res = await fetch(`${API_BASE}/semesters/${userId}`, {
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      return await res.json();
    }
    throw await buildServerRejectionError(res, 'Failed to load semesters');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const localData = getLocalStudentData(userId);
  return localData.semesters || [];
}

export async function apiBackfillSemesters(
  userId: string,
  semesters: AcademicSemester[]
): Promise<{ success: boolean; semesters: AcademicSemester[] }> {
  if (isNativeApp()) {
    const res = await nativeBackfillSemesters(userId, semesters);
    return { success: true, semesters: res };
  }

  try {
    const res = await fetch(`${API_BASE}/semesters/backfill`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ userId, semesters }),
    });
    if (res.ok) {
      return await res.json();
    }
    throw await buildServerRejectionError(res, 'Failed to backfill semesters');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const localData = getLocalStudentData(userId);
  const currentList = localData.semesters || [];

  for (const s of semesters) {
    const idx = currentList.findIndex((item) => item.semesterNumber === s.semesterNumber);
    if (idx !== -1) {
      currentList[idx] = { ...currentList[idx], ...s };
    } else {
      currentList.push({
        ...s,
        id: s.id || `sem_${Date.now()}_${s.semesterNumber}`,
        userId,
      });
    }
  }
  currentList.sort((a, b) => a.semesterNumber - b.semesterNumber);
  localData.semesters = currentList;
  saveLocalStudentData(userId, localData);

  return { success: true, semesters: currentList };
}

export async function apiPromoteSemester(
  userId: string,
  nextSemesterNumber: number,
  currentSemSummary: {
    finalAttendancePct?: number;
    creditsEarned: number;
    sgpa?: number;
    notes?: string;
    newSemesterStartDate?: string;
    newClassesEndDate?: string;
  }
): Promise<{ success: boolean; user?: UserAccount; data?: StudentData }> {
  const nextStart = currentSemSummary.newSemesterStartDate || getLocalDateString();
  const nextEnd = currentSemSummary.newClassesEndDate || undefined;

  if (isNativeApp()) {
    await nativePromoteSemester(userId, nextSemesterNumber, {
      archiveCurrent: true,
      finalAttendancePct: currentSemSummary.finalAttendancePct,
      creditsEarned: currentSemSummary.creditsEarned,
      sgpa: currentSemSummary.sgpa,
      newSemesterStartDate: nextStart,
      newClassesEndDate: nextEnd,
    });
    const data = await nativeFetchStudentData(userId);
    const users = await nativeGetUsers();
    const updatedUser = users.find((u) => u.id === userId);
    return { success: true, user: updatedUser || undefined, data };
  }
  try {
    const res = await fetch(`${API_BASE}/semesters/promote`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        userId,
        nextSemesterNumber,
        currentSemSummary,
        newSemesterStartDate: nextStart,
        newClassesEndDate: nextEnd,
      }),
    });
    if (res.ok) {
      return await res.json();
    }
    throw await buildServerRejectionError(res, 'Failed to promote semester');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  // Local storage promotion logic
  const localData = getLocalStudentData(userId);
  const localUsers = getLocalUsers();
  const userIdx = localUsers.findIndex((u) => u.id === userId);
  const currUser = userIdx !== -1 ? localUsers[userIdx] : null;

  const currSemNumber = currUser?.activeSemesterNumber || (nextSemesterNumber - 1);
  const today = getLocalDateString();

  const semesters = localData.semesters || [];
  const activeIdx = semesters.findIndex((s) => s.semesterNumber === currSemNumber);
  if (activeIdx !== -1) {
    semesters[activeIdx] = {
      ...semesters[activeIdx],
      status: 'archived',
      endDate: today,
      finalAttendancePct: currentSemSummary.finalAttendancePct,
      creditsEarned: currentSemSummary.creditsEarned,
      sgpa: currentSemSummary.sgpa,
      notes: currentSemSummary.notes,
    };
  } else {
    semesters.push({
      id: `sem_${Date.now()}_${currSemNumber}`,
      userId,
      semesterNumber: currSemNumber,
      title: `Semester ${currSemNumber}`,
      status: 'archived',
      endDate: today,
      finalAttendancePct: currentSemSummary.finalAttendancePct,
      creditsEarned: currentSemSummary.creditsEarned,
      sgpa: currentSemSummary.sgpa,
      notes: currentSemSummary.notes,
    });
  }

  const nextIdx = semesters.findIndex((s) => s.semesterNumber === nextSemesterNumber);
  if (nextIdx !== -1) {
    semesters[nextIdx].status = 'active';
    semesters[nextIdx].startDate = nextStart;
    semesters[nextIdx].endDate = nextEnd;
  } else {
    semesters.push({
      id: `sem_${Date.now()}_${nextSemesterNumber}`,
      userId,
      semesterNumber: nextSemesterNumber,
      title: `Semester ${nextSemesterNumber}`,
      status: 'active',
      startDate: nextStart,
      endDate: nextEnd,
      creditsEarned: 0,
    });
  }

  semesters.sort((a, b) => a.semesterNumber - b.semesterNumber);

  localData.semesters = semesters;
  localData.activeSemesterNumber = nextSemesterNumber;

  if (currUser) {
    currUser.activeSemesterNumber = nextSemesterNumber;
    currUser.semester = `Semester ${nextSemesterNumber}`;
    currUser.semesterStartDate = nextStart;
    currUser.classesEndDate = nextEnd;
    saveLocalUser(currUser);
  }
  saveLocalStudentData(userId, localData);

  return {
    success: true,
    user: currUser || undefined,
    data: localData,
  };
}

export async function apiApplyMidSemCatchup(
  userId: string,
  catchup: MidSemCatchupData,
  applyToExistingCourses: boolean = true
): Promise<{ success: boolean; data?: StudentData; error?: string }> {
  if (isNativeApp()) {
    await nativeApplyMidSemCatchup(userId, catchup, applyToExistingCourses);
    const refreshed = await nativeFetchStudentData(userId);
    return { success: true, data: refreshed };
  }

  try {
    const res = await fetch(`${API_BASE}/users/mid-sem-catchup`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ ...catchup, applyToExistingCourses }),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to apply mid-semester catchup');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(userId);
  const user = getLocalUser(userId);
  const activeSem = data.activeSemesterNumber || 1;

  if (catchup.attendancePct != null) {
    if (user) {
      user.initialAttendancePct = catchup.attendancePct;
      saveLocalUser(user);
    }
    if (applyToExistingCourses && data.courses.length > 0) {
      data.courses = data.courses.map((c) => {
        if ((c.semesterNumber || 1) === activeSem && (!c.baselineClassesHeld || c.baselineClassesHeld === 0)) {
          const held = 30;
          const attended = Math.round(held * (catchup.attendancePct! / 100));
          return { ...c, baselineClassesHeld: held, baselineAttendedClasses: attended };
        }
        return c;
      });
    }
  }

  if (catchup.completedTasks?.length) {
    for (const t of catchup.completedTasks) {
      data.tasks.push({
        id: `t_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        userId,
        courseId: t.courseId || undefined,
        title: t.title.trim(),
        dueDate: t.dueDate || getLocalDateString(),
        dueTime: t.dueTime || '23:59',
        priority: 'medium',
        status: 'completed',
        category: 'assignment',
        semesterNumber: activeSem,
        createdAt: new Date().toISOString(),
      });
    }
  }

  if (catchup.pendingTasks?.length) {
    for (const t of catchup.pendingTasks) {
      data.tasks.push({
        id: `t_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        userId,
        courseId: t.courseId || undefined,
        title: t.title.trim(),
        dueDate: t.dueDate || getLocalDateString(),
        dueTime: t.dueTime || '23:59',
        priority: t.priority || 'medium',
        status: t.status || 'todo',
        category: 'assignment',
        submissionUrl: t.submissionUrl,
        semesterNumber: activeSem,
        createdAt: new Date().toISOString(),
      });
    }
  }

  if (catchup.conductedExams?.length) {
    if (!data.exams) data.exams = [];
    if (!data.assessments) data.assessments = [];
    for (const e of catchup.conductedExams) {
      const isAwaiting = Boolean(e.isResultAwaiting);
      const examId = `ex_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const examDateVal = e.examDate || getLocalDateString();
      const examCat = e.examCategory || 'mtt';
      const examTyp = e.examType || 'theory';
      data.exams.push({
        id: examId,
        userId,
        courseId: e.courseId || undefined,
        title: e.title.trim(),
        examCategory: examCat,
        examType: examTyp,
        examDate: examDateVal,
        maxMarks: e.maxMarks,
        marksObtained: !isAwaiting ? e.marksObtained : undefined,
        isResultAwaiting: isAwaiting,
        semesterNumber: activeSem,
        notes: 'Conducted prior to onboarding',
        createdAt: new Date().toISOString(),
      });
      if (e.courseId) {
        const assessCat = examCat === 'ett' ? 'end' : examCat === 'mtt' ? 'mid' : 'continuous';
        const compTag = examTyp === 'practical' || examCat === 'viva'
          ? (examCat === 'viva' ? 'viva' : 'practical')
          : examCat === 'project'
          ? 'project'
          : 'theory';
        data.assessments.push({
          id: `exitem_${examId}`,
          userId,
          courseId: e.courseId,
          category: assessCat,
          customTitle: e.title.trim(),
          componentTag: compTag,
          rawMaxMarks: e.maxMarks ?? 30,
          score: !isAwaiting ? e.marksObtained : undefined,
          weightagePercent: assessCat === 'continuous' ? 12.5 : undefined,
          examDate: examDateVal,
          status: !isAwaiting && e.marksObtained !== undefined ? 'declared' : 'completed',
          semesterNumber: activeSem,
          createdAt: new Date().toISOString(),
        });
      }
    }
  }

  saveLocalStudentData(userId, data);
  return { success: true, data };
}

// ----------------------------------------------------------------------------
// COURSE ASSESSMENT SCHEMES & EVALUATION RULES
// ----------------------------------------------------------------------------

export async function apiSaveAssessmentScheme(scheme: CourseAssessmentScheme): Promise<CourseAssessmentScheme> {
  if (isNativeApp()) {
    return await nativeSaveAssessmentScheme(scheme);
  }

  try {
    const res = await fetch(`${API_BASE}/assessment-schemes`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(scheme),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to save assessment scheme');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = scheme.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  if (!data.assessmentSchemes) data.assessmentSchemes = [];
  const idx = data.assessmentSchemes.findIndex((s) => s.courseId === scheme.courseId);
  const id = scheme.id || `sch_${Date.now()}`;
  const updatedScheme = { ...scheme, userId, id };
  if (idx >= 0) {
    data.assessmentSchemes[idx] = updatedScheme;
  } else {
    data.assessmentSchemes.push(updatedScheme);
  }
  saveLocalStudentData(userId, data);
  return updatedScheme;
}

export async function apiDeleteAssessmentScheme(schemeId: string, userId?: string): Promise<void> {
  const effectiveUserId = userId || getActiveSessionUserId();
  if (isNativeApp()) {
    await nativeDeleteAssessmentScheme(schemeId, effectiveUserId);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/assessment-schemes/${schemeId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) return;
    throw await buildServerRejectionError(res, 'Failed to delete assessment scheme');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(effectiveUserId);
  if (data.assessmentSchemes) {
    data.assessmentSchemes = data.assessmentSchemes.filter((s) => s.id !== schemeId);
    saveLocalStudentData(effectiveUserId, data);
  }
}

// ----------------------------------------------------------------------------
// ASSESSMENT ITEMS (CAS, MTTS, ETTS)
// ----------------------------------------------------------------------------

export async function apiSaveAssessmentItem(item: AssessmentItem): Promise<AssessmentItem> {
  if (isNativeApp()) {
    return await nativeSaveAssessmentItem(item);
  }

  try {
    const res = await fetch(`${API_BASE}/assessments`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(item),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to save assessment item');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = item.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  if (!data.assessments) data.assessments = [];
  const id = item.id && item.id.length > 5 ? item.id : `as_${Date.now()}`;
  const updatedItem = { ...item, userId, id };
  const idx = data.assessments.findIndex((a) => a.id === id);
  if (idx >= 0) {
    data.assessments[idx] = updatedItem;
  } else {
    data.assessments.push(updatedItem);
  }
  saveLocalStudentData(userId, data);
  return updatedItem;
}

export async function apiDeleteAssessmentItem(itemId: string, userId?: string): Promise<void> {
  const effectiveUserId = userId || getActiveSessionUserId();
  if (isNativeApp()) {
    await nativeDeleteAssessmentItem(itemId, effectiveUserId);
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/assessments/${itemId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    if (res.ok) return;
    throw await buildServerRejectionError(res, 'Failed to delete assessment item');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const data = getLocalStudentData(effectiveUserId);
  if (data.assessments) {
    data.assessments = data.assessments.filter((a) => a.id !== itemId);
    saveLocalStudentData(effectiveUserId, data);
  }
}

// ----------------------------------------------------------------------------
// USER ATTENDANCE POLICY & GRADING SCALE
// ----------------------------------------------------------------------------

export async function apiSaveAttendancePolicy(policy: UserAttendancePolicy): Promise<UserAttendancePolicy> {
  if (isNativeApp()) {
    return await nativeSaveAttendancePolicy(policy);
  }

  try {
    const res = await fetch(`${API_BASE}/attendance-policy`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(policy),
    });
    if (res.ok) return await res.json();
    throw await buildServerRejectionError(res, 'Failed to save attendance policy');
  } catch (err: any) {
    if (err?.isServerRejection) throw err;
    // Network unreachable: fallback to local storage
  }

  const userId = policy.userId || getActiveSessionUserId();
  const data = getLocalStudentData(userId);
  data.attendancePolicy = { ...policy, userId };
  saveLocalStudentData(userId, data);

  const user = getLocalUser(userId);
  if (user) {
    user.targetCgpa = policy.targetCgpa;
    user.gradingScale = policy.gradingScale;
    saveLocalUser(user);
  }

  return { ...policy, userId };
}

// ----------------------------------------------------------------------------
// CALENDAR SYNC & WEBCAL FEED TOKENS
// ----------------------------------------------------------------------------

export async function apiGetCalendarToken(userId: string): Promise<string> {
  if (isNativeApp()) {
    let token = localStorage.getItem(`as_cal_token_${userId}`);
    if (!token) {
      token = 'offline_' + Math.random().toString(36).substring(2, 12);
      localStorage.setItem(`as_cal_token_${userId}`, token);
    }
    return token;
  }
  try {
    const res = await fetch(`${API_BASE}/calendar/token`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      return data.token;
    }
  } catch (err) {
    console.warn('Failed to fetch calendar token from server:', err);
  }
  return 'token_fallback';
}

export async function apiRegenerateCalendarToken(userId: string): Promise<string> {
  if (isNativeApp()) {
    const token = 'offline_' + Math.random().toString(36).substring(2, 12);
    localStorage.setItem(`as_cal_token_${userId}`, token);
    return token;
  }
  try {
    const res = await fetch(`${API_BASE}/calendar/token/regenerate`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      return data.token;
    }
  } catch (err) {
    console.warn('Failed to regenerate calendar token:', err);
  }
  return 'token_fallback';
}

// ----------------------------------------------------------------------------
// LOCAL SNAPSHOT & AUTOMATED ROLLBACK
// ----------------------------------------------------------------------------

export async function apiGetSnapshots(userId: string): Promise<LocalSnapshot[]> {
  if (isNativeApp()) {
    return await nativeGetSnapshots(userId);
  }
  try {
    const raw = localStorage.getItem(`as_snapshots_${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function apiCreateSnapshot(userId: string, label: string, data?: StudentData): Promise<LocalSnapshot> {
  if (isNativeApp()) {
    return await nativeCreateSnapshot(userId, label, data);
  }
  const snapshotData = data || getLocalStudentData(userId);
  const rawJson = JSON.stringify(snapshotData);
  const now = new Date().toISOString();
  const id = `snp_${Date.now()}`;
  const snap: LocalSnapshot = {
    id,
    userId,
    label,
    createdAt: now,
    dataSize: new Blob([rawJson]).size,
    courseCount: snapshotData.courses.length,
    slotCount: snapshotData.timeSlots.length,
    taskCount: snapshotData.tasks.length,
  };
  try {
    const current = await apiGetSnapshots(userId);
    const updated = [snap, ...current].slice(0, 7);
    localStorage.setItem(`as_snapshots_${userId}`, JSON.stringify(updated));
    localStorage.setItem(`as_snap_data_${id}`, rawJson);
  } catch {}
  return snap;
}

export async function apiRestoreSnapshot(snapshotId: string, userId: string): Promise<StudentData> {
  if (isNativeApp()) {
    return await nativeRestoreSnapshot(snapshotId);
  }
  const raw = localStorage.getItem(`as_snap_data_${snapshotId}`);
  if (!raw) throw new Error('Snapshot data not found in local browser storage.');
  const data: StudentData = JSON.parse(raw);
  saveLocalStudentData(userId, data);
  return data;
}

export async function apiDeleteSnapshot(snapshotId: string, userId: string): Promise<void> {
  if (isNativeApp()) {
    return await nativeDeleteSnapshot(snapshotId);
  }
  try {
    const current = await apiGetSnapshots(userId);
    const updated = current.filter(s => s.id !== snapshotId);
    localStorage.setItem(`as_snapshots_${userId}`, JSON.stringify(updated));
    localStorage.removeItem(`as_snap_data_${snapshotId}`);
  } catch {}
}


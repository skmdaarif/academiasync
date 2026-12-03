import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Auto-copy .env.example to .env if missing for zero-config onboarding
const envPath = path.join(__dirname, '.env');
const envExamplePath = path.join(__dirname, '.env.example');
if (!fs.existsSync(envPath) && fs.existsSync(envExamplePath)) {
  try {
    fs.copyFileSync(envExamplePath, envPath);
    console.log('📝 Initialized .env from .env.example for zero-config startup.');
  } catch {
    // Ignore copy error
  }
}

const app = express();
const PORT = process.env.PORT || 5001;
const JWT_SECRET = process.env.JWT_SECRET || 'academiasync-secret-jwt-key-2026';

// ----------------------------------------------------------------------------
// ZERO-CONFIG EMBEDDED SQLITE DATABASE
// ----------------------------------------------------------------------------
const dbPath = process.env.DATABASE_PATH || path.join(__dirname, 'data', 'academiasync.db');
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

console.log(`🗄️  Connected to zero-config SQLite database: ${path.relative(__dirname, dbPath)}`);

// Initialize Relational Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT,
    username TEXT,
    pin TEXT,
    password_hash TEXT,
    country TEXT,
    college_name TEXT,
    branch TEXT,
    degree_type TEXT,
    semester TEXT,
    total_semesters INTEGER DEFAULT 8,
    semester_start_date TEXT,
    college_min_attendance REAL DEFAULT 75.0,
    personal_attendance_goal REAL DEFAULT 75.0,
    target_attendance_percentage REAL DEFAULT 75.0,
    theme_preference TEXT DEFAULT 'dark-slate',
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL;

  CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    professor TEXT,
    default_room TEXT,
    color_hex TEXT DEFAULT '#3b82f6',
    credits INTEGER DEFAULT 3,
    attendance_goal REAL DEFAULT 75.0,
    total_classes_held INTEGER DEFAULT 0,
    attended_classes INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_courses_user ON courses(user_id);

  CREATE TABLE IF NOT EXISTS time_slots (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    day_of_week TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    room TEXT,
    slot_type TEXT DEFAULT 'Lecture',
    notes TEXT,
    meeting_link TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_slots_user ON time_slots(user_id);
  CREATE INDEX IF NOT EXISTS idx_slots_course ON time_slots(course_id);

  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT,
    due_date TEXT NOT NULL,
    due_time TEXT DEFAULT '23:59',
    priority TEXT DEFAULT 'medium',
    status TEXT DEFAULT 'todo',
    category TEXT DEFAULT 'assignment',
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id);

  CREATE TABLE IF NOT EXISTS subtasks (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    is_completed INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_subtasks_task ON subtasks(task_id);

  CREATE TABLE IF NOT EXISTS attendance_records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    time_slot_id TEXT REFERENCES time_slots(id) ON DELETE SET NULL,
    log_date TEXT NOT NULL DEFAULT (date('now')),
    status TEXT NOT NULL,
    note TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_attendance_user_course ON attendance_records(user_id, course_id);
  CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_records(log_date);

  CREATE TABLE IF NOT EXISTS academic_semesters (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    semester_number INTEGER NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    start_date TEXT,
    end_date TEXT,
    final_attendance_pct REAL,
    credits_earned INTEGER DEFAULT 0,
    sgpa REAL,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_semesters_user ON academic_semesters(user_id);

  CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT REFERENCES courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    exam_category TEXT NOT NULL DEFAULT 'mtt',
    exam_type TEXT NOT NULL DEFAULT 'theory',
    exam_date TEXT NOT NULL,
    start_time TEXT,
    end_time TEXT,
    room_or_lab TEXT,
    max_marks REAL,
    marks_obtained REAL,
    syllabus_units TEXT,
    semester_number INTEGER DEFAULT 1,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_exams_user ON exams(user_id);

  CREATE TABLE IF NOT EXISTS academic_holidays (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    is_off_day INTEGER DEFAULT 1,
    notes TEXT,
    semester_number INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_holidays_user ON academic_holidays(user_id);

  CREATE TABLE IF NOT EXISTS schedule_overrides (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    run_day_schedule TEXT NOT NULL,
    reason TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_overrides_user ON schedule_overrides(user_id);
  CREATE INDEX IF NOT EXISTS idx_overrides_date ON schedule_overrides(date);

  CREATE TABLE IF NOT EXISTS course_assessment_schemes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    ca_evaluation_rule TEXT DEFAULT 'all_mandatory',
    ca_weight_mode TEXT DEFAULT 'equal',
    mtt_weight_mode TEXT DEFAULT 'equal',
    ett_weight_mode TEXT DEFAULT 'equal',
    ca_best_count INTEGER DEFAULT 2,
    ca_weightage_total REAL DEFAULT 25.0,
    mtt_weightage_total REAL DEFAULT 20.0,
    ett_weightage_total REAL DEFAULT 50.0,
    attendance_weightage_total REAL DEFAULT 5.0,
    has_separate_theory_practical_mtt INTEGER DEFAULT 0,
    has_separate_theory_practical_ett INTEGER DEFAULT 0,
    notes TEXT,
    semester_number INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, course_id)
  );
  CREATE INDEX IF NOT EXISTS idx_schemes_user ON course_assessment_schemes(user_id);
  CREATE INDEX IF NOT EXISTS idx_schemes_course ON course_assessment_schemes(course_id);

  CREATE TABLE IF NOT EXISTS assessment_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    scheme_id TEXT REFERENCES course_assessment_schemes(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    custom_title TEXT NOT NULL,
    component_tag TEXT DEFAULT 'general',
    raw_max_marks REAL DEFAULT 30.0,
    score REAL,
    weightage_percent REAL DEFAULT 12.5,
    is_compulsory INTEGER DEFAULT 0,
    is_dropped INTEGER DEFAULT 0,
    exam_date TEXT,
    start_time TEXT,
    end_time TEXT,
    room_or_lab TEXT,
    seat_number TEXT,
    status TEXT DEFAULT 'upcoming',
    semester_number INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_assessments_user ON assessment_items(user_id);
  CREATE INDEX IF NOT EXISTS idx_assessments_course ON assessment_items(course_id);

  CREATE TABLE IF NOT EXISTS user_attendance_policies (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    max_attendance_marks REAL DEFAULT 5.0,
    full_marks_floor REAL DEFAULT 90.0,
    debarment_floor REAL DEFAULT 75.0,
    decrement_step_pct REAL DEFAULT 5.0,
    internal_eligibility_threshold_pct REAL DEFAULT 40.0,
    grading_scale TEXT DEFAULT '10-point',
    custom_grade_boundaries TEXT,
    target_cgpa REAL DEFAULT 8.5,
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS calendar_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT UNIQUE NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_calendar_tokens_user ON calendar_tokens(user_id);
  CREATE INDEX IF NOT EXISTS idx_calendar_tokens_token ON calendar_tokens(token);
`);

// Safe Schema Column Migrations
function ensureColumn(table, column, definition) {
  try {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some(col => col.name === column)) {
      db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
      console.log(`✨ Migrated ${table}: added column ${column}`);
    }
  } catch (err) {
    console.error(`Migration check warning on ${table}.${column}:`, err.message);
  }
}

ensureColumn('users', 'admission_type', "TEXT DEFAULT 'fresh'");
ensureColumn('users', 'active_semester_number', 'INTEGER DEFAULT 1');
ensureColumn('users', 'semester_start_date', 'TEXT');
ensureColumn('users', 'classes_end_date', 'TEXT');
ensureColumn('users', 'student_batch', 'TEXT');
ensureColumn('users', 'excused_policy', "TEXT DEFAULT 'exemption'");
ensureColumn('users', 'initial_attendance_pct', 'REAL');
ensureColumn('academic_semesters', 'marksheet_ref', 'TEXT');
ensureColumn('courses', 'semester_number', 'INTEGER DEFAULT 1');
ensureColumn('courses', 'baseline_classes_held', 'INTEGER DEFAULT 0');
ensureColumn('courses', 'baseline_attended_classes', 'INTEGER DEFAULT 0');
ensureColumn('courses', 'syllabus_url', 'TEXT');
ensureColumn('courses', 'drive_folder_link', 'TEXT');
ensureColumn('courses', 'professor_email', 'TEXT');
ensureColumn('courses', 'cabin_room', 'TEXT');
ensureColumn('time_slots', 'semester_number', 'INTEGER DEFAULT 1');
ensureColumn('time_slots', 'recurrence', "TEXT DEFAULT 'all'");
ensureColumn('time_slots', 'is_one_off', 'INTEGER DEFAULT 0');
ensureColumn('time_slots', 'specific_date', 'TEXT');
ensureColumn('time_slots', 'batch', 'TEXT');
ensureColumn('time_slots', 'duration_multiplier', 'INTEGER DEFAULT 1');
ensureColumn('tasks', 'semester_number', 'INTEGER DEFAULT 1');
ensureColumn('tasks', 'submission_url', 'TEXT');
ensureColumn('tasks', 'ca_component_id', 'TEXT');
ensureColumn('tasks', 'score_obtained', 'REAL');
ensureColumn('tasks', 'max_score', 'REAL');
ensureColumn('attendance_records', 'semester_number', 'INTEGER DEFAULT 1');
ensureColumn('attendance_records', 'document_ref', 'TEXT');
ensureColumn('attendance_records', 'periods_count', 'INTEGER DEFAULT 1');
ensureColumn('exams', 'seat_number', 'TEXT');
ensureColumn('exams', 'allowed_materials', 'TEXT');
ensureColumn('exams', 'session', "TEXT DEFAULT 'morning'");
ensureColumn('exams', 'is_result_awaiting', 'INTEGER DEFAULT 0');
ensureColumn('courses', 'bonus_classes', 'INTEGER DEFAULT 0');
ensureColumn('courses', 'bonus_percentage', 'REAL DEFAULT 0');
ensureColumn('courses', 'bonus_reason', 'TEXT');
ensureColumn('users', 'username', 'TEXT');
ensureColumn('users', 'pin', 'TEXT');
try {
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL;');
} catch {}
ensureColumn('users', 'require_pin_on_switch', 'INTEGER DEFAULT 0');
ensureColumn('users', 'target_cgpa', 'REAL DEFAULT 8.5');
ensureColumn('users', 'grading_scale', "TEXT DEFAULT '10-point'");
ensureColumn('users', 'roll_number', 'TEXT');
ensureColumn('course_assessment_schemes', 'ca_weight_mode', "TEXT DEFAULT 'equal'");
ensureColumn('course_assessment_schemes', 'mtt_weight_mode', "TEXT DEFAULT 'equal'");
ensureColumn('course_assessment_schemes', 'ett_weight_mode', "TEXT DEFAULT 'equal'");

console.log('✅ SQLite relational schema, multi-semester tables, exams, calendar tokens & migrations verified.');

function buildCalendarFeedICS(user, slots, courses, exams, tasks) {
  const courseMap = new Map((courses || []).map(c => [c.id, c]));
  const pad = (n) => (n < 10 ? '0' + n : '' + n);

  const dayToICalDay = {
    Monday: 'MO',
    Tuesday: 'TU',
    Wednesday: 'WE',
    Thursday: 'TH',
    Friday: 'FR',
    Saturday: 'SA',
    Sunday: 'SU',
  };

  const getNextDateForDay = (dayName) => {
    const dayMap = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
    const targetDay = dayMap[dayName] ?? 1;
    const now = new Date();
    const currentDay = now.getDay();
    let distance = targetDay - currentDay;
    if (distance < 0) distance += 7;
    const targetDate = new Date(now);
    targetDate.setDate(now.getDate() + distance);
    return targetDate;
  };

  const formatICSDate = (date, timeStr) => {
    const [hours, minutes] = (timeStr || '09:00').split(':').map(Number);
    const d = new Date(date);
    d.setHours(hours || 0, minutes || 0, 0, 0);
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  };

  let untilDate = new Date(Date.now() + 16 * 7 * 24 * 60 * 60 * 1000);
  if (user.classes_end_date) {
    const parsedEnd = new Date(user.classes_end_date + 'T23:59:59Z');
    if (!isNaN(parsedEnd.getTime())) {
      untilDate = parsedEnd;
    }
  }
  const untilStr = `${untilDate.getUTCFullYear()}${pad(untilDate.getUTCMonth() + 1)}${pad(untilDate.getUTCDate())}T235959Z`;

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AcademiaSync//Academic Schedule Feed//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${(user.name || 'Student')}'s AcademiaSync Schedule`,
  ];

  (slots || []).forEach(slot => {
    const course = courseMap.get(slot.course_id);
    if (!course) return;
    const baseDate = getNextDateForDay(slot.day_of_week);
    const dtStart = formatICSDate(baseDate, slot.start_time);
    const dtEnd = formatICSDate(baseDate, slot.end_time);
    const icalDay = dayToICalDay[slot.day_of_week] || 'MO';

    ics.push('BEGIN:VEVENT');
    ics.push(`UID:slot-${slot.id}@academiasync.local`);
    ics.push(`DTSTAMP:${formatICSDate(new Date(), '00:00')}`);
    ics.push(`DTSTART:${dtStart}`);
    ics.push(`DTEND:${dtEnd}`);
    ics.push(`RRULE:FREQ=WEEKLY;BYDAY=${icalDay};UNTIL=${untilStr}`);
    ics.push(`SUMMARY:${course.code}: ${course.name} (${slot.slot_type || 'Lecture'})`);
    ics.push(`LOCATION:${slot.room || course.cabin_room || 'Campus Classroom'}`);
    ics.push(`DESCRIPTION:Professor: ${course.professor || 'N/A'}\\nNotes: ${slot.notes || 'None'}`);
    ics.push('END:VEVENT');
  });

  (exams || []).forEach(exam => {
    const course = courseMap.get(exam.course_id);
    const startTime = exam.start_time || '09:00';
    const endTime = exam.end_time || '12:00';
    const [y, m, d] = (exam.exam_date || '2026-01-01').split('-').map(Number);
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);

    const dtStart = `${y}${pad(m)}${pad(d)}T${pad(sh)}${pad(sm)}00`;
    const dtEnd = `${y}${pad(m)}${pad(d)}T${pad(eh)}${pad(em)}00`;

    let allowedMat = '';
    try {
      if (exam.allowed_materials) {
        const parsed = JSON.parse(exam.allowed_materials);
        if (Array.isArray(parsed) && parsed.length > 0) allowedMat = parsed.join(', ');
      }
    } catch {}

    ics.push('BEGIN:VEVENT');
    ics.push(`UID:exam-${exam.id}@academiasync.local`);
    ics.push(`DTSTAMP:${dtStart}Z`);
    ics.push(`DTSTART:${dtStart}`);
    ics.push(`DTEND:${dtEnd}`);
    ics.push(`SUMMARY:[EXAM] ${exam.title}${course ? ` (${course.code})` : ''}`);
    ics.push(`DESCRIPTION:Type: ${exam.exam_category || 'Exam'} | Seat: ${exam.seat_number || 'TBA'}${allowedMat ? `\\nMaterials: ${allowedMat}` : ''}`);
    if (exam.room_or_lab) ics.push(`LOCATION:${exam.room_or_lab}`);

    ics.push('BEGIN:VALARM');
    ics.push('ACTION:DISPLAY');
    ics.push(`DESCRIPTION:Upcoming Exam Tomorrow: ${exam.title}`);
    ics.push('TRIGGER:-P1D');
    ics.push('END:VALARM');

    ics.push('END:VEVENT');
  });

  (tasks || []).forEach(task => {
    if (!task.due_date) return;
    const course = courseMap.get(task.course_id);
    const [y, m, d] = task.due_date.split('-').map(Number);
    const [hh, mm] = (task.due_time || '23:59').split(':').map(Number);
    const dtString = `${y}${pad(m)}${pad(d)}T${pad(hh)}${pad(mm)}00`;

    ics.push('BEGIN:VEVENT');
    ics.push(`UID:task-${task.id}@academiasync.local`);
    ics.push(`DTSTAMP:${dtString}Z`);
    ics.push(`DTSTART:${dtString}`);
    ics.push(`DTEND:${dtString}`);
    ics.push(`SUMMARY:[TASK] ${task.title}${course ? ` (${course.code})` : ''}`);
    ics.push(`DESCRIPTION:Priority: ${task.priority || 'medium'}\\nStatus: ${task.status || 'todo'}`);
    ics.push('END:VEVENT');
  });

  ics.push('END:VCALENDAR');
  return ics.join('\r\n');
}

// ----------------------------------------------------------------------------
// MIDDLEWARES & AUTHENTICATION
// ----------------------------------------------------------------------------
app.use(cors());
app.use(express.json({ limit: '15mb' }));

function generateToken(user) {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
}

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  if (token) {
    jwt.verify(token, JWT_SECRET, (err, decoded) => {
      if (!err && decoded) {
        req.user = decoded;
      }
      next();
    });
  } else {
    next();
  }
}

function requireAuth(req, res, next) {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  next();
}

app.use(authenticateToken);

// Health Check
app.get('/api/health', (req, res) => {
  try {
    const row = db.prepare("SELECT datetime('now') as current_time").get();
    res.json({
      status: 'ok',
      version: '3.0.0',
      mode: 'sqlite',
      database: path.basename(dbPath),
      currentTime: row.current_time,
    });
  } catch (err) {
    res.json({
      status: 'fallback',
      version: '3.0.0',
      mode: 'local',
      message: 'Running in local browser fallback storage mode.',
      error: err.message,
    });
  }
});

// Helper: Query all relational tables for a student
function fetchFullStudentData(userId, defaultTheme = 'dark-slate') {
  const courses = db.prepare(`
    SELECT id, user_id as userId, code, name, professor, default_room as defaultRoom, color_hex as color,
           credits, attendance_goal as attendanceGoal, total_classes_held as totalClasses,
           attended_classes as attendedClasses,
           COALESCE(baseline_classes_held, 0) as baselineClassesHeld,
           COALESCE(baseline_attended_classes, 0) as baselineAttendedClasses,
           syllabus_url as syllabusUrl,
           drive_folder_link as driveFolderLink,
           professor_email as professorEmail,
           cabin_room as cabinRoom,
           COALESCE(semester_number, 1) as semesterNumber,
           COALESCE(bonus_classes, 0) as bonusClasses,
           COALESCE(bonus_percentage, 0) as bonusPercentage,
           bonus_reason as bonusReason
    FROM courses
    WHERE user_id = ?
    ORDER BY created_at ASC
  `).all(userId);

  const timeSlotsRaw = db.prepare(`
    SELECT id, user_id as userId, course_id as courseId, day_of_week as day,
           start_time as startTime, end_time as endTime, room,
           slot_type as type, notes, meeting_link as meetingLink,
           COALESCE(recurrence, 'all') as recurrence,
           (is_one_off = 1) as isOneOff,
           specific_date as specificDate,
           batch,
           COALESCE(duration_multiplier, 1) as durationMultiplier,
           COALESCE(semester_number, 1) as semesterNumber
    FROM time_slots
    WHERE user_id = ?
    ORDER BY start_time ASC
  `).all(userId);

  const timeSlots = timeSlotsRaw.map((s) => ({
    ...s,
    isOneOff: Boolean(s.isOneOff),
  }));

  const tasksRaw = db.prepare(`
    SELECT id, user_id as userId, course_id as courseId, title, description,
           due_date as dueDate, due_time as dueTime, priority, status,
           category, submission_url as submissionUrl,
           ca_component_id as caComponentId, score_obtained as scoreObtained, max_score as maxScore,
           created_at as createdAt,
           COALESCE(semester_number, 1) as semesterNumber
    FROM tasks
    WHERE user_id = ?
    ORDER BY due_date ASC
  `).all(userId);

  const subtasksRaw = db.prepare(`
    SELECT st.id, st.task_id as taskId, st.title, (st.is_completed = 1) as completed
    FROM subtasks st
    JOIN tasks t ON st.task_id = t.id
    WHERE t.user_id = ?
    ORDER BY st.sort_order ASC
  `).all(userId);

  const subtasksMap = new Map();
  subtasksRaw.forEach((st) => {
    if (!subtasksMap.has(st.taskId)) {
      subtasksMap.set(st.taskId, []);
    }
    subtasksMap.get(st.taskId).push({ id: st.id, title: st.title, completed: Boolean(st.completed) });
  });

  const tasks = tasksRaw.map((t) => ({
    ...t,
    subtasks: subtasksMap.get(t.id) || [],
  }));

  const attendanceRecords = db.prepare(`
    SELECT id, user_id as userId, course_id as courseId, log_date as date, status, note, document_ref as documentRef,
           time_slot_id as slotId,
           COALESCE(periods_count, 1) as periodsCount,
           COALESCE(semester_number, 1) as semesterNumber
    FROM attendance_records
    WHERE user_id = ?
    ORDER BY created_at DESC
  `).all(userId);

  const userRow = db.prepare(`
    SELECT id, full_name, email, username, pin, password_hash, country, college_name,
           branch, degree_type, semester, total_semesters, active_semester_number,
           admission_type, semester_start_date, classes_end_date, student_batch,
           excused_policy, initial_attendance_pct, college_min_attendance,
           personal_attendance_goal, target_attendance_percentage,
           target_cgpa, grading_scale, roll_number, theme_preference
    FROM users WHERE id = ?
  `).get(userId);
  const activeSemesterNumber = userRow?.active_semester_number || 1;
  const profile = userRow
    ? {
        id: userRow.id,
        name: userRow.full_name,
        email: userRow.email || undefined,
        username: userRow.username || undefined,
        pin: userRow.pin || undefined,
        hasPassword: Boolean(userRow.password_hash),
        requirePinOnSwitch: Boolean(userRow.pin),
        country: userRow.country,
        collegeName: userRow.college_name,
        branch: userRow.branch,
        degreeType: userRow.degree_type,
        semester: userRow.semester || `Semester ${activeSemesterNumber}`,
        totalSemesters: userRow.total_semesters || 8,
        admissionType: userRow.admission_type || 'fresh',
        activeSemesterNumber,
        semesterStartDate: userRow.semester_start_date || undefined,
        classesEndDate: userRow.classes_end_date || undefined,
        studentBatch: userRow.student_batch || undefined,
        excusedPolicy: userRow.excused_policy || 'exemption',
        initialAttendancePct: userRow.initial_attendance_pct != null ? Number(userRow.initial_attendance_pct) : undefined,
        collegeMinAttendance: Number(userRow.college_min_attendance || userRow.target_attendance_percentage || 75),
        personalGoalAttendance: Number(userRow.personal_attendance_goal || userRow.college_min_attendance || 75),
        targetAttendance: Number(userRow.college_min_attendance || 75),
        targetCgpa: userRow.target_cgpa != null ? Number(userRow.target_cgpa) : undefined,
        gradingScale: userRow.grading_scale || undefined,
        rollNumber: userRow.roll_number || undefined,
        theme: userRow.theme_preference || defaultTheme,
        storageMode: 'sqlite',
      }
    : undefined;

  let semesters = db.prepare(`
    SELECT id, user_id as userId, semester_number as semesterNumber,
           title, status, start_date as startDate, end_date as endDate,
           final_attendance_pct as finalAttendancePct, credits_earned as creditsEarned,
           sgpa, marksheet_ref as marksheetRef, notes, created_at as createdAt
    FROM academic_semesters
    WHERE user_id = ?
    ORDER BY semester_number ASC
  `).all(userId);

  // Auto-synthesize active semester for existing users with no semester records
  if (semesters.length === 0) {
    const semTitle = userRow?.semester || `Semester ${activeSemesterNumber}`;
    const autoSemId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO academic_semesters (id, user_id, semester_number, title, status, credits_earned)
      VALUES (?, ?, ?, ?, 'active', 0)
    `).run(autoSemId, userId, activeSemesterNumber, semTitle);
    semesters = [{
      id: autoSemId,
      userId,
      semesterNumber: activeSemesterNumber,
      title: semTitle,
      status: 'active',
      creditsEarned: 0,
    }];
  }

  const examsRaw = db.prepare(`
    SELECT id, user_id as userId, course_id as courseId, title,
           exam_category as examCategory, exam_type as examType,
           exam_date as examDate, start_time as startTime, end_time as endTime,
           room_or_lab as roomOrLab, seat_number as seatNumber,
           allowed_materials as allowedMaterialsRaw,
           COALESCE(session, 'morning') as session,
           max_marks as maxMarks,
           marks_obtained as marksObtained,
           COALESCE(is_result_awaiting, 0) as isResultAwaiting,
           syllabus_units as syllabusUnitsRaw,
           COALESCE(semester_number, 1) as semesterNumber, notes, created_at as createdAt
    FROM exams
    WHERE user_id = ?
    ORDER BY exam_date ASC, start_time ASC
  `).all(userId);

  const exams = examsRaw.map((ex) => {
    let syllabusUnits = [];
    if (ex.syllabusUnitsRaw) {
      try {
        syllabusUnits = JSON.parse(ex.syllabusUnitsRaw);
      } catch {
        syllabusUnits = [];
      }
    }
    let allowedMaterials = [];
    if (ex.allowedMaterialsRaw) {
      try {
        allowedMaterials = JSON.parse(ex.allowedMaterialsRaw);
      } catch {
        allowedMaterials = [];
      }
    }
    const { syllabusUnitsRaw, allowedMaterialsRaw, isResultAwaiting, ...rest } = ex;
    return { ...rest, isResultAwaiting: Boolean(isResultAwaiting), syllabusUnits, allowedMaterials };
  });

  const holidays = db.prepare(`
    SELECT id, user_id as userId, title, start_date as startDate, end_date as endDate,
           (is_off_day = 1) as isOffDay, notes,
           COALESCE(semester_number, 1) as semesterNumber, created_at as createdAt
    FROM academic_holidays
    WHERE user_id = ?
    ORDER BY start_date ASC
  `).all(userId).map(h => ({ ...h, isOffDay: Boolean(h.isOffDay) }));

  const scheduleOverrides = db.prepare(`
    SELECT id, user_id as userId, date, run_day_schedule as runDaySchedule,
           reason, created_at as createdAt
    FROM schedule_overrides
    WHERE user_id = ?
    ORDER BY date ASC
  `).all(userId);

  const assessmentSchemes = db.prepare(`
    SELECT id, user_id as userId, course_id as courseId,
           ca_evaluation_rule as caEvaluationRule,
           COALESCE(ca_weight_mode, 'equal') as caWeightMode,
           COALESCE(mtt_weight_mode, 'equal') as mttWeightMode,
           COALESCE(ett_weight_mode, 'equal') as ettWeightMode,
           ca_best_count as caBestCount,
           ca_weightage_total as caWeightageTotal,
           mtt_weightage_total as mttWeightageTotal,
           ett_weightage_total as ettWeightageTotal,
           attendance_weightage_total as attendanceWeightageTotal,
           (has_separate_theory_practical_mtt = 1) as hasSeparateTheoryPracticalMtt,
           (has_separate_theory_practical_ett = 1) as hasSeparateTheoryPracticalEtt,
           notes, COALESCE(semester_number, 1) as semesterNumber,
           created_at as createdAt
    FROM course_assessment_schemes
    WHERE user_id = ?
    ORDER BY created_at ASC
  `).all(userId).map(s => ({
    ...s,
    hasSeparateTheoryPracticalMtt: Boolean(s.hasSeparateTheoryPracticalMtt),
    hasSeparateTheoryPracticalEtt: Boolean(s.hasSeparateTheoryPracticalEtt),
  }));

  const assessments = db.prepare(`
    SELECT id, user_id as userId, course_id as courseId, scheme_id as schemeId,
           category, custom_title as customTitle, component_tag as componentTag,
           raw_max_marks as rawMaxMarks, score, weightage_percent as weightagePercent,
           (is_compulsory = 1) as isCompulsory, (is_dropped = 1) as isDropped,
           exam_date as examDate, start_time as startTime, end_time as endTime,
           room_or_lab as roomOrLab, seat_number as seatNumber, status,
           COALESCE(semester_number, 1) as semesterNumber, created_at as createdAt
    FROM assessment_items
    WHERE user_id = ?
    ORDER BY exam_date ASC, created_at ASC
  `).all(userId).map(a => ({
    ...a,
    isCompulsory: Boolean(a.isCompulsory),
    isDropped: Boolean(a.isDropped),
  }));

  const policyRow = db.prepare(`
    SELECT user_id as userId, max_attendance_marks as maxAttendanceMarks,
           full_marks_floor as fullMarksFloor, debarment_floor as debarmentFloor,
           decrement_step_pct as decrementStepPct,
           internal_eligibility_threshold_pct as internalEligibilityThresholdPct,
           grading_scale as gradingScale, custom_grade_boundaries as customGradeBoundariesRaw,
           target_cgpa as targetCgpa
    FROM user_attendance_policies
    WHERE user_id = ?
  `).get(userId);

  let attendancePolicy = undefined;
  if (policyRow) {
    let customGradeBoundaries = undefined;
    if (policyRow.customGradeBoundariesRaw) {
      try {
        customGradeBoundaries = JSON.parse(policyRow.customGradeBoundariesRaw);
      } catch {
        customGradeBoundaries = undefined;
      }
    }
    const { customGradeBoundariesRaw, ...restPolicy } = policyRow;
    attendancePolicy = { ...restPolicy, customGradeBoundaries };
  }

  return {
    profile,
    courses,
    timeSlots,
    tasks,
    attendanceRecords,
    semesters,
    exams,
    holidays,
    scheduleOverrides,
    assessmentSchemes,
    assessments,
    attendancePolicy,
    activeSemesterNumber,
    theme: defaultTheme,
    activeView: 'dashboard',
  };
}

// ----------------------------------------------------------------------------
// AUTHENTICATION ROUTES
// ----------------------------------------------------------------------------

// 1. Register Student
app.post('/api/auth/register', async (req, res) => {
  try {
    const {
      name,
      email,
      username,
      password,
      pin,
      country,
      collegeName,
      branch,
      degreeType,
      semester,
      semesterStartDate,
      classesEndDate,
      studentBatch,
      excusedPolicy,
      collegeMinAttendance,
      personalGoalAttendance,
      admissionType,
      backfilledSemesters,
      midSemCatchup,
    } = req.body;

    if ((!email && !username) || !password || !name) {
      return res.status(400).json({ error: 'Name, credentials (email or username), and password are required.' });
    }

    // Username validation if provided
    let cleanUsername = null;
    if (username && username.trim()) {
      cleanUsername = username.trim();
      const usernameRegex = /^[a-zA-Z_][a-zA-Z0-9_\.\^-]{5,24}$/;
      if (!usernameRegex.test(cleanUsername)) {
        return res.status(400).json({ error: 'Username must be 6-25 characters, start with a letter or underscore, and contain only letters, numbers, and _, -, ., ^.' });
      }
      const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
      if (existingUser) {
        return res.status(409).json({ error: 'This username is already taken. Please choose another.' });
      }
    }

    // Password Complexity Rules
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }
    if (!/[A-Z]/.test(password)) {
      return res.status(400).json({ error: 'Password must contain at least one uppercase letter (A-Z).' });
    }
    if (!/[a-z]/.test(password)) {
      return res.status(400).json({ error: 'Password must contain at least one lowercase letter (a-z).' });
    }
    if (!/[0-9]/.test(password)) {
      return res.status(400).json({ error: 'Password must contain at least one number (0-9).' });
    }
    if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(password)) {
      return res.status(400).json({ error: 'Password must contain at least one special character (!@#$%^&*).' });
    }

    const normalizedEmail = email ? email.trim().toLowerCase() : null;
    if (normalizedEmail) {
      const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(normalizedEmail);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists. Please log in.' });
      }
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const minAtt = Number(collegeMinAttendance) || 75;
    let persGoal = Number(personalGoalAttendance) || minAtt;
    if (persGoal < minAtt) persGoal = minAtt;

    const parsedSem = parseInt(String(semester).replace(/\D/g, ''), 10);
    const activeSemNumber = !isNaN(parsedSem) && parsedSem > 0 ? parsedSem : 1;
    const finalAdmissionType = admissionType || (activeSemNumber > 1 ? 'continuing' : 'fresh');

    const userId = crypto.randomUUID();

    const initialAttPct = midSemCatchup?.attendancePct != null ? Number(midSemCatchup.attendancePct) : null;

    const registerTx = db.transaction(() => {
      db.prepare(`
        INSERT INTO users (
          id, full_name, email, username, pin, password_hash, country, college_name,
          branch, degree_type, semester, total_semesters,
          college_min_attendance, personal_attendance_goal, target_attendance_percentage,
          theme_preference, admission_type, active_semester_number,
          semester_start_date, classes_end_date, student_batch, excused_policy, initial_attendance_pct
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        userId,
        name.trim(),
        normalizedEmail,
        cleanUsername,
        pin ? pin.trim() : null,
        passwordHash,
        country || 'India',
        collegeName || 'National Institute of Technology',
        branch || 'Computer Science & Engineering',
        degreeType || 'B.Tech / B.E.',
        semester || `Semester ${activeSemNumber}`,
        8,
        minAtt,
        persGoal,
        minAtt,
        'dark-slate',
        finalAdmissionType,
        activeSemNumber,
        semesterStartDate || null,
        classesEndDate || null,
        studentBatch || null,
        excusedPolicy || 'exemption',
        initialAttPct
      );

      // Create Active Semester record
      db.prepare(`
        INSERT INTO academic_semesters (
          id, user_id, semester_number, title, status, start_date, credits_earned
        ) VALUES (?, ?, ?, ?, 'active', date('now'), 0)
      `).run(
        crypto.randomUUID(),
        userId,
        activeSemNumber,
        semester || `Semester ${activeSemNumber}`
      );

      // Insert any Backfilled Past Semesters for continuing students
      if (Array.isArray(backfilledSemesters) && backfilledSemesters.length > 0) {
        const insertSem = db.prepare(`
          INSERT INTO academic_semesters (
            id, user_id, semester_number, title, status, final_attendance_pct, credits_earned, sgpa, notes
          ) VALUES (?, ?, ?, ?, 'backfilled', ?, ?, ?, ?)
        `);
        for (const b of backfilledSemesters) {
          insertSem.run(
            crypto.randomUUID(),
            userId,
            b.semesterNumber,
            b.title || `Semester ${b.semesterNumber}`,
            b.finalAttendancePct ?? null,
            b.creditsEarned ?? 0,
            b.sgpa ?? null,
            b.notes || null
          );
        }
      }

      // Insert Mid-Semester Catch-up tasks (completed & pending) and conducted exams
      if (midSemCatchup) {
        const { completedTasks, pendingTasks, conductedExams } = midSemCatchup;

        // 1. Insert completed tasks (already submitted in elapsed weeks)
        if (Array.isArray(completedTasks) && completedTasks.length > 0) {
          const insertTask = db.prepare(`
            INSERT INTO tasks (
              id, user_id, title, due_date, due_time, priority, status, category, semester_number, created_at
            ) VALUES (?, ?, ?, ?, ?, 'medium', 'completed', 'assignment', ?, datetime('now'))
          `);
          for (const t of completedTasks) {
            if (!t || !t.title) continue;
            insertTask.run(
              crypto.randomUUID(),
              userId,
              t.title.trim(),
              t.dueDate || new Date().toISOString().split('T')[0],
              t.dueTime || '23:59',
              activeSemNumber
            );
          }
        }

        // 2. Insert pending/ongoing tasks (assigned & active)
        if (Array.isArray(pendingTasks) && pendingTasks.length > 0) {
          const insertPending = db.prepare(`
            INSERT INTO tasks (
              id, user_id, title, due_date, due_time, priority, status, category, submission_url, semester_number, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'assignment', ?, ?, datetime('now'))
          `);
          for (const t of pendingTasks) {
            if (!t || !t.title) continue;
            insertPending.run(
              crypto.randomUUID(),
              userId,
              t.title.trim(),
              t.dueDate || new Date().toISOString().split('T')[0],
              t.dueTime || '23:59',
              t.priority || 'medium',
              t.status || 'todo',
              t.submissionUrl || null,
              activeSemNumber
            );
          }
        }

        // 3. Insert conducted exams (already taken e.g. MTT 1, CA 1)
        if (Array.isArray(conductedExams) && conductedExams.length > 0) {
          const insertExam = db.prepare(`
            INSERT INTO exams (
              id, user_id, course_id, title, exam_category, exam_type, exam_date,
              max_marks, marks_obtained, is_result_awaiting, semester_number, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Conducted prior to onboarding')
          `);
          const insertAssess = db.prepare(`
            INSERT INTO assessment_items (
              id, user_id, course_id, category, custom_title, component_tag,
              raw_max_marks, score, weightage_percent, is_compulsory, is_dropped,
              exam_date, status, semester_number
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
          `);
          for (const e of conductedExams) {
            if (!e || !e.title) continue;
            const isAwaiting = Boolean(e.isResultAwaiting);
            const examId = crypto.randomUUID();
            const examCat = e.examCategory || 'mtt';
            const examTyp = e.examType || 'theory';
            const examDateVal = e.examDate || new Date().toISOString().split('T')[0];
            const maxM = e.maxMarks != null ? Number(e.maxMarks) : null;
            const obtM = !isAwaiting && e.marksObtained != null ? Number(e.marksObtained) : null;
            insertExam.run(
              examId,
              userId,
              e.courseId || null,
              e.title.trim(),
              examCat,
              examTyp,
              examDateVal,
              maxM,
              obtM,
              isAwaiting ? 1 : 0,
              activeSemNumber
            );
            if (e.courseId) {
              const assessCat = examCat === 'ett' ? 'end' : examCat === 'mtt' ? 'mid' : 'continuous';
              const compTag = examTyp === 'practical' || examCat === 'viva'
                ? (examCat === 'viva' ? 'viva' : 'practical')
                : examCat === 'project'
                ? 'project'
                : 'theory';
              insertAssess.run(
                `exitem_${examId}`,
                userId,
                e.courseId,
                assessCat,
                e.title.trim(),
                compTag,
                maxM ?? 30,
                obtM,
                assessCat === 'continuous' ? 12.5 : null,
                examDateVal,
                !isAwaiting && obtM != null ? 'declared' : 'completed',
                activeSemNumber
              );
            }
          }
        }
      }
    });

    registerTx();

    const user = {
      id: userId,
      name: name.trim(),
      email: normalizedEmail || undefined,
      username: cleanUsername || undefined,
      pin: pin ? pin.trim() : undefined,
      hasPassword: true,
      requirePinOnSwitch: Boolean(pin && pin.trim()),
      country: country || 'India',
      collegeName: collegeName || 'National Institute of Technology',
      branch: branch || 'Computer Science & Engineering',
      degreeType: degreeType || 'B.Tech / B.E.',
      semester: semester || `Semester ${activeSemNumber}`,
      totalSemesters: 8,
      admissionType: finalAdmissionType,
      activeSemesterNumber: activeSemNumber,
      semesterStartDate: semesterStartDate || undefined,
      classesEndDate: classesEndDate || undefined,
      studentBatch: studentBatch || undefined,
      excusedPolicy: excusedPolicy || 'exemption',
      initialAttendancePct: initialAttPct != null ? initialAttPct : undefined,
      collegeMinAttendance: minAtt,
      personalGoalAttendance: persGoal,
      targetAttendance: minAtt,
      theme: 'dark-slate',
    };

    const data = fetchFullStudentData(userId, user.theme);
    const token = generateToken(user);
    res.status(201).json({
      success: true,
      token,
      user,
      data,
    });
  } catch (err) {
    console.error('Registration Error:', err);
    res.status(500).json({ error: 'Server error during registration: ' + err.message });
  }
});

// 2. Login Student
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, username, password } = req.body;
    const identifier = (username || email || '').trim();
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Username or email, and password are required.' });
    }

    const userRow = db.prepare(`
      SELECT id, full_name, email, username, pin, require_pin_on_switch, password_hash, country, college_name,
             branch, degree_type, semester, total_semesters,
             college_min_attendance, personal_attendance_goal, target_attendance_percentage,
             theme_preference, semester_start_date, classes_end_date, admission_type, active_semester_number,
             student_batch, excused_policy, initial_attendance_pct
      FROM users WHERE (username = ? AND username IS NOT NULL) OR LOWER(email) = LOWER(?)
    `).get(identifier, identifier);

    if (!userRow) {
      return res.status(404).json({ error: 'No account found with these credentials. Please sign up.' });
    }

    const match = await bcrypt.compare(password, userRow.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Incorrect password. Please try again.' });
    }

    const collegeMin = Number(userRow.college_min_attendance || userRow.target_attendance_percentage || 75);
    const personalGoal = Number(userRow.personal_attendance_goal || collegeMin);
    const activeSemNumber = userRow.active_semester_number || parseInt(String(userRow.semester).replace(/\D/g, ''), 10) || 1;

    const user = {
      id: userRow.id,
      name: userRow.full_name,
      email: userRow.email || undefined,
      username: userRow.username || undefined,
      pin: userRow.pin || undefined,
      hasPassword: Boolean(userRow.password_hash),
      requirePinOnSwitch: Boolean(userRow.pin),
      country: userRow.country,
      collegeName: userRow.college_name,
      branch: userRow.branch,
      degreeType: userRow.degree_type,
      semester: userRow.semester || `Semester ${activeSemNumber}`,
      totalSemesters: userRow.total_semesters || 8,
      admissionType: userRow.admission_type || 'fresh',
      activeSemesterNumber: activeSemNumber,
      semesterStartDate: userRow.semester_start_date || undefined,
      classesEndDate: userRow.classes_end_date || undefined,
      studentBatch: userRow.student_batch || undefined,
      excusedPolicy: userRow.excused_policy || 'exemption',
      initialAttendancePct: userRow.initial_attendance_pct != null ? Number(userRow.initial_attendance_pct) : undefined,
      collegeMinAttendance: collegeMin,
      personalGoalAttendance: personalGoal,
      targetAttendance: collegeMin,
      theme: userRow.theme_preference || 'dark-slate',
    };

    const data = fetchFullStudentData(user.id, user.theme);
    const token = generateToken(user);

    res.json({
      success: true,
      token,
      user,
      data,
    });
  } catch (err) {
    console.error('Login Error:', err);
    res.status(500).json({ error: 'Server error during login: ' + err.message });
  }
});

// 2b. Verify User Credential (PIN or Password) for Sensitive Operations
app.post('/api/auth/verify-credential', (req, res) => {
  try {
    const { userId, pin, password } = req.body;
    if (!userId || (!pin && !password)) {
      return res.status(400).json({ success: false, error: 'User ID and credential (PIN or Password) are required.' });
    }

    const userRow = db.prepare('SELECT id, pin, password_hash FROM users WHERE id = ?').get(userId);
    if (!userRow) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    if (pin && userRow.pin && userRow.pin.trim() === String(pin).trim()) {
      return res.json({ success: true, verified: true });
    }

    if (password && userRow.password_hash) {
      const match = bcrypt.compareSync(password, userRow.password_hash);
      if (match) {
        return res.json({ success: true, verified: true });
      }
    }

    return res.status(401).json({ success: false, verified: false, error: 'Incorrect PIN or Password.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ----------------------------------------------------------------------------
// DATA CRUD OPERATIONS (Direct SQLite)
// ----------------------------------------------------------------------------

// Fetch All Student Data
app.get('/api/data/:userId', requireAuth, (req, res) => {
  try {
    const { userId } = req.params;
    if (req.user.id !== userId) {
      return res.status(403).json({ error: 'Forbidden: Access denied to other student data.' });
    }
    const userRow = db.prepare('SELECT theme_preference FROM users WHERE id = ?').get(userId);
    const theme = userRow?.theme_preference || 'dark-slate';
    const data = fetchFullStudentData(userId, theme);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------------------------
// ACADEMIC SEMESTER & VAULT ENDPOINTS
// ----------------------------------------------------------------------------

// Fetch All Semesters for a Student
app.get('/api/semesters/:userId', requireAuth, (req, res) => {
  try {
    const { userId } = req.params;
    if (req.user.id !== userId) {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }
    const semesters = db.prepare(`
      SELECT id, user_id as userId, semester_number as semesterNumber,
             title, status, start_date as startDate, end_date as endDate,
             final_attendance_pct as finalAttendancePct, credits_earned as creditsEarned,
             sgpa, marksheet_ref as marksheetRef, notes, created_at as createdAt
      FROM academic_semesters
      WHERE user_id = ?
      ORDER BY semester_number ASC
    `).all(userId);
    res.json(semesters);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Backfill or Update Past Semesters
app.post('/api/semesters/backfill', requireAuth, (req, res) => {
  try {
    const { userId, semesters } = req.body;
    const effectiveUserId = req.user.id || userId;
    if (req.user.id !== effectiveUserId) {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }
    if (!Array.isArray(semesters)) {
      return res.status(400).json({ error: 'Semesters array is required.' });
    }

    const backfillTx = db.transaction(() => {
      for (const sem of semesters) {
        const existing = db.prepare(`
          SELECT id FROM academic_semesters WHERE user_id = ? AND semester_number = ?
        `).get(effectiveUserId, sem.semesterNumber);

        if (existing) {
          db.prepare(`
            UPDATE academic_semesters
            SET title = COALESCE(?, title),
                final_attendance_pct = ?,
                credits_earned = ?,
                sgpa = ?,
                marksheet_ref = COALESCE(?, marksheet_ref),
                notes = ?,
                status = COALESCE(?, status)
            WHERE id = ?
          `).run(
            sem.title || `Semester ${sem.semesterNumber}`,
            sem.finalAttendancePct !== undefined ? sem.finalAttendancePct : null,
            sem.creditsEarned !== undefined ? sem.creditsEarned : 0,
            sem.sgpa !== undefined ? sem.sgpa : null,
            sem.marksheetRef !== undefined ? sem.marksheetRef : null,
            sem.notes !== undefined ? sem.notes : null,
            sem.status || 'backfilled',
            existing.id
          );
        } else {
          db.prepare(`
            INSERT INTO academic_semesters (
              id, user_id, semester_number, title, status, final_attendance_pct, credits_earned, sgpa, marksheet_ref, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            crypto.randomUUID(),
            effectiveUserId,
            sem.semesterNumber,
            sem.title || `Semester ${sem.semesterNumber}`,
            sem.status || 'backfilled',
            sem.finalAttendancePct !== undefined ? sem.finalAttendancePct : null,
            sem.creditsEarned !== undefined ? sem.creditsEarned : 0,
            sem.sgpa !== undefined ? sem.sgpa : null,
            sem.marksheetRef || null,
            sem.notes || null
          );
        }
      }
    });

    backfillTx();

    const updatedList = db.prepare(`
      SELECT id, user_id as userId, semester_number as semesterNumber,
             title, status, start_date as startDate, end_date as endDate,
             final_attendance_pct as finalAttendancePct, credits_earned as creditsEarned,
             sgpa, marksheet_ref as marksheetRef, notes, created_at as createdAt
      FROM academic_semesters
      WHERE user_id = ?
      ORDER BY semester_number ASC
    `).all(effectiveUserId);

    res.json({ success: true, semesters: updatedList });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Promote Student to Next Semester
app.post('/api/semesters/promote', requireAuth, (req, res) => {
  try {
    const { userId, nextSemesterNumber, currentSemSummary, newSemesterStartDate, newClassesEndDate } = req.body;
    const effectiveUserId = req.user.id || userId;
    if (req.user.id !== effectiveUserId) {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }

    const userRow = db.prepare('SELECT active_semester_number FROM users WHERE id = ?').get(effectiveUserId);
    const currSemNumber = userRow?.active_semester_number || 1;
    const nextSem = nextSemesterNumber || (currSemNumber + 1);
    const nextStart = newSemesterStartDate || currentSemSummary?.newSemesterStartDate || new Date().toISOString().split('T')[0];
    const nextEnd = newClassesEndDate || currentSemSummary?.newClassesEndDate || null;

    const promoteTx = db.transaction(() => {
      // 1. Archive current active semester
      const existingActive = db.prepare(`
        SELECT id FROM academic_semesters WHERE user_id = ? AND semester_number = ?
      `).get(effectiveUserId, currSemNumber);

      const today = new Date().toISOString().split('T')[0];

      if (existingActive) {
        db.prepare(`
          UPDATE academic_semesters
          SET status = 'archived',
              end_date = ?,
              final_attendance_pct = ?,
              credits_earned = ?,
              sgpa = ?,
              notes = ?
          WHERE id = ?
        `).run(
          today,
          currentSemSummary?.finalAttendancePct !== undefined ? currentSemSummary.finalAttendancePct : null,
          currentSemSummary?.creditsEarned !== undefined ? currentSemSummary.creditsEarned : 0,
          currentSemSummary?.sgpa !== undefined ? currentSemSummary.sgpa : null,
          currentSemSummary?.notes || null,
          existingActive.id
        );
      } else {
        db.prepare(`
          INSERT INTO academic_semesters (
            id, user_id, semester_number, title, status, end_date, final_attendance_pct, credits_earned, sgpa, notes
          ) VALUES (?, ?, ?, ?, 'archived', ?, ?, ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          effectiveUserId,
          currSemNumber,
          `Semester ${currSemNumber}`,
          today,
          currentSemSummary?.finalAttendancePct !== undefined ? currentSemSummary.finalAttendancePct : null,
          currentSemSummary?.creditsEarned !== undefined ? currentSemSummary.creditsEarned : 0,
          currentSemSummary?.sgpa !== undefined ? currentSemSummary.sgpa : null,
          currentSemSummary?.notes || null
        );
      }

      // 2. Create or activate new semester
      const existingNext = db.prepare(`
        SELECT id FROM academic_semesters WHERE user_id = ? AND semester_number = ?
      `).get(effectiveUserId, nextSem);

      if (existingNext) {
        db.prepare(`
          UPDATE academic_semesters
          SET status = 'active', start_date = ?, end_date = ?
          WHERE id = ?
        `).run(nextStart, nextEnd, existingNext.id);
      } else {
        db.prepare(`
          INSERT INTO academic_semesters (
            id, user_id, semester_number, title, status, start_date, end_date, credits_earned
          ) VALUES (?, ?, ?, ?, 'active', ?, ?, 0)
        `).run(
          crypto.randomUUID(),
          effectiveUserId,
          nextSem,
          `Semester ${nextSem}`,
          nextStart,
          nextEnd
        );
      }

      // 3. Update user profile to new active semester and apply provided dates
      db.prepare(`
        UPDATE users
        SET active_semester_number = ?,
            semester = ?,
            semester_start_date = ?,
            classes_end_date = ?
        WHERE id = ?
      `).run(nextSem, `Semester ${nextSem}`, nextStart, nextEnd, effectiveUserId);
    });

    promoteTx();

    const fullData = fetchFullStudentData(effectiveUserId);
    const updatedUser = db.prepare(`
      SELECT id, full_name as name, email, country, college_name as collegeName,
             branch, degree_type as degreeType, semester, total_semesters as totalSemesters,
             active_semester_number as activeSemesterNumber, admission_type as admissionType,
             semester_start_date as semesterStartDate, classes_end_date as classesEndDate, college_min_attendance as collegeMinAttendance,
             personal_attendance_goal as personalGoalAttendance, theme_preference as theme
      FROM users WHERE id = ?
    `).get(effectiveUserId);

    res.json({
      success: true,
      user: updatedUser,
      data: fullData,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Course
app.post('/api/courses', requireAuth, (req, res) => {
  try {
    const {
      userId,
      code,
      name,
      professor,
      defaultRoom,
      color,
      credits,
      attendanceGoal,
      totalClasses,
      attendedClasses,
      baselineClassesHeld,
      baselineAttendedClasses,
      syllabusUrl,
      driveFolderLink,
      professorEmail,
      cabinRoom,
      semesterNumber,
      bonusClasses,
      bonusPercentage,
      bonusReason,
    } = req.body;

    const effectiveUserId = req.user.id || userId;
    const userRow = db.prepare('SELECT active_semester_number FROM users WHERE id = ?').get(effectiveUserId);
    const semNumber = Number(semesterNumber) || userRow?.active_semester_number || 1;

    const totalHeld = Math.max(0, parseInt(totalClasses, 10) || 0);
    const attended = Math.min(totalHeld, Math.max(0, parseInt(attendedClasses, 10) || 0));
    const baseHeld = Math.max(0, parseInt(baselineClassesHeld, 10) || 0);
    const baseAttended = Math.min(baseHeld, Math.max(0, parseInt(baselineAttendedClasses, 10) || 0));
    const bClasses = Math.max(0, parseInt(bonusClasses, 10) || 0);
    const bPct = Math.max(0, parseFloat(bonusPercentage) || 0);
    const courseId = crypto.randomUUID();

    db.prepare(`
      INSERT INTO courses (
        id, user_id, code, name, professor, default_room, color_hex,
        credits, attendance_goal, total_classes_held, attended_classes,
        baseline_classes_held, baseline_attended_classes,
        syllabus_url, drive_folder_link, professor_email, cabin_room,
        semester_number, bonus_classes, bonus_percentage, bonus_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      courseId,
      effectiveUserId,
      code.trim(),
      name.trim(),
      professor || null,
      defaultRoom || null,
      color || '#3b82f6',
      credits || 3,
      attendanceGoal || 75,
      totalHeld,
      attended,
      baseHeld,
      baseAttended,
      syllabusUrl || null,
      driveFolderLink || null,
      professorEmail || null,
      cabinRoom || null,
      semNumber,
      bClasses,
      bPct,
      bonusReason || null
    );

    const created = db.prepare(`
      SELECT id, user_id as userId, code, name, professor, default_room as defaultRoom, color_hex as color,
             credits, attendance_goal as attendanceGoal, total_classes_held as totalClasses,
             attended_classes as attendedClasses,
             COALESCE(baseline_classes_held, 0) as baselineClassesHeld,
             COALESCE(baseline_attended_classes, 0) as baselineAttendedClasses,
             syllabus_url as syllabusUrl,
             drive_folder_link as driveFolderLink,
             professor_email as professorEmail,
             cabin_room as cabinRoom,
             COALESCE(semester_number, 1) as semesterNumber,
             COALESCE(bonus_classes, 0) as bonusClasses,
             COALESCE(bonus_percentage, 0) as bonusPercentage,
             bonus_reason as bonusReason
      FROM courses WHERE id = ?
    `).get(courseId);

    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Course
app.put('/api/courses/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const {
      code,
      name,
      professor,
      defaultRoom,
      color,
      credits,
      attendanceGoal,
      totalClasses,
      attendedClasses,
      baselineClassesHeld,
      baselineAttendedClasses,
      syllabusUrl,
      driveFolderLink,
      professorEmail,
      cabinRoom,
      bonusClasses,
      bonusPercentage,
      bonusReason,
    } = req.body;

    const existing = db.prepare('SELECT * FROM courses WHERE id = ? AND user_id = ?').get(id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Course not found or access denied.' });
    }

    db.prepare(`
      UPDATE courses
      SET code = COALESCE(?, code),
          name = COALESCE(?, name),
          professor = ?,
          default_room = ?,
          color_hex = COALESCE(?, color_hex),
          credits = COALESCE(?, credits),
          attendance_goal = COALESCE(?, attendance_goal),
          total_classes_held = COALESCE(?, total_classes_held),
          attended_classes = COALESCE(?, attended_classes),
          baseline_classes_held = COALESCE(?, baseline_classes_held),
          baseline_attended_classes = COALESCE(?, baseline_attended_classes),
          syllabus_url = ?,
          drive_folder_link = ?,
          professor_email = ?,
          cabin_room = ?,
          bonus_classes = COALESCE(?, bonus_classes),
          bonus_percentage = COALESCE(?, bonus_percentage),
          bonus_reason = ?
      WHERE id = ? AND user_id = ?
    `).run(
      code || null,
      name || null,
      professor !== undefined ? professor : existing.professor,
      defaultRoom !== undefined ? defaultRoom : existing.default_room,
      color || null,
      credits !== undefined ? credits : null,
      attendanceGoal !== undefined ? attendanceGoal : null,
      totalClasses !== undefined ? totalClasses : null,
      attendedClasses !== undefined ? attendedClasses : null,
      baselineClassesHeld !== undefined ? baselineClassesHeld : null,
      baselineAttendedClasses !== undefined ? baselineAttendedClasses : null,
      syllabusUrl !== undefined ? syllabusUrl : existing.syllabus_url,
      driveFolderLink !== undefined ? driveFolderLink : existing.drive_folder_link,
      professorEmail !== undefined ? professorEmail : existing.professor_email,
      cabinRoom !== undefined ? cabinRoom : existing.cabin_room,
      bonusClasses !== undefined ? bonusClasses : null,
      bonusPercentage !== undefined ? bonusPercentage : null,
      bonusReason !== undefined ? bonusReason : null,
      id,
      req.user.id
    );

    const updated = db.prepare(`
      SELECT id, user_id as userId, code, name, professor, default_room as defaultRoom, color_hex as color,
             credits, attendance_goal as attendanceGoal, total_classes_held as totalClasses,
             attended_classes as attendedClasses,
             COALESCE(baseline_classes_held, 0) as baselineClassesHeld,
             COALESCE(baseline_attended_classes, 0) as baselineAttendedClasses,
             syllabus_url as syllabusUrl,
             drive_folder_link as driveFolderLink,
             professor_email as professorEmail,
             cabin_room as cabinRoom,
             COALESCE(semester_number, 1) as semesterNumber,
             COALESCE(bonus_classes, 0) as bonusClasses,
             COALESCE(bonus_percentage, 0) as bonusPercentage,
             bonus_reason as bonusReason
      FROM courses WHERE id = ?
    `).get(id);

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Course
app.delete('/api/courses/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM courses WHERE id = ? AND user_id = ?').run(id, req.user.id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------------------------
// COURSE ASSESSMENT SCHEMES & EVALUATION ENDPOINTS
// ----------------------------------------------------------------------------

app.post('/api/assessment-schemes', requireAuth, (req, res) => {
  try {
    const {
      id,
      courseId,
      caEvaluationRule,
      caWeightMode,
      mttWeightMode,
      ettWeightMode,
      caBestCount,
      caWeightageTotal,
      mttWeightageTotal,
      ettWeightageTotal,
      attendanceWeightageTotal,
      hasSeparateTheoryPracticalMtt,
      hasSeparateTheoryPracticalEtt,
      notes,
      semesterNumber,
    } = req.body;

    const schemeId = id && id.length > 5 ? id : crypto.randomUUID();
    const userId = req.user.id;

    db.prepare(`
      INSERT INTO course_assessment_schemes (
        id, user_id, course_id, ca_evaluation_rule, ca_weight_mode, mtt_weight_mode, ett_weight_mode, ca_best_count,
        ca_weightage_total, mtt_weightage_total, ett_weightage_total,
        attendance_weightage_total, has_separate_theory_practical_mtt,
        has_separate_theory_practical_ett, notes, semester_number
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, course_id) DO UPDATE SET
        ca_evaluation_rule = excluded.ca_evaluation_rule,
        ca_weight_mode = excluded.ca_weight_mode,
        mtt_weight_mode = excluded.mtt_weight_mode,
        ett_weight_mode = excluded.ett_weight_mode,
        ca_best_count = excluded.ca_best_count,
        ca_weightage_total = excluded.ca_weightage_total,
        mtt_weightage_total = excluded.mtt_weightage_total,
        ett_weightage_total = excluded.ett_weightage_total,
        attendance_weightage_total = excluded.attendance_weightage_total,
        has_separate_theory_practical_mtt = excluded.has_separate_theory_practical_mtt,
        has_separate_theory_practical_ett = excluded.has_separate_theory_practical_ett,
        notes = excluded.notes,
        semester_number = excluded.semester_number
    `).run(
      schemeId,
      userId,
      courseId,
      caEvaluationRule || 'all_mandatory',
      caWeightMode || 'equal',
      mttWeightMode || 'equal',
      ettWeightMode || 'equal',
      caBestCount || 2,
      caWeightageTotal !== undefined ? Number(caWeightageTotal) : 25,
      mttWeightageTotal !== undefined ? Number(mttWeightageTotal) : 20,
      ettWeightageTotal !== undefined ? Number(ettWeightageTotal) : 50,
      attendanceWeightageTotal !== undefined ? Number(attendanceWeightageTotal) : 5,
      hasSeparateTheoryPracticalMtt ? 1 : 0,
      hasSeparateTheoryPracticalEtt ? 1 : 0,
      notes || null,
      Number(semesterNumber) || 1
    );

    const saved = db.prepare(`
      SELECT id, user_id as userId, course_id as courseId,
             ca_evaluation_rule as caEvaluationRule,
             COALESCE(ca_weight_mode, 'equal') as caWeightMode,
             COALESCE(mtt_weight_mode, 'equal') as mttWeightMode,
             COALESCE(ett_weight_mode, 'equal') as ettWeightMode,
             ca_best_count as caBestCount,
             ca_weightage_total as caWeightageTotal,
             mtt_weightage_total as mttWeightageTotal,
             ett_weightage_total as ettWeightageTotal,
             attendance_weightage_total as attendanceWeightageTotal,
             (has_separate_theory_practical_mtt = 1) as hasSeparateTheoryPracticalMtt,
             (has_separate_theory_practical_ett = 1) as hasSeparateTheoryPracticalEtt,
             notes, COALESCE(semester_number, 1) as semesterNumber, created_at as createdAt
      FROM course_assessment_schemes
      WHERE user_id = ? AND course_id = ?
    `).get(userId, courseId);

    res.json({
      ...saved,
      hasSeparateTheoryPracticalMtt: Boolean(saved.hasSeparateTheoryPracticalMtt),
      hasSeparateTheoryPracticalEtt: Boolean(saved.hasSeparateTheoryPracticalEtt),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/assessment-schemes/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM course_assessment_schemes WHERE id = ? AND user_id = ?').run(id, req.user.id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------------------------
// ASSESSMENT ITEMS (CAS, MTTS, ETTS) ENDPOINTS
// ----------------------------------------------------------------------------

app.post('/api/assessments', requireAuth, (req, res) => {
  try {
    const {
      id,
      courseId,
      schemeId,
      category,
      customTitle,
      componentTag,
      rawMaxMarks,
      score,
      weightagePercent,
      isCompulsory,
      examDate,
      startTime,
      endTime,
      roomOrLab,
      seatNumber,
      status,
      semesterNumber,
    } = req.body;

    const itemId = id && id.length > 5 ? id : crypto.randomUUID();
    const userId = req.user.id;

    db.prepare(`
      INSERT INTO assessment_items (
        id, user_id, course_id, scheme_id, category, custom_title, component_tag,
        raw_max_marks, score, weightage_percent, is_compulsory, is_dropped,
        exam_date, start_time, end_time, room_or_lab, seat_number, status, semester_number
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        course_id = excluded.course_id,
        scheme_id = excluded.scheme_id,
        category = excluded.category,
        custom_title = excluded.custom_title,
        component_tag = excluded.component_tag,
        raw_max_marks = excluded.raw_max_marks,
        score = excluded.score,
        weightage_percent = excluded.weightage_percent,
        is_compulsory = excluded.is_compulsory,
        exam_date = excluded.exam_date,
        start_time = excluded.start_time,
        end_time = excluded.end_time,
        room_or_lab = excluded.room_or_lab,
        seat_number = excluded.seat_number,
        status = excluded.status,
        semester_number = excluded.semester_number
    `).run(
      itemId,
      userId,
      courseId,
      schemeId || null,
      category || 'continuous',
      (customTitle || 'Assessment').trim(),
      componentTag || 'general',
      rawMaxMarks !== undefined ? Number(rawMaxMarks) : 30,
      score !== undefined && score !== null && score !== '' ? Number(score) : null,
      weightagePercent !== undefined && weightagePercent !== null
        ? Number(weightagePercent)
        : (category === 'continuous' || !category ? 12.5 : null),
      isCompulsory ? 1 : 0,
      examDate || null,
      startTime || null,
      endTime || null,
      roomOrLab || null,
      seatNumber || null,
      status || 'upcoming',
      Number(semesterNumber) || 1
    );

    const saved = db.prepare(`
      SELECT id, user_id as userId, course_id as courseId, scheme_id as schemeId,
             category, custom_title as customTitle, component_tag as componentTag,
             raw_max_marks as rawMaxMarks, score, weightage_percent as weightagePercent,
             (is_compulsory = 1) as isCompulsory, (is_dropped = 1) as isDropped,
             exam_date as examDate, start_time as startTime, end_time as endTime,
             room_or_lab as roomOrLab, seat_number as seatNumber, status,
             COALESCE(semester_number, 1) as semesterNumber, created_at as createdAt
      FROM assessment_items
      WHERE id = ? AND user_id = ?
    `).get(itemId, userId);

    res.json({
      ...saved,
      isCompulsory: Boolean(saved.isCompulsory),
      isDropped: Boolean(saved.isDropped),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/assessments/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM assessment_items WHERE id = ? AND user_id = ?').run(id, req.user.id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------------------------
// USER ATTENDANCE & GRADING POLICY ENDPOINTS
// ----------------------------------------------------------------------------

app.post('/api/attendance-policy', requireAuth, (req, res) => {
  try {
    const {
      maxAttendanceMarks,
      fullMarksFloor,
      debarmentFloor,
      decrementStepPct,
      internalEligibilityThresholdPct,
      gradingScale,
      customGradeBoundaries,
      targetCgpa,
    } = req.body;

    const userId = req.user.id;

    db.prepare(`
      INSERT INTO user_attendance_policies (
        user_id, max_attendance_marks, full_marks_floor, debarment_floor,
        decrement_step_pct, internal_eligibility_threshold_pct, grading_scale,
        custom_grade_boundaries, target_cgpa, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(user_id) DO UPDATE SET
        max_attendance_marks = excluded.max_attendance_marks,
        full_marks_floor = excluded.full_marks_floor,
        debarment_floor = excluded.debarment_floor,
        decrement_step_pct = excluded.decrement_step_pct,
        internal_eligibility_threshold_pct = excluded.internal_eligibility_threshold_pct,
        grading_scale = excluded.grading_scale,
        custom_grade_boundaries = excluded.custom_grade_boundaries,
        target_cgpa = excluded.target_cgpa,
        updated_at = datetime('now')
    `).run(
      userId,
      maxAttendanceMarks !== undefined ? Number(maxAttendanceMarks) : 5,
      fullMarksFloor !== undefined ? Number(fullMarksFloor) : 90,
      debarmentFloor !== undefined ? Number(debarmentFloor) : 75,
      decrementStepPct !== undefined ? Number(decrementStepPct) : 5,
      internalEligibilityThresholdPct !== undefined ? Number(internalEligibilityThresholdPct) : 40,
      gradingScale || '10-point',
      customGradeBoundaries ? JSON.stringify(customGradeBoundaries) : null,
      targetCgpa !== undefined ? Number(targetCgpa) : 8.5
    );

    // Also update users table target_cgpa and grading_scale
    db.prepare(`
      UPDATE users
      SET target_cgpa = ?, grading_scale = ?
      WHERE id = ?
    `).run(
      targetCgpa !== undefined ? Number(targetCgpa) : 8.5,
      gradingScale || '10-point',
      userId
    );

    res.json({
      userId,
      maxAttendanceMarks: Number(maxAttendanceMarks ?? 5),
      fullMarksFloor: Number(fullMarksFloor ?? 90),
      debarmentFloor: Number(debarmentFloor ?? 75),
      decrementStepPct: Number(decrementStepPct ?? 5),
      internalEligibilityThresholdPct: Number(internalEligibilityThresholdPct ?? 40),
      gradingScale: gradingScale || '10-point',
      customGradeBoundaries,
      targetCgpa: Number(targetCgpa ?? 8.5),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Time Slot
app.post('/api/slots', requireAuth, (req, res) => {
  try {
    const { 
      userId, 
      courseId, 
      day, 
      startTime, 
      endTime, 
      room, 
      type, 
      notes, 
      recurrence,
      isOneOff,
      specificDate,
      batch,
      durationMultiplier,
      semesterNumber 
    } = req.body;
    const effectiveUserId = req.user.id || userId;
    const userRow = db.prepare('SELECT active_semester_number FROM users WHERE id = ?').get(effectiveUserId);
    const semNumber = Number(semesterNumber) || userRow?.active_semester_number || 1;
    const slotId = crypto.randomUUID();
    const multiplier = Math.max(1, parseInt(durationMultiplier, 10) || 1);

    db.prepare(`
      INSERT INTO time_slots (
        id, user_id, course_id, day_of_week, start_time, end_time, room, slot_type, notes,
        recurrence, is_one_off, specific_date, batch, duration_multiplier, semester_number
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slotId,
      effectiveUserId,
      courseId,
      day,
      startTime,
      endTime,
      room || null,
      type || 'Lecture',
      notes || null,
      recurrence || 'all',
      isOneOff ? 1 : 0,
      specificDate || null,
      batch || null,
      multiplier,
      semNumber
    );

    const created = db.prepare(`
      SELECT id, user_id as userId, course_id as courseId, day_of_week as day,
             start_time as startTime, end_time as endTime, room,
             slot_type as type, notes,
             COALESCE(recurrence, 'all') as recurrence,
             (is_one_off = 1) as isOneOff,
             specific_date as specificDate,
             batch,
             COALESCE(duration_multiplier, 1) as durationMultiplier,
             COALESCE(semester_number, 1) as semesterNumber
      FROM time_slots WHERE id = ?
    `).get(slotId);

    created.isOneOff = Boolean(created.isOneOff);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Time Slot
app.put('/api/slots/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const { courseId, day, startTime, endTime, room, type, notes, recurrence, isOneOff, specificDate, batch, durationMultiplier } = req.body;

    const existing = db.prepare('SELECT * FROM time_slots WHERE id = ? AND user_id = ?').get(id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Time slot not found or access denied.' });
    }

    db.prepare(`
      UPDATE time_slots
      SET course_id = COALESCE(?, course_id),
          day_of_week = COALESCE(?, day_of_week),
          start_time = COALESCE(?, start_time),
          end_time = COALESCE(?, end_time),
          room = ?,
          slot_type = COALESCE(?, slot_type),
          notes = ?,
          recurrence = COALESCE(?, recurrence),
          is_one_off = ?,
          specific_date = ?,
          batch = ?,
          duration_multiplier = ?
      WHERE id = ? AND user_id = ?
    `).run(
      courseId || null,
      day || null,
      startTime || null,
      endTime || null,
      room !== undefined ? room : existing.room,
      type || null,
      notes !== undefined ? notes : existing.notes,
      recurrence || null,
      isOneOff !== undefined ? (isOneOff ? 1 : 0) : existing.is_one_off,
      specificDate !== undefined ? specificDate : existing.specific_date,
      batch !== undefined ? batch : existing.batch,
      durationMultiplier !== undefined ? Math.max(1, parseInt(durationMultiplier, 10) || 1) : existing.duration_multiplier,
      id,
      req.user.id
    );

    const updated = db.prepare(`
      SELECT id, user_id as userId, course_id as courseId, day_of_week as day,
             start_time as startTime, end_time as endTime, room,
             slot_type as type, notes,
             COALESCE(recurrence, 'all') as recurrence,
             (is_one_off = 1) as isOneOff,
             specific_date as specificDate,
             batch,
             COALESCE(duration_multiplier, 1) as durationMultiplier,
             COALESCE(semester_number, 1) as semesterNumber
      FROM time_slots WHERE id = ?
    `).get(id);

    updated.isOneOff = Boolean(updated.isOneOff);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Time Slot
app.delete('/api/slots/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM time_slots WHERE id = ? AND user_id = ?').run(id, req.user.id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Task (Atomic Transaction)
app.post('/api/tasks', requireAuth, (req, res) => {
  try {
    const { userId, courseId, title, description, dueDate, dueTime, priority, status, category, submissionUrl, caComponentId, scoreObtained, maxScore, subtasks, semesterNumber } = req.body;
    const effectiveUserId = req.user.id || userId;
    const userRow = db.prepare('SELECT active_semester_number FROM users WHERE id = ?').get(effectiveUserId);
    const semNumber = Number(semesterNumber) || userRow?.active_semester_number || 1;
    const taskId = crypto.randomUUID();

    const insertTx = db.transaction(() => {
      db.prepare(`
        INSERT INTO tasks (
          id, user_id, course_id, title, description, due_date, due_time,
          priority, status, category, submission_url, ca_component_id, score_obtained, max_score, semester_number
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        taskId,
        effectiveUserId,
        courseId || null,
        title.trim(),
        description || null,
        dueDate,
        dueTime || '23:59',
        priority || 'medium',
        status || 'todo',
        category || 'assignment',
        submissionUrl || null,
        caComponentId || null,
        scoreObtained !== undefined && scoreObtained !== '' ? Number(scoreObtained) : null,
        maxScore !== undefined && maxScore !== '' ? Number(maxScore) : null,
        semNumber
      );

      const createdSubtasks = [];
      if (Array.isArray(subtasks) && subtasks.length > 0) {
        const insertSt = db.prepare(`
          INSERT INTO subtasks (id, task_id, title, is_completed, sort_order)
          VALUES (?, ?, ?, ?, ?)
        `);
        for (let i = 0; i < subtasks.length; i++) {
          const st = subtasks[i];
          const stId = crypto.randomUUID();
          insertSt.run(stId, taskId, st.title, st.completed ? 1 : 0, i);
          createdSubtasks.push({ id: stId, title: st.title, completed: Boolean(st.completed) });
        }
      }
      return createdSubtasks;
    });

    const createdSubtasks = insertTx();

    const createdTask = db.prepare(`
      SELECT id, user_id as userId, course_id as courseId, title, description,
             due_date as dueDate, due_time as dueTime, priority, status,
             category, submission_url as submissionUrl,
             ca_component_id as caComponentId, score_obtained as scoreObtained, max_score as maxScore,
             created_at as createdAt,
             COALESCE(semester_number, 1) as semesterNumber
      FROM tasks WHERE id = ?
    `).get(taskId);

    createdTask.subtasks = createdSubtasks;
    res.status(201).json(createdTask);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Task (Atomic Transaction)
app.put('/api/tasks/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, dueDate, dueTime, priority, status, category, submissionUrl, caComponentId, scoreObtained, maxScore, subtasks } = req.body;

    const existing = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found or access denied.' });
    }

    const updateTx = db.transaction(() => {
      db.prepare(`
        UPDATE tasks
        SET title = COALESCE(?, title),
            description = ?,
            due_date = COALESCE(?, due_date),
            due_time = COALESCE(?, due_time),
            priority = COALESCE(?, priority),
            status = COALESCE(?, status),
            category = COALESCE(?, category),
            submission_url = ?,
            ca_component_id = ?,
            score_obtained = ?,
            max_score = ?
        WHERE id = ? AND user_id = ?
      `).run(
        title || null,
        description !== undefined ? description : existing.description,
        dueDate || null,
        dueTime || null,
        priority || null,
        status || null,
        category || null,
        submissionUrl !== undefined ? submissionUrl : existing.submission_url,
        caComponentId !== undefined ? caComponentId : existing.ca_component_id,
        scoreObtained !== undefined && scoreObtained !== '' ? Number(scoreObtained) : null,
        maxScore !== undefined && maxScore !== '' ? Number(maxScore) : null,
        id,
        req.user.id
      );

      if (Array.isArray(subtasks)) {
        db.prepare('DELETE FROM subtasks WHERE task_id = ?').run(id);
        const insertSt = db.prepare(`
          INSERT INTO subtasks (id, task_id, title, is_completed, sort_order)
          VALUES (?, ?, ?, ?, ?)
        `);
        for (let i = 0; i < subtasks.length; i++) {
          const st = subtasks[i];
          const stId = st.id || crypto.randomUUID();
          insertSt.run(stId, id, st.title, st.completed ? 1 : 0, i);
        }
      }
    });

    updateTx();

    const updatedTask = db.prepare(`
      SELECT id, user_id as userId, course_id as courseId, title, description,
             due_date as dueDate, due_time as dueTime, priority, status,
             category, submission_url as submissionUrl,
             ca_component_id as caComponentId, score_obtained as scoreObtained, max_score as maxScore,
             created_at as createdAt,
             COALESCE(semester_number, 1) as semesterNumber
      FROM tasks WHERE id = ?
    `).get(id);

    const currentSubtasks = db.prepare(`
      SELECT id, title, (is_completed = 1) as completed
      FROM subtasks WHERE task_id = ?
      ORDER BY sort_order ASC
    `).all(id);

    updatedTask.subtasks = currentSubtasks.map((st) => ({ ...st, completed: Boolean(st.completed) }));
    res.json(updatedTask);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Task
app.delete('/api/tasks/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(id, req.user.id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Log Attendance (Atomic Transaction with Multi-Period Lab Weighting)
app.post('/api/attendance', requireAuth, (req, res) => {
  try {
    const { userId, courseId, status, date, note, documentRef, durationMultiplier, periodsCount, semesterNumber } = req.body;
    const effectiveUserId = req.user.id || userId;
    const userRow = db.prepare('SELECT active_semester_number, excused_policy FROM users WHERE id = ?').get(effectiveUserId);
    const semNumber = Number(semesterNumber) || userRow?.active_semester_number || 1;
    const isExcusedCredit = userRow?.excused_policy === 'credit' && status === 'excused';

    const recordId = crypto.randomUUID();
    const logDate = date || new Date().toISOString().split('T')[0];
    const multiplier = Math.max(1, parseInt(durationMultiplier || periodsCount, 10) || 1);

    const isPresent = status === 'present' || isExcusedCredit;
    const isCounted = status === 'present' || status === 'absent' || isExcusedCredit;
    const heldIncrement = isCounted ? multiplier : 0;
    const attendedIncrement = isPresent ? multiplier : 0;

    let finalRecordId = recordId;
    const logTx = db.transaction(() => {
      const existing = db.prepare(`
        SELECT id, status, COALESCE(periods_count, 1) as periods_count FROM attendance_records
        WHERE user_id = ? AND course_id = ? AND log_date = ?
      `).get(effectiveUserId, courseId, logDate);

      if (existing) {
        finalRecordId = existing.id;
        const oldMult = existing.periods_count || 1;
        const oldWasExcusedCredit = userRow?.excused_policy === 'credit' && existing.status === 'excused';
        const oldWasPresent = existing.status === 'present' || oldWasExcusedCredit;
        const oldWasCounted = existing.status === 'present' || existing.status === 'absent' || oldWasExcusedCredit;

        const deltaHeld = heldIncrement - (oldWasCounted ? oldMult : 0);
        const deltaAttended = attendedIncrement - (oldWasPresent ? oldMult : 0);

        db.prepare(`
          UPDATE attendance_records
          SET status = ?, note = ?, document_ref = ?, periods_count = ?, semester_number = ?
          WHERE id = ?
        `).run(status, note || null, documentRef || null, multiplier, semNumber, existing.id);

        if (deltaHeld !== 0 || deltaAttended !== 0) {
          db.prepare(`
            UPDATE courses
            SET total_classes_held = MAX(0, total_classes_held + ?),
                attended_classes = MAX(0, attended_classes + ?)
            WHERE id = ? AND user_id = ?
          `).run(deltaHeld, deltaAttended, courseId, effectiveUserId);
        }
      } else {
        db.prepare(`
          INSERT INTO attendance_records (id, user_id, course_id, log_date, status, note, document_ref, periods_count, semester_number)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(recordId, effectiveUserId, courseId, logDate, status, note || null, documentRef || null, multiplier, semNumber);

        if (heldIncrement > 0) {
          db.prepare(`
            UPDATE courses
            SET total_classes_held = total_classes_held + ?,
                attended_classes = attended_classes + ?
            WHERE id = ? AND user_id = ?
          `).run(heldIncrement, attendedIncrement, courseId, effectiveUserId);
        }
      }
    });

    logTx();

    const record = db.prepare(`
      SELECT id, course_id as courseId, log_date as date, status, note, document_ref as documentRef,
             COALESCE(periods_count, 1) as periodsCount,
             COALESCE(semester_number, 1) as semesterNumber
      FROM attendance_records WHERE id = ?
    `).get(finalRecordId);

    const updatedCourse = db.prepare(`
      SELECT id, code, name, total_classes_held as totalClasses, attended_classes as attendedClasses
      FROM courses WHERE id = ? AND user_id = ?
    `).get(courseId, effectiveUserId);

    res.status(201).json({ record, updatedCourse });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Specific Attendance Record (e.g. from history view)
app.delete('/api/attendance/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const rec = db.prepare('SELECT id, user_id, course_id, status, COALESCE(periods_count, 1) as periods_count FROM attendance_records WHERE id = ?').get(id);

    if (!rec) {
      return res.status(404).json({ error: 'Attendance record not found.' });
    }
    if (req.user.id !== rec.user_id) {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }

    const userRow = db.prepare('SELECT excused_policy FROM users WHERE id = ?').get(rec.user_id);
    const isExcusedCredit = userRow?.excused_policy === 'credit' && rec.status === 'excused';

    const mult = rec.periods_count || 1;
    const isPresent = rec.status === 'present' || isExcusedCredit;
    const isCounted = rec.status === 'present' || rec.status === 'absent' || isExcusedCredit;
    const heldDecrement = isCounted ? mult : 0;
    const attendedDecrement = isPresent ? mult : 0;

    const deleteTx = db.transaction(() => {
      db.prepare('DELETE FROM attendance_records WHERE id = ?').run(id);

      if (heldDecrement > 0) {
        db.prepare(`
          UPDATE courses
          SET total_classes_held = MAX(0, total_classes_held - ?),
              attended_classes = MAX(0, attended_classes - ?)
          WHERE id = ? AND user_id = ?
        `).run(heldDecrement, attendedDecrement, rec.course_id, req.user.id);
      }
    });

    deleteTx();

    const updatedCourse = db.prepare(`
      SELECT id, code, name, total_classes_held as totalClasses, attended_classes as attendedClasses
      FROM courses WHERE id = ? AND user_id = ?
    `).get(rec.course_id, req.user.id);

    res.json({
      success: true,
      deletedRecordId: id,
      updatedCourse,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Undo Attendance (Atomic Transaction & Accurate Reversion with Period Weighting)
app.post('/api/attendance/undo', requireAuth, (req, res) => {
  try {
    const { userId, courseId } = req.body;
    const effectiveUserId = req.user.id || userId;

    const latestRec = db.prepare(`
      SELECT id, status, COALESCE(periods_count, 1) as periods_count FROM attendance_records
      WHERE user_id = ? AND course_id = ?
      ORDER BY created_at DESC LIMIT 1
    `).get(effectiveUserId, courseId);

    const userRow = db.prepare('SELECT excused_policy FROM users WHERE id = ?').get(effectiveUserId);
    const isExcusedCredit = userRow?.excused_policy === 'credit' && latestRec?.status === 'excused';

    let wasPresent = false;
    let wasCounted = false;
    let deletedRecordId = null;
    let mult = 1;

    if (latestRec) {
      mult = latestRec.periods_count || 1;
      wasPresent = latestRec.status === 'present' || isExcusedCredit;
      wasCounted = latestRec.status === 'present' || latestRec.status === 'absent' || isExcusedCredit;
      deletedRecordId = latestRec.id;
    }

    const undoTx = db.transaction(() => {
      if (latestRec) {
        db.prepare('DELETE FROM attendance_records WHERE id = ?').run(latestRec.id);
      } else {
        const currCourse = db.prepare('SELECT total_classes_held, attended_classes FROM courses WHERE id = ? AND user_id = ?').get(courseId, effectiveUserId);
        if (currCourse && currCourse.attended_classes > 0) {
          wasPresent = true;
          wasCounted = true;
        }
      }

      const attendedDecrement = wasPresent ? mult : 0;
      const heldDecrement = wasCounted ? mult : 0;

      db.prepare(`
        UPDATE courses
        SET total_classes_held = MAX(0, total_classes_held - ?),
            attended_classes = MAX(0, attended_classes - ?)
        WHERE id = ? AND user_id = ?
      `).run(heldDecrement, attendedDecrement, courseId, effectiveUserId);
    });

    undoTx();

    const updatedCourse = db.prepare(`
      SELECT id, code, name, total_classes_held as totalClasses, attended_classes as attendedClasses
      FROM courses WHERE id = ? AND user_id = ?
    `).get(courseId, effectiveUserId);

    res.json({
      deletedRecordId,
      updatedCourse,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------------------------
// EXAMS & ASSESSMENTS CRUD
// ----------------------------------------------------------------------------

// Fetch Exams for a Student
app.get('/api/exams/:userId', requireAuth, (req, res) => {
  try {
    const { userId } = req.params;
    if (req.user.id !== userId) {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }

    const examsRaw = db.prepare(`
      SELECT id, user_id as userId, course_id as courseId, title,
             exam_category as examCategory, exam_type as examType,
             exam_date as examDate, start_time as startTime, end_time as endTime,
             room_or_lab as roomOrLab, seat_number as seatNumber,
             COALESCE(session, 'morning') as session,
             max_marks as maxMarks,
             marks_obtained as marksObtained, syllabus_units as syllabusUnitsRaw,
             COALESCE(semester_number, 1) as semesterNumber, notes, created_at as createdAt
      FROM exams
      WHERE user_id = ?
      ORDER BY exam_date ASC, start_time ASC
    `).all(userId);

    const exams = examsRaw.map((ex) => {
      let syllabusUnits = [];
      if (ex.syllabusUnitsRaw) {
        try {
          syllabusUnits = JSON.parse(ex.syllabusUnitsRaw);
        } catch {
          syllabusUnits = [];
        }
      }
      const { syllabusUnitsRaw, ...rest } = ex;
      return { ...rest, syllabusUnits };
    });

    res.json(exams);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Exam (supports optional deterministic id + upsert for Academics <-> Exams sync)
app.post('/api/exams', requireAuth, (req, res) => {
  try {
    const {
      id,
      userId,
      courseId,
      title,
      examCategory,
      category,
      examType,
      type,
      examDate,
      date,
      startTime,
      endTime,
      roomOrLab,
      seatNumber,
      session,
      maxMarks,
      marksObtained,
      isResultAwaiting,
      syllabusUnits,
      allowedMaterials,
      semesterNumber,
      notes,
    } = req.body;

    if (userId && userId !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden: Session user mismatch.' });
    }
    const effectiveUserId = req.user.id;
    const userRow = db.prepare('SELECT active_semester_number FROM users WHERE id = ?').get(effectiveUserId);
    const semNumber = Number(semesterNumber) || userRow?.active_semester_number || 1;
    const examId = id && typeof id === 'string' && id.length > 5 ? id : crypto.randomUUID();

    const conflictRow = db.prepare('SELECT user_id FROM exams WHERE id = ?').get(examId);
    if (conflictRow && conflictRow.user_id !== effectiveUserId) {
      return res.status(403).json({ error: 'Forbidden: Exam ID belongs to another account.' });
    }

    const finalCategory = examCategory || category || 'mtt';
    const finalType = examType || type || 'theory';
    const finalDate = examDate || date || new Date().toISOString().split('T')[0];
    const syllabusJson = Array.isArray(syllabusUnits) ? JSON.stringify(syllabusUnits) : null;
    const allowedJson = Array.isArray(allowedMaterials) ? JSON.stringify(allowedMaterials) : null;
    const awaitingFlag = isResultAwaiting ? 1 : 0;

    db.prepare(`
      INSERT INTO exams (
        id, user_id, course_id, title, exam_category, exam_type, exam_date,
        start_time, end_time, room_or_lab, seat_number, session, max_marks, marks_obtained,
        is_result_awaiting, syllabus_units, allowed_materials, semester_number, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        course_id = excluded.course_id,
        title = excluded.title,
        exam_category = excluded.exam_category,
        exam_type = excluded.exam_type,
        exam_date = excluded.exam_date,
        start_time = excluded.start_time,
        end_time = excluded.end_time,
        room_or_lab = excluded.room_or_lab,
        seat_number = excluded.seat_number,
        session = excluded.session,
        max_marks = excluded.max_marks,
        marks_obtained = excluded.marks_obtained,
        is_result_awaiting = excluded.is_result_awaiting,
        syllabus_units = COALESCE(excluded.syllabus_units, exams.syllabus_units),
        allowed_materials = COALESCE(excluded.allowed_materials, exams.allowed_materials),
        semester_number = excluded.semester_number,
        notes = COALESCE(excluded.notes, exams.notes)
    `).run(
      examId,
      effectiveUserId,
      courseId || null,
      (title || 'Examination').trim(),
      finalCategory,
      finalType,
      finalDate,
      startTime || null,
      endTime || null,
      roomOrLab || null,
      seatNumber || null,
      session || 'morning',
      maxMarks !== undefined && maxMarks !== '' && maxMarks !== null ? Number(maxMarks) : null,
      !awaitingFlag && marksObtained !== undefined && marksObtained !== '' && marksObtained !== null ? Number(marksObtained) : null,
      awaitingFlag,
      syllabusJson,
      allowedJson,
      semNumber,
      notes || null
    );

    const created = db.prepare(`
      SELECT id, user_id as userId, course_id as courseId, title,
             exam_category as examCategory, exam_type as examType,
             exam_date as examDate, start_time as startTime, end_time as endTime,
             room_or_lab as roomOrLab, seat_number as seatNumber,
             COALESCE(session, 'morning') as session,
             max_marks as maxMarks,
             marks_obtained as marksObtained,
             COALESCE(is_result_awaiting, 0) as isResultAwaiting,
             syllabus_units as syllabusUnitsRaw,
             allowed_materials as allowedMaterialsRaw,
             COALESCE(semester_number, 1) as semesterNumber, notes, created_at as createdAt
      FROM exams WHERE id = ?
    `).get(examId);

    let parsedUnits = [];
    if (created.syllabusUnitsRaw) {
      try {
        parsedUnits = JSON.parse(created.syllabusUnitsRaw);
      } catch {
        parsedUnits = [];
      }
    }
    let parsedAllowed = [];
    if (created.allowedMaterialsRaw) {
      try {
        parsedAllowed = JSON.parse(created.allowedMaterialsRaw);
      } catch {
        parsedAllowed = [];
      }
    }
    delete created.syllabusUnitsRaw;
    delete created.allowedMaterialsRaw;
    created.isResultAwaiting = Boolean(created.isResultAwaiting);
    created.syllabusUnits = parsedUnits;
    created.allowedMaterials = parsedAllowed;

    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update Exam
app.put('/api/exams/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const {
      courseId,
      title,
      examCategory,
      examType,
      examDate,
      startTime,
      endTime,
      roomOrLab,
      seatNumber,
      session,
      maxMarks,
      marksObtained,
      isResultAwaiting,
      syllabusUnits,
      allowedMaterials,
      notes,
    } = req.body;

    const existing = db.prepare('SELECT * FROM exams WHERE id = ? AND user_id = ?').get(id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Exam not found or access denied.' });
    }

    const syllabusJson = Array.isArray(syllabusUnits)
      ? JSON.stringify(syllabusUnits)
      : existing.syllabus_units;

    const allowedJson = allowedMaterials !== undefined
      ? (Array.isArray(allowedMaterials) ? JSON.stringify(allowedMaterials) : null)
      : existing.allowed_materials;

    const awaitingFlag = isResultAwaiting !== undefined
      ? (isResultAwaiting ? 1 : 0)
      : (marksObtained !== undefined && marksObtained !== '' ? 0 : existing.is_result_awaiting);

    db.prepare(`
      UPDATE exams
      SET course_id = ?,
          title = COALESCE(?, title),
          exam_category = COALESCE(?, exam_category),
          exam_type = COALESCE(?, exam_type),
          exam_date = COALESCE(?, exam_date),
          start_time = ?,
          end_time = ?,
          room_or_lab = ?,
          seat_number = ?,
          session = COALESCE(?, session),
          max_marks = ?,
          marks_obtained = ?,
          is_result_awaiting = ?,
          syllabus_units = ?,
          allowed_materials = ?,
          notes = ?
      WHERE id = ? AND user_id = ?
    `).run(
      courseId !== undefined ? courseId : existing.course_id,
      title || null,
      examCategory || null,
      examType || null,
      examDate || null,
      startTime !== undefined ? startTime : existing.start_time,
      endTime !== undefined ? endTime : existing.end_time,
      roomOrLab !== undefined ? roomOrLab : existing.room_or_lab,
      seatNumber !== undefined ? seatNumber : existing.seat_number,
      session || null,
      maxMarks !== undefined && maxMarks !== '' ? Number(maxMarks) : existing.max_marks,
      awaitingFlag ? null : (marksObtained !== undefined && marksObtained !== '' ? Number(marksObtained) : existing.marks_obtained),
      awaitingFlag,
      syllabusJson,
      allowedJson,
      notes !== undefined ? notes : existing.notes,
      id,
      req.user.id
    );

    const updated = db.prepare(`
      SELECT id, user_id as userId, course_id as courseId, title,
             exam_category as examCategory, exam_type as examType,
             exam_date as examDate, start_time as startTime, end_time as endTime,
             room_or_lab as roomOrLab, seat_number as seatNumber,
             COALESCE(session, 'morning') as session,
             max_marks as maxMarks,
             marks_obtained as marksObtained,
             COALESCE(is_result_awaiting, 0) as isResultAwaiting,
             syllabus_units as syllabusUnitsRaw,
             allowed_materials as allowedMaterialsRaw,
             COALESCE(semester_number, 1) as semesterNumber, notes, created_at as createdAt
      FROM exams WHERE id = ?
    `).get(id);

    let parsedUnits = [];
    if (updated.syllabusUnitsRaw) {
      try {
        parsedUnits = JSON.parse(updated.syllabusUnitsRaw);
      } catch {
        parsedUnits = [];
      }
    }
    let parsedAllowed = [];
    if (updated.allowedMaterialsRaw) {
      try {
        parsedAllowed = JSON.parse(updated.allowedMaterialsRaw);
      } catch {
        parsedAllowed = [];
      }
    }
    delete updated.syllabusUnitsRaw;
    delete updated.allowedMaterialsRaw;
    updated.isResultAwaiting = Boolean(updated.isResultAwaiting);
    updated.syllabusUnits = parsedUnits;
    updated.allowedMaterials = parsedAllowed;

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Exam
app.delete('/api/exams/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM exams WHERE id = ? AND user_id = ?').run(id, req.user.id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------------------------
// CALENDAR SYNC & WEBCAL FEED ROUTES
// ----------------------------------------------------------------------------

// Get or Create User Calendar Sync Token
app.post('/api/calendar/token', requireAuth, (req, res) => {
  try {
    const userId = req.user.id;
    let row = db.prepare('SELECT token FROM calendar_tokens WHERE user_id = ?').get(userId);
    if (!row) {
      const token = crypto.randomBytes(20).toString('hex');
      const id = crypto.randomUUID();
      db.prepare('INSERT INTO calendar_tokens (id, user_id, token) VALUES (?, ?, ?)').run(id, userId, token);
      row = { token };
    }
    res.json({ token: row.token });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Regenerate Calendar Sync Token
app.post('/api/calendar/token/regenerate', requireAuth, (req, res) => {
  try {
    const userId = req.user.id;
    const newToken = crypto.randomBytes(20).toString('hex');
    const existing = db.prepare('SELECT id FROM calendar_tokens WHERE user_id = ?').get(userId);
    if (existing) {
      db.prepare('UPDATE calendar_tokens SET token = ? WHERE user_id = ?').run(newToken, userId);
    } else {
      db.prepare('INSERT INTO calendar_tokens (id, user_id, token) VALUES (?, ?, ?)').run(crypto.randomUUID(), userId, newToken);
    }
    res.json({ token: newToken });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public WebCal / ICS Feed (No Authorization header required; token-authenticated)
app.get('/api/calendar/feed/:token.ics', (req, res) => {
  try {
    const { token } = req.params;
    const tokenRow = db.prepare('SELECT user_id FROM calendar_tokens WHERE token = ?').get(token);
    if (!tokenRow) {
      return res.status(404).send('Calendar subscription feed not found or expired.');
    }
    const userId = tokenRow.user_id;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!user) {
      return res.status(404).send('User not found.');
    }

    const courses = db.prepare('SELECT * FROM courses WHERE user_id = ?').all(userId);
    const slots = db.prepare('SELECT * FROM time_slots WHERE user_id = ?').all(userId);
    const exams = db.prepare('SELECT * FROM exams WHERE user_id = ?').all(userId);
    const tasks = db.prepare('SELECT * FROM tasks WHERE user_id = ?').all(userId);

    const icsContent = buildCalendarFeedICS(user, slots, courses, exams, tasks);

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `inline; filename="academic_schedule_${token.substring(0, 8)}.ics"`);
    res.send(icsContent);
  } catch (err) {
    res.status(500).send('Error generating calendar feed: ' + err.message);
  }
});

// ----------------------------------------------------------------------------
// ACADEMIC HOLIDAYS & RECESS ROUTES
// ----------------------------------------------------------------------------

// Fetch Holidays
app.get('/api/holidays/:userId', requireAuth, (req, res) => {
  try {
    const { userId } = req.params;
    if (req.user.id !== userId) {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }

    const holidays = db.prepare(`
      SELECT id, user_id as userId, title, start_date as startDate, end_date as endDate,
             (is_off_day = 1) as isOffDay, notes,
             COALESCE(semester_number, 1) as semesterNumber, created_at as createdAt
      FROM academic_holidays
      WHERE user_id = ?
      ORDER BY start_date ASC
    `).all(userId).map(h => ({ ...h, isOffDay: Boolean(h.isOffDay) }));

    res.json(holidays);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Holiday
app.post('/api/holidays', requireAuth, (req, res) => {
  try {
    const { userId, title, startDate, endDate, isOffDay, notes, semesterNumber } = req.body;
    const effectiveUserId = req.user.id || userId;
    const userRow = db.prepare('SELECT active_semester_number FROM users WHERE id = ?').get(effectiveUserId);
    const semNumber = Number(semesterNumber) || userRow?.active_semester_number || 1;
    const holidayId = crypto.randomUUID();

    db.prepare(`
      INSERT INTO academic_holidays (id, user_id, title, start_date, end_date, is_off_day, notes, semester_number)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      holidayId,
      effectiveUserId,
      title.trim(),
      startDate,
      endDate,
      isOffDay === false ? 0 : 1,
      notes || null,
      semNumber
    );

    const created = db.prepare(`
      SELECT id, user_id as userId, title, start_date as startDate, end_date as endDate,
             (is_off_day = 1) as isOffDay, notes,
             COALESCE(semester_number, 1) as semesterNumber, created_at as createdAt
      FROM academic_holidays WHERE id = ?
    `).get(holidayId);

    created.isOffDay = Boolean(created.isOffDay);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Holiday
app.delete('/api/holidays/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM academic_holidays WHERE id = ? AND user_id = ?').run(id, req.user.id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Schedule Day Override (e.g. Run Monday Timetable on Saturday)
app.post('/api/schedule-overrides', requireAuth, (req, res) => {
  try {
    const { userId, date, runDaySchedule, reason } = req.body;
    const effectiveUserId = req.user.id || userId;
    const overrideId = crypto.randomUUID();

    // Check if an override for this date already exists; if so, replace it
    const existing = db.prepare('SELECT id FROM schedule_overrides WHERE user_id = ? AND date = ?').get(effectiveUserId, date);
    if (existing) {
      db.prepare(`
        UPDATE schedule_overrides
        SET run_day_schedule = ?, reason = ?
        WHERE id = ?
      `).run(runDaySchedule, reason || null, existing.id);

      const updated = db.prepare(`
        SELECT id, user_id as userId, date, run_day_schedule as runDaySchedule, reason, created_at as createdAt
        FROM schedule_overrides WHERE id = ?
      `).get(existing.id);
      return res.json(updated);
    }

    db.prepare(`
      INSERT INTO schedule_overrides (id, user_id, date, run_day_schedule, reason)
      VALUES (?, ?, ?, ?, ?)
    `).run(overrideId, effectiveUserId, date, runDaySchedule, reason || null);

    const created = db.prepare(`
      SELECT id, user_id as userId, date, run_day_schedule as runDaySchedule, reason, created_at as createdAt
      FROM schedule_overrides WHERE id = ?
    `).get(overrideId);

    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Schedule Override
app.delete('/api/schedule-overrides/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    db.prepare('DELETE FROM schedule_overrides WHERE id = ? AND user_id = ?').run(id, req.user.id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update User Profile
app.put('/api/users/profile', requireAuth, (req, res) => {
  try {
    const {
      id,
      name,
      username,
      pin,
      rollNumber,
      collegeName,
      branch,
      degreeType,
      semester,
      semesterStartDate,
      classesEndDate,
      studentBatch,
      excusedPolicy,
      collegeMinAttendance,
      personalGoalAttendance,
      theme,
    } = req.body;

    if (req.user.id !== id) {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }

    const minAtt = collegeMinAttendance !== undefined ? Number(collegeMinAttendance) : null;
    let persGoal = personalGoalAttendance !== undefined ? Number(personalGoalAttendance) : null;
    if (minAtt !== null && persGoal !== null && persGoal < minAtt) {
      persGoal = minAtt;
    }

    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'User not found.' });
    }

    db.prepare(`
      UPDATE users
      SET full_name = COALESCE(?, full_name),
          username = ?,
          pin = ?,
          roll_number = ?,
          college_name = COALESCE(?, college_name),
          branch = COALESCE(?, branch),
          degree_type = COALESCE(?, degree_type),
          semester = COALESCE(?, semester),
          semester_start_date = ?,
          classes_end_date = ?,
          student_batch = ?,
          excused_policy = COALESCE(?, excused_policy),
          college_min_attendance = COALESCE(?, college_min_attendance),
          personal_attendance_goal = COALESCE(?, personal_attendance_goal),
          target_attendance_percentage = COALESCE(?, target_attendance_percentage),
          theme_preference = COALESCE(?, theme_preference)
      WHERE id = ?
    `).run(
      name || null,
      username !== undefined ? (username ? username.trim() : null) : existing.username,
      pin !== undefined ? (pin ? pin.trim() : null) : existing.pin,
      rollNumber !== undefined ? (rollNumber ? rollNumber.trim() : null) : existing.roll_number,
      collegeName || null,
      branch || null,
      degreeType || null,
      semester || null,
      semesterStartDate !== undefined ? semesterStartDate : existing.semester_start_date,
      classesEndDate !== undefined ? classesEndDate : existing.classes_end_date,
      studentBatch !== undefined ? studentBatch : existing.student_batch,
      excusedPolicy || null,
      minAtt,
      persGoal,
      minAtt,
      theme || null,
      id
    );

    const updated = db.prepare(`
      SELECT id, full_name as name, email, username, pin, password_hash,
             country, college_name as collegeName,
             branch, degree_type as degreeType, semester, total_semesters as totalSemesters,
             active_semester_number as activeSemesterNumber, admission_type as admissionType,
             semester_start_date as semesterStartDate, classes_end_date as classesEndDate,
             student_batch as studentBatch, roll_number as rollNumber,
             target_cgpa as targetCgpa, grading_scale as gradingScale,
             excused_policy as excusedPolicy, initial_attendance_pct as initialAttendancePct,
             college_min_attendance as collegeMinAttendance,
             personal_attendance_goal as personalGoalAttendance, theme_preference as theme
      FROM users WHERE id = ?
    `).get(id);

    updated.email = updated.email || undefined;
    updated.username = updated.username || undefined;
    updated.pin = updated.pin || undefined;
    updated.hasPassword = Boolean(updated.password_hash);
    delete updated.password_hash;
    updated.requirePinOnSwitch = Boolean(updated.pin);
    updated.collegeMinAttendance = Number(updated.collegeMinAttendance || 75);
    updated.personalGoalAttendance = Number(updated.personalGoalAttendance || updated.collegeMinAttendance);
    updated.targetAttendance = updated.collegeMinAttendance;
    if (updated.initialAttendancePct != null) {
      updated.initialAttendancePct = Number(updated.initialAttendancePct);
    }

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Mid-Semester Catch-Up Endpoint (for existing users to calibrate anytime)
app.post('/api/users/mid-sem-catchup', requireAuth, (req, res) => {
  try {
    const { attendancePct, completedTasks, pendingTasks, conductedExams, applyToExistingCourses } = req.body;
    const userId = req.user.id;

    const userRow = db.prepare('SELECT active_semester_number FROM users WHERE id = ?').get(userId);
    const activeSemNumber = userRow?.active_semester_number || 1;

    const catchupTx = db.transaction(() => {
      // 1. Update initial attendance pct if provided
      if (attendancePct != null) {
        db.prepare('UPDATE users SET initial_attendance_pct = ? WHERE id = ?').run(Number(attendancePct), userId);

        // Optionally apply to active courses that currently have 0 attendance records
        if (applyToExistingCourses) {
          const courses = db.prepare('SELECT id, baseline_classes_held, baseline_attended_classes FROM courses WHERE user_id = ? AND semester_number = ?').all(userId, activeSemNumber);
          const updateCourseBaseline = db.prepare('UPDATE courses SET baseline_classes_held = ?, baseline_attended_classes = ? WHERE id = ?');
          for (const c of courses) {
            if (Number(c.baseline_classes_held) > 0) continue; // Preserve existing per-course ERP baselines
            const assumedHeld = 30;
            const assumedAttended = Math.round(assumedHeld * (Number(attendancePct) / 100));
            updateCourseBaseline.run(assumedHeld, assumedAttended, c.id);
          }
        }
      }

      // 2. Insert completed tasks
      if (Array.isArray(completedTasks) && completedTasks.length > 0) {
        const insertTask = db.prepare(`
          INSERT INTO tasks (
            id, user_id, course_id, title, due_date, due_time, priority, status, category, semester_number, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'medium', 'completed', 'assignment', ?, datetime('now'))
        `);
        for (const t of completedTasks) {
          if (!t || !t.title) continue;
          insertTask.run(
            crypto.randomUUID(),
            userId,
            t.courseId || null,
            t.title.trim(),
            t.dueDate || new Date().toISOString().split('T')[0],
            t.dueTime || '23:59',
            activeSemNumber
          );
        }
      }

      // 3. Insert pending tasks
      if (Array.isArray(pendingTasks) && pendingTasks.length > 0) {
        const insertPending = db.prepare(`
          INSERT INTO tasks (
            id, user_id, course_id, title, due_date, due_time, priority, status, category, submission_url, semester_number, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'assignment', ?, ?, datetime('now'))
        `);
        for (const t of pendingTasks) {
          if (!t || !t.title) continue;
          insertPending.run(
            crypto.randomUUID(),
            userId,
            t.courseId || null,
            t.title.trim(),
            t.dueDate || new Date().toISOString().split('T')[0],
            t.dueTime || '23:59',
            t.priority || 'medium',
            t.status || 'todo',
            t.submissionUrl || null,
            activeSemNumber
          );
        }
      }

      // 4. Insert conducted exams (and link course-scoped ones to assessment_items)
      if (Array.isArray(conductedExams) && conductedExams.length > 0) {
        const insertExam = db.prepare(`
          INSERT INTO exams (
            id, user_id, course_id, title, exam_category, exam_type, exam_date,
            max_marks, marks_obtained, is_result_awaiting, semester_number, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Conducted prior to onboarding')
        `);
        const insertAssess = db.prepare(`
          INSERT INTO assessment_items (
            id, user_id, course_id, category, custom_title, component_tag,
            raw_max_marks, score, weightage_percent, is_compulsory, is_dropped,
            exam_date, status, semester_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            custom_title = excluded.custom_title,
            component_tag = excluded.component_tag,
            raw_max_marks = excluded.raw_max_marks,
            score = excluded.score,
            exam_date = excluded.exam_date,
            status = excluded.status
        `);
        for (const e of conductedExams) {
          if (!e || !e.title) continue;
          const isAwaiting = Boolean(e.isResultAwaiting);
          const examId = crypto.randomUUID();
          const examDateVal = e.examDate || new Date().toISOString().split('T')[0];
          const examCat = e.examCategory || 'mtt';
          const examTyp = e.examType || 'theory';
          const maxM = e.maxMarks != null ? Number(e.maxMarks) : null;
          const obtM = !isAwaiting && e.marksObtained != null ? Number(e.marksObtained) : null;

          insertExam.run(
            examId,
            userId,
            e.courseId || null,
            e.title.trim(),
            examCat,
            examTyp,
            examDateVal,
            maxM,
            obtM,
            isAwaiting ? 1 : 0,
            activeSemNumber
          );

          if (e.courseId) {
            const assessCat = examCat === 'ett' ? 'end' : examCat === 'mtt' ? 'mid' : 'continuous';
            const compTag = examTyp === 'practical' || examCat === 'viva'
              ? (examCat === 'viva' ? 'viva' : 'practical')
              : examCat === 'project'
              ? 'project'
              : 'theory';
            insertAssess.run(
              `exitem_${examId}`,
              userId,
              e.courseId,
              assessCat,
              e.title.trim(),
              compTag,
              maxM ?? 30,
              obtM,
              assessCat === 'continuous' ? 12.5 : null,
              examDateVal,
              !isAwaiting && obtM != null ? 'declared' : 'completed',
              activeSemNumber
            );
          }
        }
      }
    });

    catchupTx();

    const data = fetchFullStudentData(userId);
    res.json({ success: true, data });
  } catch (err) {
    console.error('Mid-Sem Catch-up Error:', err);
    res.status(500).json({ error: 'Failed to process mid-semester catch-up: ' + err.message });
  }
});

// Clear / Wipe Student Data (Atomic Transaction)
app.post('/api/data/wipe', requireAuth, (req, res) => {
  try {
    const { userId } = req.body;
    if (req.user.id !== userId) {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }

    const wipeTx = db.transaction(() => {
      db.prepare('DELETE FROM assessment_items WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM course_assessment_schemes WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM attendance_records WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM tasks WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM time_slots WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM exams WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM academic_holidays WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM schedule_overrides WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM courses WHERE user_id = ?').run(userId);
    });

    wipeTx();
    res.json({ success: true, message: 'All student data cleared successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Student Account & All Data (Atomic Transaction)
app.delete('/api/users/:id', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const { pin, password } = req.body || {};

    const targetUser = db.prepare('SELECT id, pin, password_hash FROM users WHERE id = ?').get(id);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    let authorized = false;
    if (pin && targetUser.pin && targetUser.pin.trim() === String(pin).trim()) authorized = true;
    if (password && targetUser.password_hash && bcrypt.compareSync(password, targetUser.password_hash)) authorized = true;
    if (!targetUser.pin && !targetUser.password_hash && req.user.id === id) authorized = true;

    if (!authorized) {
      return res.status(403).json({ error: 'Forbidden: Valid PIN or Password required to delete this account.' });
    }

    const deleteAccountTx = db.transaction(() => {
      db.prepare('DELETE FROM attendance_records WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM tasks WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM time_slots WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM exams WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM academic_holidays WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM schedule_overrides WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM academic_semesters WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM courses WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
    });

    deleteAccountTx();
    res.json({ success: true, message: 'Student account and all associated data permanently deleted.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Restore Student Data Backup to SQLite (Atomic Transaction)
app.post('/api/data/restore', requireAuth, (req, res) => {
  try {
    const { userId, data } = req.body;
    if (req.user.id !== userId) {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }
    if (!userId || !data) {
      return res.status(400).json({ error: 'User ID and backup data are required.' });
    }

    const restoreTx = db.transaction(() => {
      // 1. Clear existing user data
      db.prepare('DELETE FROM assessment_items WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM course_assessment_schemes WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM attendance_records WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM tasks WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM time_slots WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM exams WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM academic_holidays WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM schedule_overrides WHERE user_id = ?').run(userId);
      db.prepare('DELETE FROM courses WHERE user_id = ?').run(userId);

      // 2. Insert courses & track mapping (always mint fresh PKs to avoid cross-user PK collisions)
      const courseIdMap = new Map();
      if (Array.isArray(data.courses)) {
        const insertCourse = db.prepare(`
          INSERT INTO courses (
            id, user_id, code, name, professor, default_room, color_hex,
            credits, attendance_goal, total_classes_held, attended_classes,
            baseline_classes_held, baseline_attended_classes,
            syllabus_url, drive_folder_link, professor_email, cabin_room,
            semester_number, bonus_classes, bonus_percentage, bonus_reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (const c of data.courses) {
          const newCourseId = crypto.randomUUID();
          if (c.id) courseIdMap.set(c.id, newCourseId);
          insertCourse.run(
            newCourseId,
            userId,
            c.code || 'COURSE',
            c.name || 'Untitled Course',
            c.professor || null,
            c.defaultRoom || null,
            c.color || '#3b82f6',
            c.credits || 3,
            c.attendanceGoal != null ? c.attendanceGoal : 75,
            c.totalClasses || 0,
            c.attendedClasses || 0,
            c.baselineClassesHeld || 0,
            c.baselineAttendedClasses || 0,
            c.syllabusUrl || null,
            c.driveFolderLink || null,
            c.professorEmail || null,
            c.cabinRoom || null,
            c.semesterNumber || 1,
            c.bonusClasses || 0,
            c.bonusPercentage || 0,
            c.bonusReason || null
          );
        }
      }

      // 3. Insert Time Slots
      if (Array.isArray(data.timeSlots)) {
        const insertSlot = db.prepare(`
          INSERT INTO time_slots (
            id, user_id, course_id, day_of_week, start_time, end_time, room, slot_type, notes,
            recurrence, is_one_off, specific_date, batch, duration_multiplier, semester_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (const s of data.timeSlots) {
          const targetCourseId = courseIdMap.get(s.courseId);
          if (!targetCourseId) continue;
          const slotId = crypto.randomUUID();
          insertSlot.run(
            slotId,
            userId,
            targetCourseId,
            s.day,
            s.startTime,
            s.endTime,
            s.room || null,
            s.type || 'Lecture',
            s.notes || null,
            s.recurrence || 'all',
            s.isOneOff ? 1 : 0,
            s.specificDate || null,
            s.batch || null,
            s.durationMultiplier || 1,
            s.semesterNumber || 1
          );
        }
      }

      // 4. Insert Tasks & Subtasks
      const taskIdMap = new Map();
      if (Array.isArray(data.tasks)) {
        const insertTask = db.prepare(`
          INSERT INTO tasks (
            id, user_id, course_id, title, description, due_date, due_time, priority, status, category,
            submission_url, ca_component_id, score_obtained, max_score, semester_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        const insertSubtask = db.prepare(`
          INSERT INTO subtasks (id, task_id, title, is_completed, sort_order)
          VALUES (?, ?, ?, ?, ?)
        `);

        for (const t of data.tasks) {
          const targetCourseId = t.courseId ? courseIdMap.get(t.courseId) || null : null;
          const newTaskId = crypto.randomUUID();
          if (t.id) taskIdMap.set(t.id, newTaskId);
          insertTask.run(
            newTaskId,
            userId,
            targetCourseId,
            t.title || 'Untitled Task',
            t.description || null,
            t.dueDate || new Date().toISOString().split('T')[0],
            t.dueTime || '23:59',
            t.priority || 'medium',
            t.status || 'todo',
            t.category || 'assignment',
            t.submissionUrl || null,
            t.caComponentId || null,
            t.scoreObtained !== undefined && t.scoreObtained !== null ? Number(t.scoreObtained) : null,
            t.maxScore !== undefined && t.maxScore !== null ? Number(t.maxScore) : null,
            t.semesterNumber || 1
          );

          if (Array.isArray(t.subtasks)) {
            for (let i = 0; i < t.subtasks.length; i++) {
              const st = t.subtasks[i];
              const stId = crypto.randomUUID();
              insertSubtask.run(stId, newTaskId, st.title, st.completed ? 1 : 0, i);
            }
          }
        }
      }

      // 5. Insert Attendance Records
      if (Array.isArray(data.attendanceRecords)) {
        const insertAtt = db.prepare(`
          INSERT INTO attendance_records (
            id, user_id, course_id, log_date, status, note, document_ref, periods_count, semester_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (const a of data.attendanceRecords) {
          const targetCourseId = courseIdMap.get(a.courseId);
          if (!targetCourseId) continue;
          const attId = crypto.randomUUID();
          insertAtt.run(
            attId,
            userId,
            targetCourseId,
            a.date || new Date().toISOString().split('T')[0],
            a.status || 'present',
            a.note || null,
            a.documentRef || null,
            a.periodsCount || 1,
            Number(a.semesterNumber) || 1
          );
        }
      }

      // 6. Insert Academic Semesters
      if (Array.isArray(data.semesters) && data.semesters.length > 0) {
        db.prepare('DELETE FROM academic_semesters WHERE user_id = ?').run(userId);
        const insertSem = db.prepare(`
          INSERT INTO academic_semesters (
            id, user_id, semester_number, title, status, start_date, end_date,
            final_attendance_pct, credits_earned, sgpa, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (const s of data.semesters) {
          insertSem.run(
            crypto.randomUUID(),
            userId,
            s.semesterNumber,
            s.title || `Semester ${s.semesterNumber}`,
            s.status || 'active',
            s.startDate || null,
            s.endDate || null,
            s.finalAttendancePct !== undefined ? s.finalAttendancePct : null,
            s.creditsEarned !== undefined ? s.creditsEarned : 0,
            s.sgpa !== undefined ? s.sgpa : null,
            s.notes || null
          );
        }
      }

      // Pre-allocate standalone assessment IDs so acitem_* exams preserve 1:1 link
      const assessmentIdMap = new Map();
      if (Array.isArray(data.assessments)) {
        for (const item of data.assessments) {
          if (
            typeof item.id === 'string' &&
            !item.id.startsWith('exitem_') &&
            !item.id.startsWith('taskca_')
          ) {
            assessmentIdMap.set(item.id, crypto.randomUUID());
          }
        }
      }

      // 7. Insert Exams
      const examIdMap = new Map();
      if (Array.isArray(data.exams) && data.exams.length > 0) {
        const insertEx = db.prepare(`
          INSERT INTO exams (
            id, user_id, course_id, title, exam_category, exam_type, exam_date,
            start_time, end_time, room_or_lab, seat_number, session, max_marks, marks_obtained,
            is_result_awaiting, syllabus_units, semester_number, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (const ex of data.exams) {
          const targetCourseId = ex.courseId ? courseIdMap.get(ex.courseId) || null : null;
          let exId = crypto.randomUUID();
          if (typeof ex.id === 'string' && ex.id.startsWith('acitem_')) {
            const mappedAssess = assessmentIdMap.get(ex.id.slice(7));
            if (mappedAssess) exId = `acitem_${mappedAssess}`;
          }
          if (ex.id) examIdMap.set(ex.id, exId);
          insertEx.run(
            exId,
            userId,
            targetCourseId,
            ex.title || 'Untitled Exam',
            ex.examCategory || 'mtt',
            ex.examType || 'theory',
            ex.examDate || new Date().toISOString().split('T')[0],
            ex.startTime || null,
            ex.endTime || null,
            ex.roomOrLab || null,
            ex.seatNumber || null,
            ex.session || 'morning',
            ex.maxMarks !== undefined && ex.maxMarks !== '' ? Number(ex.maxMarks) : null,
            ex.marksObtained !== undefined && ex.marksObtained !== '' ? Number(ex.marksObtained) : null,
            ex.isResultAwaiting ? 1 : 0,
            Array.isArray(ex.syllabusUnits) ? JSON.stringify(ex.syllabusUnits) : null,
            Number(ex.semesterNumber) || 1,
            ex.notes || null
          );
        }
      }

      // 8. Insert Academic Holidays
      if (Array.isArray(data.holidays)) {
        const insertHoliday = db.prepare(`
          INSERT INTO academic_holidays (
            id, user_id, title, start_date, end_date, is_off_day, notes, semester_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const h of data.holidays) {
          if (!h.startDate || !h.endDate) continue;
          insertHoliday.run(
            crypto.randomUUID(),
            userId,
            h.title || 'Holiday',
            h.startDate,
            h.endDate,
            h.isOffDay !== false ? 1 : 0,
            h.notes || null,
            h.semesterNumber || 1
          );
        }
      }

      // 9. Insert Schedule Overrides
      if (Array.isArray(data.scheduleOverrides)) {
        const insertOverride = db.prepare(`
          INSERT INTO schedule_overrides (
            id, user_id, date, run_day_schedule, reason
          ) VALUES (?, ?, ?, ?, ?)
        `);
        for (const o of data.scheduleOverrides) {
          if (!o.date || !o.runDaySchedule) continue;
          insertOverride.run(
            crypto.randomUUID(),
            userId,
            o.date,
            o.runDaySchedule,
            o.reason || null
          );
        }
      }

      // 9b. Insert Assessment Schemes & Items
      const schemeIdMap = new Map();
      if (Array.isArray(data.assessmentSchemes)) {
        const insertScheme = db.prepare(`
          INSERT INTO course_assessment_schemes (
            id, user_id, course_id, ca_evaluation_rule, ca_weight_mode, mtt_weight_mode, ett_weight_mode, ca_best_count,
            ca_weightage_total, mtt_weightage_total, ett_weightage_total,
            attendance_weightage_total, has_separate_theory_practical_mtt,
            has_separate_theory_practical_ett, notes, semester_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const sch of data.assessmentSchemes) {
          const targetCourseId = courseIdMap.get(sch.courseId);
          if (!targetCourseId) continue;
          const schId = crypto.randomUUID();
          if (sch.id) schemeIdMap.set(sch.id, schId);
          insertScheme.run(
            schId,
            userId,
            targetCourseId,
            sch.caEvaluationRule || 'all_mandatory',
            sch.caWeightMode || 'equal',
            sch.mttWeightMode || 'equal',
            sch.ettWeightMode || 'equal',
            sch.caBestCount || 2,
            sch.caWeightageTotal ?? 25,
            sch.mttWeightageTotal ?? 20,
            sch.ettWeightageTotal ?? 50,
            sch.attendanceWeightageTotal ?? 5,
            sch.hasSeparateTheoryPracticalMtt ? 1 : 0,
            sch.hasSeparateTheoryPracticalEtt ? 1 : 0,
            sch.notes || null,
            sch.semesterNumber || 1
          );
        }
      }

      if (Array.isArray(data.assessments)) {
        const insertAssessment = db.prepare(`
          INSERT INTO assessment_items (
            id, user_id, course_id, scheme_id, category, custom_title, component_tag,
            raw_max_marks, score, weightage_percent, is_compulsory, is_dropped,
            exam_date, start_time, end_time, room_or_lab, seat_number, status, semester_number
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const item of data.assessments) {
          const targetCourseId = courseIdMap.get(item.courseId);
          if (!targetCourseId) continue;
          const targetSchemeId = item.schemeId ? schemeIdMap.get(item.schemeId) || null : null;
          const restoredWeight =
            item.weightagePercent !== undefined && item.weightagePercent !== null
              ? Number(item.weightagePercent)
              : (item.category === 'continuous' || !item.category ? 12.5 : null);
          let remappedId = (item.id && assessmentIdMap.get(item.id)) || crypto.randomUUID();
          if (typeof item.id === 'string' && item.id.startsWith('exitem_')) {
            const mappedExam = examIdMap.get(item.id.slice(7));
            if (mappedExam) remappedId = `exitem_${mappedExam}`;
          } else if (typeof item.id === 'string' && item.id.startsWith('taskca_')) {
            const mappedTask = taskIdMap.get(item.id.slice(7));
            if (mappedTask) remappedId = `taskca_${mappedTask}`;
          }
          insertAssessment.run(
            remappedId,
            userId,
            targetCourseId,
            targetSchemeId,
            item.category || 'continuous',
            (item.customTitle || 'Assessment').trim(),
            item.componentTag || 'general',
            item.rawMaxMarks ?? 30,
            item.score ?? null,
            restoredWeight,
            item.isCompulsory ? 1 : 0,
            item.examDate || null,
            item.startTime || null,
            item.endTime || null,
            item.roomOrLab || null,
            item.seatNumber || null,
            item.status || 'upcoming',
            item.semesterNumber || 1
          );
        }
      }

      // 9c. Restore User Attendance Policy & Grade Boundaries
      if (data.attendancePolicy) {
        const p = data.attendancePolicy;
        db.prepare(`
          INSERT INTO user_attendance_policies (
            user_id, max_attendance_marks, full_marks_floor, debarment_floor,
            decrement_step_pct, internal_eligibility_threshold_pct, grading_scale,
            custom_grade_boundaries, target_cgpa, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(user_id) DO UPDATE SET
            max_attendance_marks = excluded.max_attendance_marks,
            full_marks_floor = excluded.full_marks_floor,
            debarment_floor = excluded.debarment_floor,
            decrement_step_pct = excluded.decrement_step_pct,
            internal_eligibility_threshold_pct = excluded.internal_eligibility_threshold_pct,
            grading_scale = excluded.grading_scale,
            custom_grade_boundaries = excluded.custom_grade_boundaries,
            target_cgpa = excluded.target_cgpa,
            updated_at = datetime('now')
        `).run(
          userId,
          p.maxAttendanceMarks ?? 5.0,
          p.fullMarksFloor ?? 90.0,
          p.debarmentFloor ?? 75.0,
          p.decrementStepPct ?? 5.0,
          p.internalEligibilityThresholdPct ?? 40.0,
          p.gradingScale || '10-point',
          p.customGradeBoundaries ? JSON.stringify(p.customGradeBoundaries) : null,
          p.targetCgpa ?? 8.5
        );
      }

      // 9d. Restore Academic Semesters Vault if present
      if (Array.isArray(data.semesters) && data.semesters.length > 0) {
        db.prepare('DELETE FROM academic_semesters WHERE user_id = ?').run(userId);
        const insertSem = db.prepare(`
          INSERT INTO academic_semesters (
            id, user_id, semester_number, title, status, start_date, end_date,
            final_attendance_pct, credits_earned, sgpa, notes, marksheet_ref
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const sem of data.semesters) {
          insertSem.run(
            crypto.randomUUID(),
            userId,
            sem.semesterNumber || 1,
            sem.title || `Semester ${sem.semesterNumber || 1}`,
            sem.status || 'archived',
            sem.startDate || null,
            sem.endDate || null,
            sem.finalAttendancePct ?? null,
            sem.creditsEarned ?? 0,
            sem.sgpa ?? null,
            sem.notes || null,
            sem.marksheetRef || null
          );
        }
      }

      // 10. Update user theme preference & active semester if present
      if (data.theme) {
        db.prepare('UPDATE users SET theme_preference = ? WHERE id = ?').run(data.theme, userId);
      }
      if (data.activeSemesterNumber) {
        db.prepare('UPDATE users SET active_semester_number = ?, semester = ? WHERE id = ?')
          .run(data.activeSemesterNumber, `Semester ${data.activeSemesterNumber}`, userId);
      }
    });

    restoreTx();

    const restoredData = fetchFullStudentData(userId, data.theme || 'dark-slate');
    res.json({
      success: true,
      message: 'All student data successfully restored to SQLite database.',
      data: restoredData,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------------------------
// SERVE PRODUCTION CLIENT & SPA ROUTING
// ----------------------------------------------------------------------------
app.use(express.static(path.join(__dirname, 'dist')));

// Express 5 compatible catch-all
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    const indexPath = path.join(__dirname, 'dist', 'index.html');
    if (fs.existsSync(indexPath)) {
      return res.sendFile(indexPath);
    }
  }
  next();
});

// Start Server
app.listen(PORT, () => {
  console.log(`🚀 AcademiaSync server running at http://localhost:${PORT}`);
  console.log(`📁 Local database engine: SQLite (${path.relative(__dirname, dbPath)})`);
});

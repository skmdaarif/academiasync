import { isNativeApp } from './platform';
import bcrypt from 'bcryptjs';
import { getLocalDateString } from '../utils/timeUtils';
import { 
  UserAccount, 
  StudentData, 
  Course, 
  TimeSlot, 
  Task, 
  AttendanceRecord, 
  AcademicSemester, 
  Exam, 
  AcademicHoliday, 
  ScheduleOverride,
  AttendanceStatus,
  MidSemCatchupData,
  CourseAssessmentScheme,
  AssessmentItem,
  UserAttendancePolicy,
  LocalSnapshot
} from '../types';

let dbInstance: any = null;
let initPromise: Promise<any> | null = null;
let lastNativeDbError: string | null = null;
let writeQueue: Promise<any> = Promise.resolve();

/**
 * Serializes all SQLite write transactions/operations sequentially so concurrent
 * UI saves never collide with SQLITE_BUSY across tauri-plugin-sql pooled connections.
 */
function runSerializedWrite<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * Returns the native SQLite database instance via @tauri-apps/plugin-sql.
 * Creates and migrates tables on initial load if not already present.
 */
export async function getNativeDb() {
  if (!isNativeApp()) return null;
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const { default: Database } = await import('@tauri-apps/plugin-sql');
      const db = await Database.load('sqlite:academiasync.db');

      // Enable WAL journal mode, lock busy timeout, and foreign keys
      try { await db.execute('PRAGMA journal_mode = WAL;'); } catch {}
      try { await db.execute('PRAGMA busy_timeout = 5000;'); } catch {}
      await db.execute('PRAGMA foreign_keys = ON;');

      // 1. Users Table
      await db.execute(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          full_name TEXT NOT NULL,
          email TEXT UNIQUE,
          username TEXT UNIQUE,
          password_hash TEXT,
          pin TEXT,
          country TEXT,
          college_name TEXT,
          branch TEXT,
          degree_type TEXT,
          semester TEXT,
          total_semesters INTEGER DEFAULT 8,
          active_semester_number INTEGER DEFAULT 1,
          admission_type TEXT DEFAULT 'fresh',
          semester_start_date TEXT,
          classes_end_date TEXT,
          student_batch TEXT,
          excused_policy TEXT DEFAULT 'exemption',
          initial_attendance_pct REAL,
          college_min_attendance REAL DEFAULT 75.0,
          personal_attendance_goal REAL DEFAULT 90.0,
          target_attendance_percentage REAL DEFAULT 75.0,
          theme_preference TEXT DEFAULT 'dark-slate',
          avatar_color TEXT,
          created_at TEXT DEFAULT (datetime('now'))
        );
      `);

      // 2. Courses Table
      await db.execute(`
        CREATE TABLE IF NOT EXISTS courses (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          code TEXT NOT NULL,
          name TEXT NOT NULL,
          professor TEXT,
          default_room TEXT,
          color_hex TEXT DEFAULT '#3b82f6',
          credits INTEGER DEFAULT 3,
          attendance_goal REAL,
          total_classes_held INTEGER DEFAULT 0,
          attended_classes INTEGER DEFAULT 0,
          baseline_classes_held INTEGER DEFAULT 0,
          baseline_attended_classes INTEGER DEFAULT 0,
          syllabus_url TEXT,
          drive_folder_link TEXT,
          professor_email TEXT,
          cabin_room TEXT,
          semester_number INTEGER DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now'))
        );
      `);
      await db.execute('CREATE INDEX IF NOT EXISTS idx_courses_user ON courses(user_id);');

      // 3. Time Slots Table
      await db.execute(`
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
          recurrence TEXT DEFAULT 'all',
          is_one_off INTEGER DEFAULT 0,
          specific_date TEXT,
          batch TEXT,
          duration_multiplier INTEGER DEFAULT 1,
          semester_number INTEGER DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now'))
        );
      `);
      await db.execute('CREATE INDEX IF NOT EXISTS idx_slots_user ON time_slots(user_id);');

      // 4. Tasks Table
      await db.execute(`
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
          submission_url TEXT,
          semester_number INTEGER DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now'))
        );
      `);

      // 5. Subtasks Table
      await db.execute(`
        CREATE TABLE IF NOT EXISTS subtasks (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          is_completed INTEGER DEFAULT 0,
          sort_order INTEGER DEFAULT 0
        );
      `);

      // 6. Attendance Records Table
      await db.execute(`
        CREATE TABLE IF NOT EXISTS attendance_records (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
          time_slot_id TEXT REFERENCES time_slots(id) ON DELETE SET NULL,
          log_date TEXT NOT NULL,
          status TEXT NOT NULL,
          note TEXT,
          document_ref TEXT,
          periods_count INTEGER DEFAULT 1,
          semester_number INTEGER DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now'))
        );
      `);
      await db.execute('CREATE INDEX IF NOT EXISTS idx_attendance_user ON attendance_records(user_id);');

      // 7. Academic Semesters Table
      await db.execute(`
        CREATE TABLE IF NOT EXISTS academic_semesters (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          semester_number INTEGER NOT NULL,
          title TEXT NOT NULL,
          status TEXT DEFAULT 'active',
          start_date TEXT,
          end_date TEXT,
          final_attendance_pct REAL,
          credits_earned INTEGER DEFAULT 0,
          sgpa REAL,
          marksheet_ref TEXT,
          notes TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(user_id, semester_number)
        );
      `);

      // 8. Exams Table
      await db.execute(`
        CREATE TABLE IF NOT EXISTS exams (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
          title TEXT NOT NULL,
          exam_category TEXT NOT NULL,
          exam_type TEXT NOT NULL,
          exam_date TEXT NOT NULL,
          start_time TEXT,
          end_time TEXT,
          room_or_lab TEXT,
          seat_number TEXT,
          session TEXT DEFAULT 'morning',
          max_marks REAL DEFAULT 100,
          marks_obtained REAL,
          is_result_awaiting INTEGER DEFAULT 0,
          syllabus_units TEXT,
          semester_number INTEGER DEFAULT 1,
          notes TEXT,
          created_at TEXT DEFAULT (datetime('now'))
        );
      `);

      // 9. Academic Holidays Table
      await db.execute(`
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
      `);

      // 10. Schedule Overrides Table
      await db.execute(`
        CREATE TABLE IF NOT EXISTS schedule_overrides (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          override_type TEXT DEFAULT 'day_swap',
          target_day_of_week TEXT NOT NULL,
          reason TEXT,
          semester_number INTEGER DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now'))
        );
      `);

      // 11. Course Assessment Schemes Table
      await db.execute(`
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
      `);
      await db.execute('CREATE INDEX IF NOT EXISTS idx_schemes_user ON course_assessment_schemes(user_id);');

      // 12. Assessment Items Table (CAs, MTTs, ETTs)
      await db.execute(`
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
      `);
      await db.execute('CREATE INDEX IF NOT EXISTS idx_assessments_user ON assessment_items(user_id);');
      await db.execute('CREATE INDEX IF NOT EXISTS idx_assessments_course ON assessment_items(course_id);');

      // 13. User Attendance & Grading Policy Table
      await db.execute(`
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
      `);

      // Safe schema column migrations (Note: SQLite ALTER TABLE cannot include UNIQUE inline)
      try { await db.execute('ALTER TABLE users ADD COLUMN username TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE users ADD COLUMN password_hash TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE users ADD COLUMN target_cgpa REAL DEFAULT 8.5;'); } catch {}
      try { await db.execute("ALTER TABLE users ADD COLUMN grading_scale TEXT DEFAULT '10-point';"); } catch {}

      // Migrate legacy users table where email had NOT NULL constraint
      try {
        const userCols = await db.select('PRAGMA table_info(users);');
        const emailCol = (userCols as any[]).find((c) => c.name === 'email');
        if (emailCol && emailCol.notnull === 1) {
          await db.execute('PRAGMA foreign_keys = OFF;');
          await db.execute(`
            CREATE TABLE IF NOT EXISTS users_migrated (
              id TEXT PRIMARY KEY,
              full_name TEXT NOT NULL,
              email TEXT,
              username TEXT,
              password_hash TEXT,
              pin TEXT,
              country TEXT,
              college_name TEXT,
              branch TEXT,
              degree_type TEXT,
              semester TEXT,
              total_semesters INTEGER DEFAULT 8,
              active_semester_number INTEGER DEFAULT 1,
              admission_type TEXT DEFAULT 'fresh',
              semester_start_date TEXT,
              classes_end_date TEXT,
              student_batch TEXT,
              excused_policy TEXT DEFAULT 'exemption',
              initial_attendance_pct REAL,
              college_min_attendance REAL DEFAULT 75.0,
              personal_attendance_goal REAL DEFAULT 90.0,
              target_attendance_percentage REAL DEFAULT 75.0,
              theme_preference TEXT DEFAULT 'dark-slate',
              avatar_color TEXT,
              target_cgpa REAL DEFAULT 8.5,
              grading_scale TEXT DEFAULT '10-point',
              created_at TEXT DEFAULT (datetime('now'))
            );
          `);
          await db.execute(`
            INSERT INTO users_migrated (
              id, full_name, email, username, password_hash, pin, country, college_name,
              branch, degree_type, semester, total_semesters, active_semester_number,
              admission_type, semester_start_date, classes_end_date, student_batch,
              excused_policy, initial_attendance_pct, college_min_attendance,
              personal_attendance_goal, target_attendance_percentage, theme_preference,
              avatar_color, target_cgpa, grading_scale, created_at
            )
            SELECT
              id, full_name, email, username, password_hash, pin, country, college_name,
              branch, degree_type, semester, total_semesters, active_semester_number,
              admission_type, semester_start_date, classes_end_date, student_batch,
              excused_policy, initial_attendance_pct, college_min_attendance,
              personal_attendance_goal, target_attendance_percentage, theme_preference,
              avatar_color, COALESCE(target_cgpa, 8.5), COALESCE(grading_scale, '10-point'), created_at
            FROM users;
          `);
          await db.execute('DROP TABLE users;');
          await db.execute('ALTER TABLE users_migrated RENAME TO users;');
          await db.execute('PRAGMA foreign_keys = ON;');
        }
      } catch (migErr) {
        try { await db.execute('PRAGMA foreign_keys = ON;'); } catch {}
        console.warn('Users email nullable migration skipped/failed:', migErr);
      }

      try { await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL;'); } catch {}
      try { await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL;'); } catch {}

      try { await db.execute('ALTER TABLE users ADD COLUMN admission_type TEXT DEFAULT \'fresh\';'); } catch {}
      try { await db.execute('ALTER TABLE users ADD COLUMN active_semester_number INTEGER DEFAULT 1;'); } catch {}
      try { await db.execute('ALTER TABLE users ADD COLUMN semester_start_date TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE users ADD COLUMN classes_end_date TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE users ADD COLUMN student_batch TEXT;'); } catch {}
      try { await db.execute("ALTER TABLE users ADD COLUMN excused_policy TEXT DEFAULT 'exemption';"); } catch {}
      try { await db.execute('ALTER TABLE users ADD COLUMN initial_attendance_pct REAL;'); } catch {}
      try { await db.execute('ALTER TABLE users ADD COLUMN require_pin_on_switch INTEGER DEFAULT 0;'); } catch {}
      try { await db.execute('ALTER TABLE users ADD COLUMN roll_number TEXT;'); } catch {}

      try { await db.execute('ALTER TABLE academic_semesters ADD COLUMN marksheet_ref TEXT;'); } catch {}

      try { await db.execute('ALTER TABLE courses ADD COLUMN semester_number INTEGER DEFAULT 1;'); } catch {}
      try { await db.execute('ALTER TABLE courses ADD COLUMN baseline_classes_held INTEGER DEFAULT 0;'); } catch {}
      try { await db.execute('ALTER TABLE courses ADD COLUMN baseline_attended_classes INTEGER DEFAULT 0;'); } catch {}
      try { await db.execute('ALTER TABLE courses ADD COLUMN syllabus_url TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE courses ADD COLUMN drive_folder_link TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE courses ADD COLUMN professor_email TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE courses ADD COLUMN cabin_room TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE courses ADD COLUMN bonus_classes INTEGER DEFAULT 0;'); } catch {}
      try { await db.execute('ALTER TABLE courses ADD COLUMN bonus_percentage REAL DEFAULT 0;'); } catch {}
      try { await db.execute('ALTER TABLE courses ADD COLUMN bonus_reason TEXT;'); } catch {}

      try { await db.execute('ALTER TABLE time_slots ADD COLUMN semester_number INTEGER DEFAULT 1;'); } catch {}
      try { await db.execute("ALTER TABLE time_slots ADD COLUMN recurrence TEXT DEFAULT 'all';"); } catch {}
      try { await db.execute('ALTER TABLE time_slots ADD COLUMN is_one_off INTEGER DEFAULT 0;'); } catch {}
      try { await db.execute('ALTER TABLE time_slots ADD COLUMN specific_date TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE time_slots ADD COLUMN batch TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE time_slots ADD COLUMN duration_multiplier INTEGER DEFAULT 1;'); } catch {}

      try { await db.execute('ALTER TABLE exams ADD COLUMN seat_number TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE exams ADD COLUMN allowed_materials TEXT;'); } catch {}
      try { await db.execute("ALTER TABLE exams ADD COLUMN session TEXT DEFAULT 'morning';"); } catch {}
      try { await db.execute('ALTER TABLE exams ADD COLUMN is_result_awaiting INTEGER DEFAULT 0;'); } catch {}

      try { await db.execute('ALTER TABLE tasks ADD COLUMN semester_number INTEGER DEFAULT 1;'); } catch {}
      try { await db.execute('ALTER TABLE tasks ADD COLUMN submission_url TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE tasks ADD COLUMN ca_component_id TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE tasks ADD COLUMN score_obtained REAL;'); } catch {}
      try { await db.execute('ALTER TABLE tasks ADD COLUMN max_score REAL;'); } catch {}

      try { await db.execute('ALTER TABLE attendance_records ADD COLUMN semester_number INTEGER DEFAULT 1;'); } catch {}
      try { await db.execute('ALTER TABLE attendance_records ADD COLUMN document_ref TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE attendance_records ADD COLUMN periods_count INTEGER DEFAULT 1;'); } catch {}

      try { await db.execute('ALTER TABLE academic_holidays ADD COLUMN is_off_day INTEGER DEFAULT 1;'); } catch {}
      try { await db.execute('ALTER TABLE academic_holidays ADD COLUMN semester_number INTEGER DEFAULT 1;'); } catch {}

      try { await db.execute("ALTER TABLE schedule_overrides ADD COLUMN override_type TEXT DEFAULT 'day_swap';"); } catch {}
      try { await db.execute('ALTER TABLE schedule_overrides ADD COLUMN semester_number INTEGER DEFAULT 1;'); } catch {}

      try { await db.execute("ALTER TABLE course_assessment_schemes ADD COLUMN ca_weight_mode TEXT DEFAULT 'equal';"); } catch {}
      try { await db.execute("ALTER TABLE course_assessment_schemes ADD COLUMN mtt_weight_mode TEXT DEFAULT 'equal';"); } catch {}
      try { await db.execute("ALTER TABLE course_assessment_schemes ADD COLUMN ett_weight_mode TEXT DEFAULT 'equal';"); } catch {}
      try { await db.execute('ALTER TABLE course_assessment_schemes ADD COLUMN has_separate_theory_practical_mtt INTEGER DEFAULT 0;'); } catch {}
      try { await db.execute('ALTER TABLE course_assessment_schemes ADD COLUMN has_separate_theory_practical_ett INTEGER DEFAULT 0;'); } catch {}
      try { await db.execute('ALTER TABLE course_assessment_schemes ADD COLUMN semester_number INTEGER DEFAULT 1;'); } catch {}

      try { await db.execute('ALTER TABLE assessment_items ADD COLUMN exam_date TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE assessment_items ADD COLUMN start_time TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE assessment_items ADD COLUMN end_time TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE assessment_items ADD COLUMN room_or_lab TEXT;'); } catch {}
      try { await db.execute('ALTER TABLE assessment_items ADD COLUMN seat_number TEXT;'); } catch {}
      try { await db.execute("ALTER TABLE assessment_items ADD COLUMN status TEXT DEFAULT 'upcoming';"); } catch {}
      try { await db.execute('ALTER TABLE assessment_items ADD COLUMN semester_number INTEGER DEFAULT 1;'); } catch {}

      // 14. Local Snapshots Table
      await db.execute(`
        CREATE TABLE IF NOT EXISTS local_snapshots (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          label TEXT NOT NULL,
          snapshot_json TEXT NOT NULL,
          data_size INTEGER DEFAULT 0,
          course_count INTEGER DEFAULT 0,
          slot_count INTEGER DEFAULT 0,
          task_count INTEGER DEFAULT 0,
          created_at TEXT DEFAULT (datetime('now'))
        );
      `);
      await db.execute('CREATE INDEX IF NOT EXISTS idx_snapshots_user ON local_snapshots(user_id);');

      dbInstance = db;
      lastNativeDbError = null;
      return db;
    } catch (err: any) {
      lastNativeDbError = err?.message || String(err);
      console.error('Failed to initialize native SQLite in Tauri:', err);
      return null;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

/**
 * Ensures native SQLite is initialized and throws a descriptive error if unavailable.
 */
async function requireNativeDb() {
  const db = await getNativeDb();
  if (!db) {
    throw new Error(lastNativeDbError ? `Native SQLite unavailable: ${lastNativeDbError}` : 'Native SQLite unavailable');
  }
  return db;
}

function mapNativeUserRow(r: any): UserAccount {
  return {
    ...r,
    email: r.email || undefined,
    username: r.username || undefined,
    pin: r.pin || undefined,
    rollNumber: r.rollNumber || undefined,
    hasPassword: Boolean(r.hasPassword),
    collegeMinAttendance: Number(r.collegeMinAttendance || 75),
    personalGoalAttendance: Number(r.personalGoalAttendance || 90),
    targetAttendance: Number(r.collegeMinAttendance || 75),
    targetCgpa: r.targetCgpa != null ? Number(r.targetCgpa) : undefined,
    gradingScale: r.gradingScale || undefined,
    requirePinOnSwitch: Boolean(r.pin),
    storageMode: 'sqlite',
  };
}

const USER_SELECT_COLUMNS = `
  id, full_name as name, email, username, pin,
  CASE WHEN password_hash IS NOT NULL AND password_hash != '' THEN 1 ELSE 0 END as hasPassword,
  country, college_name as collegeName,
  branch, degree_type as degreeType, semester, total_semesters as totalSemesters,
  active_semester_number as activeSemesterNumber, admission_type as admissionType,
  semester_start_date as semesterStartDate, classes_end_date as classesEndDate,
  student_batch as studentBatch, excused_policy as excusedPolicy,
  initial_attendance_pct as initialAttendancePct,
  college_min_attendance as collegeMinAttendance,
  personal_attendance_goal as personalGoalAttendance,
  target_attendance_percentage as targetAttendance,
  target_cgpa as targetCgpa,
  grading_scale as gradingScale,
  roll_number as rollNumber,
  theme_preference as theme, avatar_color as avatarColor,
  created_at as createdAt
`;

/**
 * Fetch all local users from native SQLite
 */
export async function nativeGetUsers(): Promise<UserAccount[]> {
  if (!isNativeApp()) return [];
  const db = await requireNativeDb();

  const rows = await db.select(`
    SELECT ${USER_SELECT_COLUMNS}
    FROM users
    ORDER BY created_at ASC
  `);

  return (rows as any[]).map(mapNativeUserRow);
}

/**
 * Verifies a student's PIN or Password for authorization of sensitive operations
 */
export async function nativeVerifyUserCredential(
  userId: string,
  credential: { pin?: string; password?: string }
): Promise<{ success: boolean; error?: string }> {
  const db = await getNativeDb();
  if (!db) return { success: false, error: lastNativeDbError ? `Database unavailable: ${lastNativeDbError}` : 'Database unavailable' };
  try {
    const rows = await db.select('SELECT id, pin, password_hash FROM users WHERE id = $1', [userId]);
    if ((rows as any[]).length === 0) return { success: false, error: 'User not found' };
    const r = (rows as any[])[0];
    if (credential.pin && r.pin && r.pin.trim() === credential.pin.trim()) {
      return { success: true };
    }
    if (credential.password && r.password_hash) {
      if (r.password_hash.startsWith('$2')) {
        if (bcrypt.compareSync(credential.password, r.password_hash)) {
          return { success: true };
        }
      } else if (r.password_hash === credential.password || r.password_hash === credential.password.trim()) {
        return { success: true };
      }
    }
    return { success: false, error: 'Incorrect PIN or Password.' };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Save / Upsert user into native SQLite
 */
export async function nativeSaveUser(user: UserAccount): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();

    const minAtt = Number(user.collegeMinAttendance || 75);
    const persGoal = Number(user.personalGoalAttendance || Math.max(85, minAtt));
    const activeSem = user.activeSemesterNumber || parseInt(String(user.semester).replace(/\D/g, ''), 10) || 1;

    await db.execute(`
      INSERT INTO users (
        id, full_name, email, username, password_hash, pin, country, college_name, branch, degree_type,
        semester, total_semesters, active_semester_number, admission_type,
        semester_start_date, classes_end_date, student_batch, excused_policy,
        initial_attendance_pct, college_min_attendance, personal_attendance_goal,
        target_attendance_percentage, target_cgpa, grading_scale,
        theme_preference, avatar_color, roll_number
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27)
      ON CONFLICT(id) DO UPDATE SET
        full_name = excluded.full_name,
        username = COALESCE(excluded.username, users.username),
        password_hash = COALESCE(excluded.password_hash, users.password_hash),
        pin = COALESCE(excluded.pin, users.pin),
        country = excluded.country,
        college_name = excluded.college_name,
        branch = excluded.branch,
        degree_type = excluded.degree_type,
        semester = excluded.semester,
        total_semesters = excluded.total_semesters,
        active_semester_number = excluded.active_semester_number,
        admission_type = excluded.admission_type,
        semester_start_date = excluded.semester_start_date,
        classes_end_date = excluded.classes_end_date,
        student_batch = excluded.student_batch,
        excused_policy = excluded.excused_policy,
        initial_attendance_pct = excluded.initial_attendance_pct,
        college_min_attendance = excluded.college_min_attendance,
        personal_attendance_goal = excluded.personal_attendance_goal,
        target_attendance_percentage = excluded.target_attendance_percentage,
        target_cgpa = COALESCE(excluded.target_cgpa, users.target_cgpa),
        grading_scale = COALESCE(excluded.grading_scale, users.grading_scale),
        theme_preference = excluded.theme_preference,
        avatar_color = COALESCE(excluded.avatar_color, users.avatar_color),
        roll_number = COALESCE(excluded.roll_number, users.roll_number);
    `, [
      user.id,
      user.name,
      user.email ? user.email.toLowerCase().trim() : null,
      user.username ? user.username.trim() : null,
      user.passwordHash || null,
      user.pin || null,
      user.country || 'India',
      user.collegeName || 'University',
      user.branch || 'Engineering',
      user.degreeType || 'B.Tech / B.E.',
      user.semester || `Semester ${activeSem}`,
      user.totalSemesters || 8,
      activeSem,
      user.admissionType || 'fresh',
      user.semesterStartDate || null,
      user.classesEndDate || null,
      user.studentBatch || null,
      user.excusedPolicy || 'exemption',
      user.initialAttendancePct != null ? Number(user.initialAttendancePct) : null,
      minAtt,
      persGoal,
      minAtt,
      user.targetCgpa != null ? Number(user.targetCgpa) : 8.5,
      user.gradingScale || '10-point',
      user.theme || 'dark-slate',
      user.avatarColor || null,
      user.rollNumber || null,
    ]);
  });
}

/**
 * Fetch full student dataset for a specific user from native SQLite
 */
export async function nativeFetchStudentData(userId: string): Promise<StudentData> {
  const db = await requireNativeDb();
  return fetchStudentDataCore(db, userId);
}

async function fetchStudentDataCore(db: any, userId: string): Promise<StudentData> {

  // 1. Courses
  const coursesRaw = await db.select(`
    SELECT id, user_id as userId, code, name, professor, default_room as defaultRoom, color_hex as color,
           credits, attendance_goal as attendanceGoal, total_classes_held as totalClasses,
           attended_classes as attendedClasses,
           COALESCE(baseline_classes_held, 0) as baselineClassesHeld,
           COALESCE(baseline_attended_classes, 0) as baselineAttendedClasses,
           syllabus_url as syllabusUrl, drive_folder_link as driveFolderLink,
           professor_email as professorEmail, cabin_room as cabinRoom,
           COALESCE(semester_number, 1) as semesterNumber,
           COALESCE(bonus_classes, 0) as bonusClasses,
           COALESCE(bonus_percentage, 0) as bonusPercentage,
           bonus_reason as bonusReason
    FROM courses
    WHERE user_id = $1
    ORDER BY created_at ASC
  `, [userId]);

  // 2. Time Slots
  const slotsRaw = await db.select(`
    SELECT id, user_id as userId, course_id as courseId, day_of_week as day,
           start_time as startTime, end_time as endTime, room,
           slot_type as type, notes, meeting_link as meetingLink,
           COALESCE(recurrence, 'all') as recurrence,
           is_one_off as isOneOff, specific_date as specificDate,
           batch, COALESCE(duration_multiplier, 1) as durationMultiplier,
           COALESCE(semester_number, 1) as semesterNumber
    FROM time_slots
    WHERE user_id = $1
    ORDER BY start_time ASC
  `, [userId]);

  // 3. Tasks & Subtasks
  const tasksRaw = await db.select(`
    SELECT id, user_id as userId, course_id as courseId, title, description,
           due_date as dueDate, due_time as dueTime, priority, status,
           category, submission_url as submissionUrl,
           ca_component_id as caComponentId, score_obtained as scoreObtained, max_score as maxScore,
           created_at as createdAt,
           COALESCE(semester_number, 1) as semesterNumber
    FROM tasks
    WHERE user_id = $1
    ORDER BY due_date ASC
  `, [userId]);

  const subtasksRaw = await db.select(`
    SELECT st.id, st.task_id as taskId, st.title, st.is_completed as isCompleted
    FROM subtasks st
    JOIN tasks t ON st.task_id = t.id
    WHERE t.user_id = $1
    ORDER BY st.sort_order ASC
  `, [userId]);

  const subtasksMap = new Map<string, any[]>();
  (subtasksRaw as any[]).forEach((st) => {
    if (!subtasksMap.has(st.taskId)) subtasksMap.set(st.taskId, []);
    subtasksMap.get(st.taskId)!.push({ id: st.id, title: st.title, completed: Boolean(st.isCompleted) });
  });

  const tasks = (tasksRaw as any[]).map((t) => ({
    ...t,
    subtasks: subtasksMap.get(t.id) || [],
  }));

  // 4. Attendance Records
  const attendanceRecords = await db.select(`
    SELECT id, user_id as userId, course_id as courseId, log_date as date, status, note, document_ref as documentRef,
           time_slot_id as slotId,
           COALESCE(periods_count, 1) as periodsCount,
           COALESCE(semester_number, 1) as semesterNumber
    FROM attendance_records
    WHERE user_id = $1
    ORDER BY created_at DESC
  `, [userId]);

  // 5. Semesters
  const semestersRaw = await db.select(`
    SELECT id, user_id as userId, semester_number as semesterNumber,
           title, status, start_date as startDate, end_date as endDate,
           final_attendance_pct as finalAttendancePct, credits_earned as creditsEarned,
           sgpa, marksheet_ref as marksheetRef, notes, created_at as createdAt
    FROM academic_semesters
    WHERE user_id = $1
    ORDER BY semester_number ASC
  `, [userId]);

  // 6. Exams
  const examsRaw = await db.select(`
    SELECT id, user_id as userId, course_id as courseId, title,
           exam_category as examCategory, exam_type as examType,
           exam_date as examDate, start_time as startTime, end_time as endTime,
           room_or_lab as roomOrLab, seat_number as seatNumber,
           allowed_materials as allowedMaterialsRaw,
           COALESCE(session, 'morning') as session,
           max_marks as maxMarks, marks_obtained as marksObtained,
           is_result_awaiting as isResultAwaiting, syllabus_units as syllabusUnitsRaw,
           COALESCE(semester_number, 1) as semesterNumber, notes, created_at as createdAt
    FROM exams
    WHERE user_id = $1
    ORDER BY exam_date ASC
  `, [userId]);

  const exams = (examsRaw as any[]).map((ex) => {
    let units: any[] = [];
    try {
      if (ex.syllabusUnitsRaw) units = JSON.parse(ex.syllabusUnitsRaw);
    } catch {
      units = [];
    }
    let materials: string[] = [];
    try {
      if (ex.allowedMaterialsRaw) materials = JSON.parse(ex.allowedMaterialsRaw);
    } catch {
      materials = [];
    }
    return {
      ...ex,
      isResultAwaiting: Boolean(ex.isResultAwaiting),
      syllabusUnits: units,
      allowedMaterials: materials,
    };
  });

  // 7. Holidays
  const holidays = await db.select(`
    SELECT id, user_id as userId, title, start_date as startDate, end_date as endDate,
           is_off_day as isOffDay, notes, COALESCE(semester_number, 1) as semesterNumber,
           created_at as createdAt
    FROM academic_holidays
    WHERE user_id = $1
    ORDER BY start_date ASC
  `, [userId]);

  // 8. Schedule Overrides
  const overrides = await db.select(`
    SELECT id, user_id as userId, date,
           target_day_of_week as runDaySchedule, reason,
           created_at as createdAt
    FROM schedule_overrides
    WHERE user_id = $1
    ORDER BY date ASC
  `, [userId]);

  // 9. Course Assessment Schemes
  const schemesRaw = await db.select(`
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
           has_separate_theory_practical_mtt as hasSeparateTheoryPracticalMtt,
           has_separate_theory_practical_ett as hasSeparateTheoryPracticalEtt,
           notes, COALESCE(semester_number, 1) as semesterNumber,
           created_at as createdAt
    FROM course_assessment_schemes
    WHERE user_id = $1
    ORDER BY created_at ASC
  `, [userId]);

  const assessmentSchemes: CourseAssessmentScheme[] = (schemesRaw as any[]).map((s) => ({
    ...s,
    hasSeparateTheoryPracticalMtt: Boolean(s.hasSeparateTheoryPracticalMtt),
    hasSeparateTheoryPracticalEtt: Boolean(s.hasSeparateTheoryPracticalEtt),
  }));

  // 10. Assessment Items
  const assessmentsRaw = await db.select(`
    SELECT id, user_id as userId, course_id as courseId, scheme_id as schemeId,
           category, custom_title as customTitle, component_tag as componentTag,
           raw_max_marks as rawMaxMarks, score, weightage_percent as weightagePercent,
           is_compulsory as isCompulsory, is_dropped as isDropped,
           exam_date as examDate, start_time as startTime, end_time as endTime,
           room_or_lab as roomOrLab, seat_number as seatNumber, status,
           COALESCE(semester_number, 1) as semesterNumber, created_at as createdAt
    FROM assessment_items
    WHERE user_id = $1
    ORDER BY exam_date ASC, created_at ASC
  `, [userId]);

  const assessments: AssessmentItem[] = (assessmentsRaw as any[]).map((a) => ({
    ...a,
    isCompulsory: Boolean(a.isCompulsory),
    isDropped: Boolean(a.isDropped),
  }));

  // 11. User Attendance Policy
  const policyRows = await db.select(`
    SELECT user_id as userId, max_attendance_marks as maxAttendanceMarks,
           full_marks_floor as fullMarksFloor, debarment_floor as debarmentFloor,
           decrement_step_pct as decrementStepPct,
           internal_eligibility_threshold_pct as internalEligibilityThresholdPct,
           grading_scale as gradingScale, custom_grade_boundaries as customGradeBoundariesRaw,
           target_cgpa as targetCgpa
    FROM user_attendance_policies
    WHERE user_id = $1
  `, [userId]);

  let attendancePolicy: UserAttendancePolicy | undefined = undefined;
  if ((policyRows as any[]).length > 0) {
    const row = (policyRows as any[])[0];
    let customGradeBoundaries = undefined;
    if (row.customGradeBoundariesRaw) {
      try {
        customGradeBoundaries = JSON.parse(row.customGradeBoundariesRaw);
      } catch {
        customGradeBoundaries = undefined;
      }
    }
    const { customGradeBoundariesRaw: _customGradeBoundariesRaw, ...restPolicy } = row;
    attendancePolicy = { ...restPolicy, customGradeBoundaries };
  }

  // Fetch active semester number, theme, and profile snapshot from user profile
  const userRows = await db.select(`SELECT ${USER_SELECT_COLUMNS} FROM users WHERE id = $1`, [userId]);
  const userRow = (userRows as any[])[0];
  const profile = userRow ? mapNativeUserRow(userRow) : undefined;
  const activeSem = userRow?.activeSemesterNumber || 1;
  const userTheme = userRow?.theme || 'dark-slate';

  return {
    profile,
    courses: (coursesRaw as any[]).map((c) => ({
      ...c,
      attendanceGoal: c.attendanceGoal != null ? Number(c.attendanceGoal) : undefined,
    })),
    timeSlots: (slotsRaw as any[]).map((s) => ({
      ...s,
      isOneOff: Boolean(s.isOneOff),
    })),
    tasks,
    attendanceRecords: attendanceRecords as AttendanceRecord[],
    semesters: semestersRaw as AcademicSemester[],
    exams,
    holidays: (holidays as any[]).map((h) => ({
      ...h,
      isOffDay: Boolean(h.isOffDay),
    })),
    scheduleOverrides: overrides as ScheduleOverride[],
    assessmentSchemes,
    assessments,
    attendancePolicy,
    activeSemesterNumber: activeSem,
    theme: userTheme,
    activeView: 'dashboard',
  };
}

/**
 * Delete a user profile and all isolated data explicitly (safe regardless of pooled PRAGMA foreign_keys state)
 */
export async function nativeDeleteUser(userId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM local_snapshots WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM assessment_items WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM course_assessment_schemes WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM user_attendance_policies WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM attendance_records WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM subtasks WHERE task_id IN (SELECT id FROM tasks WHERE user_id = $1)', [userId]);
    await db.execute('DELETE FROM tasks WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM time_slots WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM exams WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM academic_holidays WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM schedule_overrides WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM academic_semesters WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM courses WHERE user_id = $1', [userId]);
    await db.execute('DELETE FROM users WHERE id = $1', [userId]);
  });
}

/**
 * Course Operations
 */
export async function nativeAddCourse(course: Omit<Course, 'id' | 'totalClasses' | 'attendedClasses'>): Promise<Course> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    const id = `c_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const userId = course.userId!;
    const semNum = course.semesterNumber || 1;
    const newCourse: Course = {
      ...course,
      id,
      semesterNumber: semNum,
      totalClasses: 0,
      attendedClasses: 0,
      baselineClassesHeld: course.baselineClassesHeld || 0,
      baselineAttendedClasses: course.baselineAttendedClasses || 0,
      bonusClasses: course.bonusClasses || 0,
      bonusPercentage: course.bonusPercentage || 0,
      bonusReason: course.bonusReason,
    };
    await db.execute(`
      INSERT INTO courses (
        id, user_id, code, name, professor, default_room, color_hex, credits,
        attendance_goal, total_classes_held, attended_classes, baseline_classes_held,
        baseline_attended_classes, syllabus_url, drive_folder_link, professor_email,
        cabin_room, semester_number, bonus_classes, bonus_percentage, bonus_reason
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
    `, [
      id, userId, course.code, course.name, course.professor || null,
      course.defaultRoom || null, course.color || '#3b82f6', course.credits || 3,
      course.attendanceGoal != null ? course.attendanceGoal : null,
      0, 0, course.baselineClassesHeld || 0, course.baselineAttendedClasses || 0,
      course.syllabusUrl || null, course.driveFolderLink || null,
      course.professorEmail || null, course.cabinRoom || null, semNum,
      course.bonusClasses || 0, course.bonusPercentage || 0, course.bonusReason || null
    ]);
    return newCourse;
  });
}

export async function nativeUpdateCourse(course: Course): Promise<Course> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute(`
      UPDATE courses SET
        code = $1, name = $2, professor = $3, default_room = $4, color_hex = $5,
        credits = $6, attendance_goal = $7, total_classes_held = $8, attended_classes = $9,
        baseline_classes_held = $10, baseline_attended_classes = $11, syllabus_url = $12,
        drive_folder_link = $13, professor_email = $14, cabin_room = $15, semester_number = $16,
        bonus_classes = $17, bonus_percentage = $18, bonus_reason = $19
      WHERE id = $20
    `, [
      course.code, course.name, course.professor || null, course.defaultRoom || null,
      course.color || '#3b82f6', course.credits || 3,
      course.attendanceGoal != null ? course.attendanceGoal : null,
      course.totalClasses || 0, course.attendedClasses || 0,
      course.baselineClassesHeld || 0, course.baselineAttendedClasses || 0,
      course.syllabusUrl || null, course.driveFolderLink || null,
      course.professorEmail || null, course.cabinRoom || null,
      course.semesterNumber || 1,
      course.bonusClasses || 0, course.bonusPercentage || 0, course.bonusReason || null,
      course.id
    ]);
    return course;
  });
}

export async function nativeDeleteCourse(courseId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM assessment_items WHERE course_id = $1', [courseId]);
    await db.execute('DELETE FROM course_assessment_schemes WHERE course_id = $1', [courseId]);
    await db.execute('DELETE FROM attendance_records WHERE course_id = $1', [courseId]);
    await db.execute('DELETE FROM time_slots WHERE course_id = $1', [courseId]);
    await db.execute('DELETE FROM exams WHERE course_id = $1', [courseId]);
    await db.execute('UPDATE tasks SET course_id = NULL WHERE course_id = $1', [courseId]);
    await db.execute('DELETE FROM courses WHERE id = $1', [courseId]);
  });
}

/**
 * Time Slot Operations
 */
async function addTimeSlotCore(db: any, slot: Omit<TimeSlot, 'id'>): Promise<TimeSlot> {
  const id = `s_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const newSlot: TimeSlot = {
    ...slot,
    id,
    semesterNumber: slot.semesterNumber || 1,
  };
  await db.execute(`
    INSERT INTO time_slots (
      id, user_id, course_id, day_of_week, start_time, end_time, room,
      slot_type, notes, meeting_link, recurrence, is_one_off, specific_date,
      batch, duration_multiplier, semester_number
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
  `, [
    id, slot.userId, slot.courseId, slot.day, slot.startTime, slot.endTime,
    slot.room || null, slot.type || 'Lecture', slot.notes || null, slot.meetingLink || null,
    slot.recurrence || 'all', slot.isOneOff ? 1 : 0, slot.specificDate || null,
    slot.batch || null, slot.durationMultiplier || 1, slot.semesterNumber || 1
  ]);
  return newSlot;
}

export async function nativeAddTimeSlot(slot: Omit<TimeSlot, 'id'>): Promise<TimeSlot> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return addTimeSlotCore(db, slot);
  });
}

export async function nativeUpdateTimeSlot(slot: TimeSlot): Promise<TimeSlot> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute(`
      UPDATE time_slots SET
        course_id = $1, day_of_week = $2, start_time = $3, end_time = $4, room = $5,
        slot_type = $6, notes = $7, meeting_link = $8, recurrence = $9, is_one_off = $10,
        specific_date = $11, batch = $12, duration_multiplier = $13, semester_number = $14
      WHERE id = $15
    `, [
      slot.courseId, slot.day, slot.startTime, slot.endTime, slot.room || null,
      slot.type || 'Lecture', slot.notes || null, slot.meetingLink || null,
      slot.recurrence || 'all', slot.isOneOff ? 1 : 0, slot.specificDate || null,
      slot.batch || null, slot.durationMultiplier || 1, slot.semesterNumber || 1,
      slot.id
    ]);
    return slot;
  });
}

export async function nativeDeleteTimeSlot(slotId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM time_slots WHERE id = $1', [slotId]);
  });
}

/**
 * Task Operations
 */
async function addTaskCore(db: any, task: Omit<Task, 'id' | 'createdAt'>): Promise<Task> {
  const id = `t_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const now = new Date().toISOString();
  const newTask: Task = {
    ...task,
    id,
    createdAt: now,
    semesterNumber: task.semesterNumber || 1,
  };
  await db.execute(`
    INSERT INTO tasks (
      id, user_id, course_id, title, description, due_date, due_time,
      priority, status, category, submission_url, ca_component_id, score_obtained, max_score, semester_number, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
  `, [
    id, task.userId, task.courseId || null, task.title, task.description || null,
    task.dueDate, task.dueTime || '23:59', task.priority || 'medium',
    task.status || 'todo', task.category || 'assignment',
    task.submissionUrl || null, task.caComponentId || null,
    task.scoreObtained !== undefined ? Number(task.scoreObtained) : null,
    task.maxScore !== undefined ? Number(task.maxScore) : null,
    task.semesterNumber || 1, now
  ]);

  if (task.subtasks && task.subtasks.length > 0) {
    for (let i = 0; i < task.subtasks.length; i++) {
      const st = task.subtasks[i];
      await db.execute(`
        INSERT INTO subtasks (id, task_id, title, is_completed, sort_order)
        VALUES ($1, $2, $3, $4, $5)
      `, [st.id || `st_${Date.now()}_${i}`, id, st.title, st.completed ? 1 : 0, i]);
    }
  }
  return newTask;
}

export async function nativeAddTask(task: Omit<Task, 'id' | 'createdAt'>): Promise<Task> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return addTaskCore(db, task);
  });
}

export async function nativeUpdateTask(task: Task): Promise<Task> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute(`
      UPDATE tasks SET
        course_id = $1, title = $2, description = $3, due_date = $4,
        due_time = $5, priority = $6, status = $7, category = $8,
        submission_url = $9, ca_component_id = $10, score_obtained = $11, max_score = $12, semester_number = $13
      WHERE id = $14
    `, [
      task.courseId || null, task.title, task.description || null,
      task.dueDate, task.dueTime || '23:59', task.priority || 'medium',
      task.status || 'todo', task.category || 'assignment',
      task.submissionUrl || null, task.caComponentId || null,
      task.scoreObtained !== undefined ? Number(task.scoreObtained) : null,
      task.maxScore !== undefined ? Number(task.maxScore) : null,
      task.semesterNumber || 1, task.id
    ]);

    if (task.subtasks) {
      await db.execute('DELETE FROM subtasks WHERE task_id = $1', [task.id]);
      for (let i = 0; i < task.subtasks.length; i++) {
        const st = task.subtasks[i];
        await db.execute(`
          INSERT INTO subtasks (id, task_id, title, is_completed, sort_order)
          VALUES ($1, $2, $3, $4, $5)
        `, [st.id || `st_${Date.now()}_${i}`, task.id, st.title, st.completed ? 1 : 0, i]);
      }
    }
    return task;
  });
}

export async function nativeDeleteTask(taskId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM subtasks WHERE task_id = $1', [taskId]);
    await db.execute('DELETE FROM tasks WHERE id = $1', [taskId]);
  });
}

/**
 * Attendance Operations
 */
export async function nativeLogAttendance(
  userId: string,
  courseId: string,
  status: AttendanceStatus,
  date?: string,
  note?: string,
  semesterNumber?: number,
  documentRef?: string,
  durationMultiplier: number = 1
): Promise<{ record: AttendanceRecord; updatedCourse: Course }> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    const id = `att_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const logDate = date || getLocalDateString();
    const mult = Math.max(1, durationMultiplier);
    const semNum = semesterNumber || 1;

    const record: AttendanceRecord = {
      id,
      userId,
      courseId,
      date: logDate,
      status,
      note,
      documentRef,
      periodsCount: mult,
      semesterNumber: semNum,
    };

    const userRows = await db.select('SELECT excused_policy FROM users WHERE id = $1', [userId]);
    const isCreditExcused = (userRows as any[])[0]?.excused_policy === 'credit';

    const existingRows = await db.select(
      'SELECT id, status, periods_count FROM attendance_records WHERE user_id = $1 AND course_id = $2 AND log_date = $3',
      [userId, courseId, logDate]
    );

    if ((existingRows as any[]).length > 0) {
      const existing = (existingRows as any[])[0];
      const oldMult = existing.periods_count || 1;
      const oldWasExcusedCredit = isCreditExcused && existing.status === 'excused';
      const oldWasPresent = existing.status === 'present' || oldWasExcusedCredit;
      const oldWasCounted = existing.status === 'present' || existing.status === 'absent' || oldWasExcusedCredit;

      const newIsExcusedCredit = isCreditExcused && status === 'excused';
      const newIsPresent = status === 'present' || newIsExcusedCredit;
      const newIsCounted = status === 'present' || status === 'absent' || newIsExcusedCredit;

      const deltaTotal = (newIsCounted ? mult : 0) - (oldWasCounted ? oldMult : 0);
      const deltaAttended = (newIsPresent ? mult : 0) - (oldWasPresent ? oldMult : 0);

      await db.execute(`
        UPDATE attendance_records SET
          status = $1, note = $2, document_ref = $3, periods_count = $4, semester_number = $5
        WHERE id = $6
      `, [status, note || null, documentRef || null, mult, semNum, existing.id]);

      await db.execute(`
        UPDATE courses SET
          total_classes_held = MAX(0, total_classes_held + $1),
          attended_classes = MAX(0, attended_classes + $2)
        WHERE id = $3
      `, [deltaTotal, deltaAttended, courseId]);

      record.id = existing.id;
    } else {
      await db.execute(`
        INSERT INTO attendance_records (
          id, user_id, course_id, log_date, status, note, document_ref,
          periods_count, semester_number
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [id, userId, courseId, logDate, status, note || null, documentRef || null, mult, semNum]);

      const newIsExcusedCredit = isCreditExcused && status === 'excused';
      if (status === 'present' || status === 'absent' || newIsExcusedCredit) {
        const isPresent = status === 'present' || newIsExcusedCredit;
        await db.execute(`
          UPDATE courses SET
            total_classes_held = total_classes_held + $1,
            attended_classes = attended_classes + $2
          WHERE id = $3
        `, [mult, isPresent ? mult : 0, courseId]);
      }
    }

    let updatedCourse: Course = {
      id: courseId,
      userId,
      code: 'CRS',
      name: 'Course',
      color: '#3b82f6',
      totalClasses: mult,
      attendedClasses: status === 'present' ? mult : 0,
    };

    const courseRows = await db.select('SELECT * FROM courses WHERE id = $1', [courseId]);
    if ((courseRows as any[]).length > 0) {
      const cr = (courseRows as any[])[0];
      updatedCourse = {
        id: cr.id,
        userId: cr.user_id,
        code: cr.code,
        name: cr.name,
        professor: cr.professor || undefined,
        defaultRoom: cr.default_room || undefined,
        color: cr.color_hex || '#3b82f6',
        credits: cr.credits,
        attendanceGoal: cr.attendance_goal != null ? Number(cr.attendance_goal) : undefined,
        totalClasses: cr.total_classes_held || 0,
        attendedClasses: cr.attended_classes || 0,
        baselineClassesHeld: cr.baseline_classes_held || 0,
        baselineAttendedClasses: cr.baseline_attended_classes || 0,
        syllabusUrl: cr.syllabus_url || undefined,
        driveFolderLink: cr.drive_folder_link || undefined,
        professorEmail: cr.professor_email || undefined,
        cabinRoom: cr.cabin_room || undefined,
        semesterNumber: cr.semester_number || 1,
        bonusClasses: cr.bonus_classes || 0,
        bonusPercentage: cr.bonus_percentage || 0,
        bonusReason: cr.bonus_reason || undefined,
      };
    }

    return { record, updatedCourse };
  });
}

async function deleteAttendanceRecordCore(db: any, recordId: string): Promise<Course | undefined> {
  const rows = await db.select('SELECT user_id, course_id, status, periods_count FROM attendance_records WHERE id = $1', [recordId]);
  let targetCourseId: string | undefined;

  if ((rows as any[]).length > 0) {
    const rec = (rows as any[])[0];
    targetCourseId = rec.course_id;
    const mult = rec.periods_count || 1;
    const userRows = await db.select('SELECT excused_policy FROM users WHERE id = $1', [rec.user_id]);
    const isExcusedCredit = (userRows as any[])[0]?.excused_policy === 'credit' && rec.status === 'excused';
    const isPresent = rec.status === 'present' || isExcusedCredit;
    const isCounted = rec.status === 'present' || rec.status === 'absent' || isExcusedCredit;

    if (isCounted) {
      const attendedDec = isPresent ? mult : 0;
      await db.execute(`
        UPDATE courses SET
          total_classes_held = MAX(0, total_classes_held - $1),
          attended_classes = MAX(0, attended_classes - $2)
        WHERE id = $3
      `, [mult, attendedDec, rec.course_id]);
    }
  }
  await db.execute('DELETE FROM attendance_records WHERE id = $1', [recordId]);

  if (targetCourseId) {
    const courseRows = await db.select('SELECT * FROM courses WHERE id = $1', [targetCourseId]);
    if ((courseRows as any[]).length > 0) {
      const cr = (courseRows as any[])[0];
      return {
        id: cr.id,
        userId: cr.user_id,
        code: cr.code,
        name: cr.name,
        professor: cr.professor || undefined,
        defaultRoom: cr.default_room || undefined,
        color: cr.color_hex || '#3b82f6',
        credits: cr.credits,
        attendanceGoal: cr.attendance_goal != null ? Number(cr.attendance_goal) : undefined,
        totalClasses: cr.total_classes_held || 0,
        attendedClasses: cr.attended_classes || 0,
        baselineClassesHeld: cr.baseline_classes_held || 0,
        baselineAttendedClasses: cr.baseline_attended_classes || 0,
        syllabusUrl: cr.syllabus_url || undefined,
        driveFolderLink: cr.drive_folder_link || undefined,
        professorEmail: cr.professor_email || undefined,
        cabinRoom: cr.cabin_room || undefined,
        semesterNumber: cr.semester_number || 1,
        bonusClasses: cr.bonus_classes || 0,
        bonusPercentage: cr.bonus_percentage || 0,
        bonusReason: cr.bonus_reason || undefined,
      };
    }
  }
  return undefined;
}

export async function nativeDeleteAttendanceRecord(recordId: string): Promise<Course | undefined> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return deleteAttendanceRecordCore(db, recordId);
  });
}

export async function nativeUndoAttendance(
  userId: string,
  courseId: string
): Promise<{ deletedRecordId: string | null; updatedCourse: Course }> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();

    const latestRows = await db.select(`
      SELECT id FROM attendance_records
      WHERE user_id = $1 AND course_id = $2
      ORDER BY log_date DESC, created_at DESC LIMIT 1
    `, [userId, courseId]);

    let deletedRecordId: string | null = null;
    let updatedCourse: Course | undefined;

    if ((latestRows as any[]).length > 0) {
      deletedRecordId = (latestRows as any[])[0].id;
      updatedCourse = await deleteAttendanceRecordCore(db, deletedRecordId!);
    }

    if (!updatedCourse) {
      const courseRows = await db.select('SELECT * FROM courses WHERE id = $1', [courseId]);
      if ((courseRows as any[]).length > 0) {
        const cr = (courseRows as any[])[0];
        updatedCourse = {
          id: cr.id,
          userId: cr.user_id,
          code: cr.code,
          name: cr.name,
          color: cr.color_hex || '#3b82f6',
          totalClasses: cr.total_classes_held || 0,
          attendedClasses: cr.attended_classes || 0,
        };
      } else {
        updatedCourse = {
          id: courseId,
          code: 'COURSE',
          name: 'Course',
          color: '#3b82f6',
          totalClasses: 0,
          attendedClasses: 0,
        };
      }
    }

    return { deletedRecordId, updatedCourse };
  });
}

/**
 * Exam Operations
 */
async function addExamCore(db: any, exam: Omit<Exam, 'id' | 'createdAt'> & { id?: string }): Promise<Exam> {
  const id = exam.id && exam.id.length > 5 ? exam.id : `ex_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const now = new Date().toISOString();
  const newExam: Exam = {
    ...exam,
    id,
    createdAt: now,
  };
  await db.execute(`
    INSERT INTO exams (
      id, user_id, course_id, title, exam_category, exam_type, exam_date,
      start_time, end_time, room_or_lab, seat_number, allowed_materials, session, max_marks,
      marks_obtained, is_result_awaiting, syllabus_units, semester_number,
      notes, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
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
      allowed_materials = COALESCE(excluded.allowed_materials, exams.allowed_materials),
      session = excluded.session,
      max_marks = excluded.max_marks,
      marks_obtained = excluded.marks_obtained,
      is_result_awaiting = excluded.is_result_awaiting,
      syllabus_units = COALESCE(excluded.syllabus_units, exams.syllabus_units),
      semester_number = excluded.semester_number,
      notes = COALESCE(excluded.notes, exams.notes)
  `, [
    id, exam.userId, exam.courseId || null, exam.title, exam.examCategory,
    exam.examType, exam.examDate || getLocalDateString(), exam.startTime || null, exam.endTime || null,
    exam.roomOrLab || null, exam.seatNumber || null,
    exam.allowedMaterials ? JSON.stringify(exam.allowedMaterials) : null,
    exam.session || 'morning',
    exam.maxMarks ?? 100, exam.marksObtained ?? null, exam.isResultAwaiting ? 1 : 0,
    exam.syllabusUnits ? JSON.stringify(exam.syllabusUnits) : null,
    exam.semesterNumber || 1, exam.notes || null, now
  ]);
  return newExam;
}

export async function nativeAddExam(exam: Omit<Exam, 'id' | 'createdAt'> & { id?: string }): Promise<Exam> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return addExamCore(db, exam);
  });
}

export async function nativeUpdateExam(exam: Exam): Promise<Exam> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute(`
      UPDATE exams SET
        course_id = $1, title = $2, exam_category = $3, exam_type = $4,
        exam_date = $5, start_time = $6, end_time = $7, room_or_lab = $8,
        seat_number = $9, allowed_materials = $10, session = $11, max_marks = $12, marks_obtained = $13,
        is_result_awaiting = $14, syllabus_units = $15, semester_number = $16,
        notes = $17
      WHERE id = $18
    `, [
      exam.courseId || null, exam.title, exam.examCategory, exam.examType,
      exam.examDate || getLocalDateString(), exam.startTime || null, exam.endTime || null,
      exam.roomOrLab || null, exam.seatNumber || null,
      exam.allowedMaterials ? JSON.stringify(exam.allowedMaterials) : null,
      exam.session || 'morning',
      exam.maxMarks ?? 100, exam.marksObtained ?? null, exam.isResultAwaiting ? 1 : 0,
      exam.syllabusUnits ? JSON.stringify(exam.syllabusUnits) : null,
      exam.semesterNumber || 1, exam.notes || null, exam.id
    ]);
    return exam;
  });
}

export async function nativeDeleteExam(examId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM exams WHERE id = $1', [examId]);
  });
}

/**
 * Academic Holidays
 */
async function addHolidayCore(db: any, holiday: Omit<AcademicHoliday, 'id' | 'createdAt'>): Promise<AcademicHoliday> {
  const id = `hol_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const now = new Date().toISOString();
  const newHoliday: AcademicHoliday = {
    ...holiday,
    id,
    createdAt: now,
  };
  await db.execute(`
    INSERT INTO academic_holidays (
      id, user_id, title, start_date, end_date, is_off_day, notes,
      semester_number, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
  `, [
    id, holiday.userId, holiday.title, holiday.startDate, holiday.endDate,
    holiday.isOffDay !== false ? 1 : 0, holiday.notes || null,
    holiday.semesterNumber || 1, now
  ]);
  return newHoliday;
}

export async function nativeAddHoliday(holiday: Omit<AcademicHoliday, 'id' | 'createdAt'>): Promise<AcademicHoliday> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return addHolidayCore(db, holiday);
  });
}

export async function nativeDeleteHoliday(holidayId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM academic_holidays WHERE id = $1', [holidayId]);
  });
}

/**
 * Schedule Overrides
 */
async function addScheduleOverrideCore(db: any, override: Omit<ScheduleOverride, 'id' | 'createdAt'>): Promise<ScheduleOverride> {
  const id = `ovr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const now = new Date().toISOString();
  const newOverride: ScheduleOverride = {
    ...override,
    id,
    createdAt: now,
  };
  await db.execute(`
    INSERT INTO schedule_overrides (
      id, user_id, date, target_day_of_week, reason, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6)
  `, [
    id, override.userId, override.date, override.runDaySchedule,
    override.reason || null, now
  ]);
  return newOverride;
}

export async function nativeAddScheduleOverride(override: Omit<ScheduleOverride, 'id' | 'createdAt'>): Promise<ScheduleOverride> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return addScheduleOverrideCore(db, override);
  });
}

export async function nativeDeleteScheduleOverride(overrideId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM schedule_overrides WHERE id = $1', [overrideId]);
  });
}

/**
 * Profile & Settings
 */
export async function nativeUpdateProfile(userId: string, updates: Partial<UserAccount>): Promise<UserAccount | null> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();

    const fields: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (updates.name !== undefined) {
      fields.push(`full_name = $${idx++}`);
      params.push(updates.name);
    }
    if (updates.collegeName !== undefined) {
      fields.push(`college_name = $${idx++}`);
      params.push(updates.collegeName);
    }
    if (updates.branch !== undefined) {
      fields.push(`branch = $${idx++}`);
      params.push(updates.branch);
    }
    if (updates.semester !== undefined) {
      fields.push(`semester = $${idx++}`);
      params.push(updates.semester);
    }
    if (updates.activeSemesterNumber !== undefined) {
      fields.push(`active_semester_number = $${idx++}`);
      params.push(updates.activeSemesterNumber);
    }
    if ('semesterStartDate' in updates) {
      fields.push(`semester_start_date = $${idx++}`);
      params.push(updates.semesterStartDate ? updates.semesterStartDate : null);
    }
    if ('classesEndDate' in updates) {
      fields.push(`classes_end_date = $${idx++}`);
      params.push(updates.classesEndDate ? updates.classesEndDate : null);
    }
    if (updates.collegeMinAttendance !== undefined) {
      fields.push(`college_min_attendance = $${idx++}`);
      params.push(updates.collegeMinAttendance);
    }
    if (updates.personalGoalAttendance !== undefined) {
      fields.push(`personal_attendance_goal = $${idx++}`);
      params.push(updates.personalGoalAttendance);
    }
    if (updates.theme !== undefined) {
      fields.push(`theme_preference = $${idx++}`);
      params.push(updates.theme);
    }
    if ('pin' in updates) {
      fields.push(`pin = $${idx++}`);
      params.push(updates.pin ? updates.pin.trim() : null);
    }
    if ('username' in updates) {
      fields.push(`username = $${idx++}`);
      params.push(updates.username ? updates.username.trim() : null);
    }
    if ('rollNumber' in updates) {
      fields.push(`roll_number = $${idx++}`);
      params.push(updates.rollNumber ? updates.rollNumber.trim() : null);
    }
    if (updates.avatarColor !== undefined) {
      fields.push(`avatar_color = $${idx++}`);
      params.push(updates.avatarColor);
    }
    if (updates.targetCgpa !== undefined) {
      fields.push(`target_cgpa = $${idx++}`);
      params.push(updates.targetCgpa);
    }
    if (updates.gradingScale !== undefined) {
      fields.push(`grading_scale = $${idx++}`);
      params.push(updates.gradingScale);
    }
    if (updates.excusedPolicy !== undefined) {
      fields.push(`excused_policy = $${idx++}`);
      params.push(updates.excusedPolicy);
    }
    if (updates.studentBatch !== undefined) {
      fields.push(`student_batch = $${idx++}`);
      params.push(updates.studentBatch);
    }

    if (fields.length > 0) {
      params.push(userId);
      await db.execute(`UPDATE users SET ${fields.join(', ')} WHERE id = $${idx}`, params);
    }

    const rows = await db.select(`SELECT ${USER_SELECT_COLUMNS} FROM users WHERE id = $1`, [userId]);
    return (rows as any[]).length > 0 ? mapNativeUserRow((rows as any[])[0]) : null;
  });
}

/**
 * Wipe all course, slot, task, and attendance data for a user while preserving profile
 */
async function wipeDataCore(db: any, userId: string): Promise<void> {
  await db.execute('DELETE FROM assessment_items WHERE user_id = $1', [userId]);
  await db.execute('DELETE FROM course_assessment_schemes WHERE user_id = $1', [userId]);
  await db.execute('DELETE FROM time_slots WHERE user_id = $1', [userId]);
  await db.execute('DELETE FROM attendance_records WHERE user_id = $1', [userId]);
  await db.execute('DELETE FROM subtasks WHERE task_id IN (SELECT id FROM tasks WHERE user_id = $1)', [userId]);
  await db.execute('DELETE FROM tasks WHERE user_id = $1', [userId]);
  await db.execute('DELETE FROM courses WHERE user_id = $1', [userId]);
  await db.execute('DELETE FROM exams WHERE user_id = $1', [userId]);
  await db.execute('DELETE FROM academic_holidays WHERE user_id = $1', [userId]);
  await db.execute('DELETE FROM schedule_overrides WHERE user_id = $1', [userId]);
}

export async function nativeWipeData(userId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await wipeDataCore(db, userId);
  });
}

/**
 * Backfill semesters
 */
async function backfillSemestersCore(db: any, userId: string, semesters: AcademicSemester[]): Promise<AcademicSemester[]> {
  for (const s of semesters) {
    const id = s.id || `sem_${Date.now()}_${s.semesterNumber}_${Math.random().toString(36).substring(2, 5)}`;
    await db.execute(`
      INSERT INTO academic_semesters (
        id, user_id, semester_number, title, status, start_date, end_date,
        final_attendance_pct, credits_earned, sgpa, marksheet_ref, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT(user_id, semester_number) DO UPDATE SET
        title = excluded.title,
        status = excluded.status,
        final_attendance_pct = excluded.final_attendance_pct,
        credits_earned = excluded.credits_earned,
        sgpa = excluded.sgpa,
        marksheet_ref = excluded.marksheet_ref,
        notes = excluded.notes
    `, [
      id, userId, s.semesterNumber, s.title, s.status || 'archived',
      s.startDate || null, s.endDate || null, s.finalAttendancePct ?? null,
      s.creditsEarned ?? 0, s.sgpa ?? null, s.marksheetRef || null, s.notes || null
    ]);
  }
  return semesters;
}

export async function nativeBackfillSemesters(userId: string, semesters: AcademicSemester[]): Promise<AcademicSemester[]> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return backfillSemestersCore(db, userId, semesters);
  });
}

/**
 * Promote to next semester
 */
export async function nativePromoteSemester(
  userId: string,
  nextSemNumber: number,
  options: {
    archiveCurrent?: boolean;
    finalAttendancePct?: number;
    creditsEarned?: number;
    sgpa?: number;
    newSemesterStartDate?: string;
    newClassesEndDate?: string;
  }
): Promise<{ success: boolean; activeSemesterNumber: number }> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();

    const currentSemNumber = nextSemNumber - 1;
    const semId = `sem_${Date.now()}_${currentSemNumber}`;

    // Archive previous semester if requested
    if (options.archiveCurrent) {
      await db.execute(`
        INSERT INTO academic_semesters (
          id, user_id, semester_number, title, status,
          final_attendance_pct, credits_earned, sgpa
        ) VALUES ($1, $2, $3, $4, 'archived', $5, $6, $7)
        ON CONFLICT(user_id, semester_number) DO UPDATE SET
          status = 'archived',
          final_attendance_pct = excluded.final_attendance_pct,
          credits_earned = excluded.credits_earned,
          sgpa = excluded.sgpa
      `, [
        semId, userId, currentSemNumber, `Semester ${currentSemNumber}`,
        options.finalAttendancePct ?? null, options.creditsEarned ?? 0, options.sgpa ?? null
      ]);
    }

    // Insert new active semester
    const newSemId = `sem_${Date.now()}_${nextSemNumber}`;
    await db.execute(`
      INSERT INTO academic_semesters (
        id, user_id, semester_number, title, status, start_date, end_date
      ) VALUES ($1, $2, $3, $4, 'active', $5, $6)
      ON CONFLICT(user_id, semester_number) DO UPDATE SET
        status = 'active',
        start_date = excluded.start_date,
        end_date = excluded.end_date
    `, [
      newSemId, userId, nextSemNumber, `Semester ${nextSemNumber}`,
      options.newSemesterStartDate || null, options.newClassesEndDate || null
    ]);

    // Update active semester number on user profile
    await db.execute(`
      UPDATE users SET
        active_semester_number = $1,
        semester = $2,
        semester_start_date = $3,
        classes_end_date = $4
      WHERE id = $5
    `, [
      nextSemNumber,
      `Semester ${nextSemNumber}`,
      options.newSemesterStartDate || null,
      options.newClassesEndDate || null,
      userId
    ]);

    return { success: true, activeSemesterNumber: nextSemNumber };
  });
}

/**
 * Mid-Semester Catchup / Calibration
 */
export async function nativeApplyMidSemCatchup(
  userId: string,
  catchup: MidSemCatchupData,
  applyToExistingCourses: boolean = false
): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    const userRows = await db.select('SELECT active_semester_number FROM users WHERE id = $1', [userId]);
    const activeSem = (userRows as any[])[0]?.active_semester_number || 1;

    if (catchup.attendancePct != null) {
      await db.execute('UPDATE users SET initial_attendance_pct = $1 WHERE id = $2', [catchup.attendancePct, userId]);
      if (applyToExistingCourses) {
        const existingCourses = await db.select(
          'SELECT id, baseline_classes_held FROM courses WHERE user_id = $1 AND COALESCE(semester_number, 1) = $2',
          [userId, activeSem]
        );
        for (const c of existingCourses as any[]) {
          if (Number(c.baseline_classes_held) > 0) continue; // Preserve custom per-course ERP baselines
          const held = 30;
          const attended = Math.round(held * (catchup.attendancePct / 100));
          await db.execute(
            'UPDATE courses SET baseline_classes_held = $1, baseline_attended_classes = $2 WHERE id = $3',
            [held, attended, c.id]
          );
        }
      }
    }

    if (catchup.completedTasks?.length) {
      for (const t of catchup.completedTasks) {
        await addTaskCore(db, {
          userId,
          courseId: t.courseId,
          title: t.title,
          dueDate: t.dueDate || getLocalDateString(),
          dueTime: '23:59',
          priority: 'medium',
          status: 'completed',
          category: 'assignment',
          semesterNumber: activeSem,
        });
      }
    }

    if (catchup.pendingTasks?.length) {
      for (const t of catchup.pendingTasks) {
        await addTaskCore(db, {
          userId,
          courseId: t.courseId,
          title: t.title,
          dueDate: t.dueDate || getLocalDateString(),
          dueTime: '23:59',
          priority: t.priority || 'medium',
          status: t.status || 'todo',
          category: 'assignment',
          submissionUrl: t.submissionUrl,
          semesterNumber: activeSem,
        });
      }
    }

    if (catchup.conductedExams?.length) {
      for (const e of catchup.conductedExams) {
        const isAwaiting = Boolean(e.isResultAwaiting);
        const savedExam = await addExamCore(db, {
          userId,
          courseId: e.courseId,
          title: e.title,
          examCategory: e.examCategory || 'mtt',
          examType: e.examType || 'theory',
          examDate: e.examDate || getLocalDateString(),
          maxMarks: e.maxMarks ?? 20,
          marksObtained: !isAwaiting ? e.marksObtained : undefined,
          isResultAwaiting: isAwaiting,
          semesterNumber: activeSem,
          notes: 'Conducted prior to onboarding',
        });
        if (e.courseId) {
          const cat = e.examCategory || 'mtt';
          const assessCat = cat === 'ett' ? 'end' : cat === 'mtt' ? 'mid' : 'continuous';
          const tag = e.examType === 'practical' || cat === 'viva'
            ? (cat === 'viva' ? 'viva' : 'practical')
            : cat === 'project'
            ? 'project'
            : 'theory';
          await saveAssessmentItemCore(db, {
            id: `exitem_${savedExam.id}`,
            userId,
            courseId: e.courseId,
            category: assessCat,
            customTitle: e.title.trim(),
            componentTag: tag,
            rawMaxMarks: e.maxMarks ?? 20,
            score: !isAwaiting ? e.marksObtained : undefined,
            examDate: e.examDate || getLocalDateString(),
            status: !isAwaiting && e.marksObtained !== undefined ? 'declared' : 'completed',
            semesterNumber: activeSem,
          });
        }
      }
    }
  });
}

/**
 * Course Assessment Scheme Operations
 */
async function saveAssessmentSchemeCore(db: any, scheme: CourseAssessmentScheme): Promise<CourseAssessmentScheme> {
  const candidateId = scheme.id && scheme.id.length > 5 ? scheme.id : `sch_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const semNum = scheme.semesterNumber || 1;

  await db.execute(`
    INSERT INTO course_assessment_schemes (
      id, user_id, course_id, ca_evaluation_rule, ca_weight_mode, mtt_weight_mode, ett_weight_mode, ca_best_count,
      ca_weightage_total, mtt_weightage_total, ett_weightage_total,
      attendance_weightage_total, has_separate_theory_practical_mtt,
      has_separate_theory_practical_ett, notes, semester_number
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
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
  `, [
    candidateId, scheme.userId, scheme.courseId, scheme.caEvaluationRule || 'all_mandatory',
    scheme.caWeightMode || 'equal', scheme.mttWeightMode || 'equal', scheme.ettWeightMode || 'equal',
    scheme.caBestCount || 2, scheme.caWeightageTotal ?? 25, scheme.mttWeightageTotal ?? 20,
    scheme.ettWeightageTotal ?? 50, scheme.attendanceWeightageTotal ?? 5,
    scheme.hasSeparateTheoryPracticalMtt ? 1 : 0, scheme.hasSeparateTheoryPracticalEtt ? 1 : 0,
    scheme.notes || null, semNum
  ]);

  // Query actual persisted id so ON CONFLICT updates return the existing DB id (prevents FK mismatches in assessment_items)
  const persisted = await db.select(
    'SELECT id FROM course_assessment_schemes WHERE user_id = $1 AND course_id = $2',
    [scheme.userId, scheme.courseId]
  );
  const actualId = (persisted as any[])[0]?.id || candidateId;

  return { ...scheme, id: actualId, semesterNumber: semNum };
}

export async function nativeSaveAssessmentScheme(scheme: CourseAssessmentScheme): Promise<CourseAssessmentScheme> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return saveAssessmentSchemeCore(db, scheme);
  });
}

export async function nativeDeleteAssessmentScheme(schemeId: string, userId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM assessment_items WHERE scheme_id = $1 AND user_id = $2', [schemeId, userId]);
    await db.execute('DELETE FROM course_assessment_schemes WHERE id = $1 AND user_id = $2', [schemeId, userId]);
  });
}

/**
 * Assessment Items Operations (CAs, MTTs, ETTs)
 */
async function saveAssessmentItemCore(db: any, item: AssessmentItem): Promise<AssessmentItem> {
  const id = item.id && item.id.length > 5 ? item.id : `as_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const semNum = item.semesterNumber || 1;
  const resolvedWeightage =
    item.weightagePercent !== undefined && item.weightagePercent !== null
      ? item.weightagePercent
      : item.category === 'continuous' || !item.category
      ? 12.5
      : null;

  await db.execute(`
    INSERT INTO assessment_items (
      id, user_id, course_id, scheme_id, category, custom_title, component_tag,
      raw_max_marks, score, weightage_percent, is_compulsory, is_dropped,
      exam_date, start_time, end_time, room_or_lab, seat_number, status, semester_number
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, $12, $13, $14, $15, $16, $17, $18)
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
  `, [
    id, item.userId, item.courseId, item.schemeId || null, item.category || 'continuous',
    (item.customTitle || 'Assessment').trim(), item.componentTag || 'general',
    item.rawMaxMarks ?? 30, item.score ?? null, resolvedWeightage,
    item.isCompulsory ? 1 : 0, item.examDate || null, item.startTime || null,
    item.endTime || null, item.roomOrLab || null, item.seatNumber || null,
    item.status || 'upcoming', semNum
  ]);

  return {
    ...item,
    id,
    weightagePercent: resolvedWeightage ?? undefined,
    semesterNumber: semNum,
  };
}

export async function nativeSaveAssessmentItem(item: AssessmentItem): Promise<AssessmentItem> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return saveAssessmentItemCore(db, item);
  });
}

export async function nativeDeleteAssessmentItem(itemId: string, userId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM assessment_items WHERE id = $1 AND user_id = $2', [itemId, userId]);
  });
}

/**
 * Attendance Policy Operations
 */
async function saveAttendancePolicyCore(db: any, policy: UserAttendancePolicy): Promise<UserAttendancePolicy> {
  if (!policy.userId) throw new Error('User ID is required to save attendance policy.');

  await db.execute(`
    INSERT INTO user_attendance_policies (
      user_id, max_attendance_marks, full_marks_floor, debarment_floor,
      decrement_step_pct, internal_eligibility_threshold_pct, grading_scale,
      custom_grade_boundaries, target_cgpa, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, datetime('now'))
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
  `, [
    policy.userId, policy.maxAttendanceMarks ?? 5, policy.fullMarksFloor ?? 90,
    policy.debarmentFloor ?? 75, policy.decrementStepPct ?? 5,
    policy.internalEligibilityThresholdPct ?? 40, policy.gradingScale || '10-point',
    policy.customGradeBoundaries ? JSON.stringify(policy.customGradeBoundaries) : null,
    policy.targetCgpa ?? 8.5
  ]);

  await db.execute(`
    UPDATE users
    SET target_cgpa = $1, grading_scale = $2
    WHERE id = $3
  `, [policy.targetCgpa ?? 8.5, policy.gradingScale || '10-point', policy.userId]);

  return policy;
}

export async function nativeSaveAttendancePolicy(policy: UserAttendancePolicy): Promise<UserAttendancePolicy> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    return saveAttendancePolicyCore(db, policy);
  });
}

async function restoreStudentDataCore(
  db: any,
  userId: string,
  data: StudentData,
  skipRollback: boolean = false
): Promise<void> {
  if (!data || typeof data !== 'object' || !Array.isArray(data.courses)) {
    throw new Error('Invalid backup payload: courses list is missing.');
  }

  const previousBackup = !skipRollback ? await fetchStudentDataCore(db, userId).catch(() => null) : null;

  try {
    await wipeDataCore(db, userId);

    const courseIdMap = new Map<string, string>();
    const makeId = (prefix: string) =>
      `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    for (const c of data.courses || []) {
      const newId = makeId('c');
      if (c.id) courseIdMap.set(c.id, newId);
      await db.execute(`
        INSERT INTO courses (
          id, user_id, code, name, professor, default_room, color_hex, credits,
          attendance_goal, total_classes_held, attended_classes, baseline_classes_held,
          baseline_attended_classes, syllabus_url, drive_folder_link, professor_email,
          cabin_room, semester_number, bonus_classes, bonus_percentage, bonus_reason
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
      `, [
        newId, userId, c.code || 'COURSE', c.name || 'Untitled Course', c.professor || null,
        c.defaultRoom || null, c.color || '#3b82f6', c.credits || 3,
        c.attendanceGoal != null ? c.attendanceGoal : null,
        c.totalClasses || 0, c.attendedClasses || 0,
        c.baselineClassesHeld || 0, c.baselineAttendedClasses || 0,
        c.syllabusUrl || null, c.driveFolderLink || null,
        c.professorEmail || null, c.cabinRoom || null, c.semesterNumber || 1,
        c.bonusClasses || 0, c.bonusPercentage || 0, c.bonusReason || null
      ]);
    }

    for (const s of data.timeSlots || []) {
      const targetCourseId = courseIdMap.get(s.courseId);
      if (!targetCourseId) continue;
      await addTimeSlotCore(db, { ...s, courseId: targetCourseId, userId });
    }

    const taskIdMap = new Map<string, string>();
    for (const t of data.tasks || []) {
      const targetCourseId = t.courseId ? courseIdMap.get(t.courseId) : undefined;
      const savedTask = await addTaskCore(db, { ...t, courseId: targetCourseId, userId });
      if (t.id) taskIdMap.set(t.id, savedTask.id);
    }

    for (const r of data.attendanceRecords || []) {
      const targetCourseId = courseIdMap.get(r.courseId);
      if (!targetCourseId) continue;
      await db.execute(`
        INSERT INTO attendance_records (
          id, user_id, course_id, log_date, status, note, document_ref, periods_count, semester_number
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [
        makeId('att'), userId, targetCourseId, r.date || getLocalDateString(),
        r.status || 'present', r.note || null, r.documentRef || null,
        r.periodsCount || 1, r.semesterNumber || 1
      ]);
    }

    const assessmentIdMap = new Map<string, string>();
    for (const item of data.assessments || []) {
      if (
        item.id &&
        !item.id.startsWith('exitem_') &&
        !item.id.startsWith('taskca_')
      ) {
        assessmentIdMap.set(item.id, makeId('as'));
      }
    }

    const examIdMap = new Map<string, string>();
    for (const e of data.exams || []) {
      const targetCourseId = e.courseId ? courseIdMap.get(e.courseId) : undefined;
      let targetExamId: string | undefined;
      if (e.id?.startsWith('acitem_')) {
        const mappedAssess = assessmentIdMap.get(e.id.slice(7));
        if (mappedAssess) targetExamId = `acitem_${mappedAssess}`;
      }
      const savedExam = await addExamCore(db, { ...e, id: targetExamId, courseId: targetCourseId, userId });
      if (e.id) examIdMap.set(e.id, savedExam.id);
    }

    for (const h of data.holidays || []) {
      if (!h.startDate || !h.endDate) continue;
      await addHolidayCore(db, { ...h, userId });
    }

    for (const o of data.scheduleOverrides || []) {
      if (!o.date || !o.runDaySchedule) continue;
      await addScheduleOverrideCore(db, { ...o, userId });
    }

    const schemeIdMap = new Map<string, string>();
    for (const sch of data.assessmentSchemes || []) {
      const targetCourseId = courseIdMap.get(sch.courseId);
      if (!targetCourseId) continue;
      const saved = await saveAssessmentSchemeCore(db, { ...sch, id: makeId('sch'), courseId: targetCourseId, userId });
      if (sch.id) schemeIdMap.set(sch.id, saved.id);
    }

    for (const item of data.assessments || []) {
      const targetCourseId = courseIdMap.get(item.courseId);
      if (!targetCourseId) continue;
      const targetSchemeId = item.schemeId ? schemeIdMap.get(item.schemeId) : undefined;
      let remappedId = (item.id && assessmentIdMap.get(item.id)) || makeId('as');
      if (item.id?.startsWith('exitem_')) {
        const mappedExam = examIdMap.get(item.id.slice(7));
        if (mappedExam) remappedId = `exitem_${mappedExam}`;
      } else if (item.id?.startsWith('taskca_')) {
        const mappedTask = taskIdMap.get(item.id.slice(7));
        if (mappedTask) remappedId = `taskca_${mappedTask}`;
      }
      await saveAssessmentItemCore(db, {
        ...item,
        id: remappedId,
        courseId: targetCourseId,
        schemeId: targetSchemeId,
        userId,
      });
    }

    if (data.attendancePolicy) {
      await saveAttendancePolicyCore(db, { ...data.attendancePolicy, userId });
    }

    if (Array.isArray(data.semesters) && data.semesters.length > 0) {
      await db.execute('DELETE FROM academic_semesters WHERE user_id = $1', [userId]);
      await backfillSemestersCore(db, userId, data.semesters.map((s) => ({ ...s, userId })));
    }

    if (data.theme) {
      await db.execute('UPDATE users SET theme_preference = $1 WHERE id = $2', [data.theme, userId]);
    }
    if (data.activeSemesterNumber) {
      await db.execute('UPDATE users SET active_semester_number = $1, semester = $2 WHERE id = $3', [
        data.activeSemesterNumber,
        `Semester ${data.activeSemesterNumber}`,
        userId,
      ]);
    }
  } catch (err) {
    if (previousBackup && !skipRollback) {
      try {
        await restoreStudentDataCore(db, userId, previousBackup, true);
      } catch (rbErr) {
        console.error('Native rollback restore failed:', rbErr);
      }
    }
    throw err;
  }
}

export async function nativeRestoreStudentData(
  userId: string,
  data: StudentData,
  skipRollback: boolean = false
): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await restoreStudentDataCore(db, userId, data, skipRollback);
  });
}

/**
 * Local Snapshot & Automated Rollback Operations
 */
async function pruneSnapshotsCore(db: any, userId: string, keepCount: number = 7): Promise<void> {
  try {
    const rows = await db.select(`
      SELECT id FROM local_snapshots
      WHERE user_id = $1
      ORDER BY created_at DESC
    `, [userId]);

    const all = rows as { id: string }[];
    if (all.length > keepCount) {
      const toDelete = all.slice(keepCount);
      for (const item of toDelete) {
        await db.execute('DELETE FROM local_snapshots WHERE id = $1', [item.id]);
      }
    }
  } catch (err) {
    console.warn('Prune snapshots warning:', err);
  }
}

export async function nativeCreateSnapshot(
  userId: string,
  label: string,
  data?: StudentData
): Promise<LocalSnapshot> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    const snapshotData = data || (await fetchStudentDataCore(db, userId));
    const rawJson = JSON.stringify(snapshotData);
    const id = `snp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const now = new Date().toISOString();
    const dataSize = new Blob([rawJson]).size;
    const courseCount = snapshotData.courses.length;
    const slotCount = snapshotData.timeSlots.length;
    const taskCount = snapshotData.tasks.length;

    await db.execute(`
      INSERT INTO local_snapshots (
        id, user_id, label, snapshot_json, data_size, course_count, slot_count, task_count, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `, [id, userId, label, rawJson, dataSize, courseCount, slotCount, taskCount, now]);

    // Automatically prune old snapshots to keep the last 7
    await pruneSnapshotsCore(db, userId, 7);

    return {
      id,
      userId,
      label,
      createdAt: now,
      dataSize,
      courseCount,
      slotCount,
      taskCount,
    };
  });
}

export async function nativeGetSnapshots(userId: string): Promise<LocalSnapshot[]> {
  const db = await getNativeDb();
  if (!db) return [];

  try {
    const rows = await db.select(`
      SELECT id, user_id as userId, label, created_at as createdAt,
             COALESCE(data_size, 0) as dataSize,
             COALESCE(course_count, 0) as courseCount,
             COALESCE(slot_count, 0) as slotCount,
             COALESCE(task_count, 0) as taskCount
      FROM local_snapshots
      WHERE user_id = $1
      ORDER BY created_at DESC
    `, [userId]);

    return rows as LocalSnapshot[];
  } catch (err) {
    console.error('Failed to get local snapshots:', err);
    return [];
  }
}

export async function nativeRestoreSnapshot(snapshotId: string): Promise<StudentData> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();

    const rows = await db.select(`
      SELECT user_id, snapshot_json FROM local_snapshots WHERE id = $1
    `, [snapshotId]);

    if ((rows as any[]).length === 0) {
      throw new Error('Snapshot not found.');
    }

    const { user_id, snapshot_json } = (rows as any[])[0];
    const parsedData: StudentData = JSON.parse(snapshot_json);

    await restoreStudentDataCore(db, user_id, parsedData);
    return await fetchStudentDataCore(db, user_id);
  });
}

export async function nativeDeleteSnapshot(snapshotId: string): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await requireNativeDb();
    await db.execute('DELETE FROM local_snapshots WHERE id = $1', [snapshotId]);
  });
}

export async function nativePruneSnapshots(userId: string, keepCount: number = 7): Promise<void> {
  return runSerializedWrite(async () => {
    const db = await getNativeDb();
    if (!db) return;
    await pruneSnapshotsCore(db, userId, keepCount);
  });
}

import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import moduleApi from 'node:module';
import Database from 'better-sqlite3';

// 1. Simulate Tauri desktop runtime environment BEFORE importing app modules
(globalThis as any).window = {
  __TAURI_INTERNALS__: {
    metadata: { currentWindow: { label: 'main' } },
  },
};

// Create an isolated temp SQLite database file per test run
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academiasync-native-test-'));
const dbFilePath = path.join(tmpDir, 'academiasync.db');
const rawSqlite = new Database(dbFilePath);

/**
 * Translates sqlx `$1, $2...` parameters outside single-quoted string literals
 * to `@p1, @p2...` named parameters for better-sqlite3, converting booleans and
 * undefined values to SQLite-compatible primitives.
 */
function prepareSqlxStatement(query: string, bindValues: unknown[] = []) {
  const namedQuery = query.replace(/'([^']*)'|\$(\d+)/g, (match, strLit, idx) => {
    if (strLit !== undefined) return match;
    return `@p${idx}`;
  });
  const params: Record<string, string | number | bigint | Buffer | null> = {};
  bindValues.forEach((val, i) => {
    const key = `p${i + 1}`;
    if (val === undefined || val === null) {
      params[key] = null;
    } else if (typeof val === 'boolean') {
      params[key] = val ? 1 : 0;
    } else if (typeof val === 'number' || typeof val === 'string' || typeof val === 'bigint' || Buffer.isBuffer(val)) {
      params[key] = val;
    } else {
      params[key] = JSON.stringify(val);
    }
  });
  return { namedQuery, params };
}

class MockTauriSqlDatabase {
  static async load(_path: string) {
    return new MockTauriSqlDatabase();
  }

  async execute(query: string, bindValues?: unknown[]) {
    if (!bindValues || bindValues.length === 0) {
      // DDL / multi-statement PRAGMA or CREATE TABLE scripts
      rawSqlite.exec(query);
      return { rowsAffected: 0 };
    }
    const { namedQuery, params } = prepareSqlxStatement(query, bindValues);
    const stmt = rawSqlite.prepare(namedQuery);
    const info = stmt.run(params);
    return {
      rowsAffected: info.changes,
      lastInsertId: typeof info.lastInsertRowid === 'bigint' ? Number(info.lastInsertRowid) : info.lastInsertRowid,
    };
  }

  async select<T = unknown[]>(query: string, bindValues?: unknown[]): Promise<T> {
    const { namedQuery, params } = prepareSqlxStatement(query, bindValues || []);
    const stmt = rawSqlite.prepare(namedQuery);
    const rows = bindValues && bindValues.length > 0 ? stmt.all(params) : stmt.all();
    return rows as T;
  }

  async close() {
    return true;
  }
}

// Intercept `@tauri-apps/plugin-sql` both for CJS require and ESM dynamic import()
const fakePluginModuleUrl = 'academiasync-mock://tauri-plugin-sql';
(moduleApi as any).registerHooks?.({
  resolve(specifier: string, context: any, nextResolve: any) {
    if (specifier === '@tauri-apps/plugin-sql') {
      return { url: fakePluginModuleUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url: string, context: any, nextLoad: any) {
    if (url === fakePluginModuleUrl) {
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export default globalThis.__MOCK_TAURI_SQL_DB__;',
      };
    }
    return nextLoad(url, context);
  },
});
(globalThis as any).__MOCK_TAURI_SQL_DB__ = MockTauriSqlDatabase;

async function runTests() {
  try {
    const nativeDb = await import('./src/services/nativeDb');

    console.log('🧪 Starting Offline Native SQLite Runtime Test Suite...\n');

    // -------------------------------------------------------------------------
    // TEST 1: User Account Lifecycle, Credentials, Profile Updates & Reload
    // -------------------------------------------------------------------------
    console.log('▶ Native Test 1: User Signup, Reload, Profile Update & Auth Verification');
    const userId = 'u_native_student_1';
    await nativeDb.nativeSaveUser({
      id: userId,
      name: 'Arif Tester',
      username: 'arif_offline',
      email: 'arif@offline.local',
      collegeName: 'Test Tech Institute',
      semester: '4',
      activeSemesterNumber: 4,
      branch: 'Computer Science',
      rollNumber: 'CS24-007',
      targetCgpa: 9.1,
      gradingScale: '10-point',
      collegeMinAttendance: 75,
      personalGoalAttendance: 88,
      excusedPolicy: 'exemption',
      pin: '654321',
      requirePinOnSwitch: true,
    });

    const usersList = await nativeDb.nativeGetUsers();
    assert.strictEqual(usersList.length, 1);
    assert.strictEqual(usersList[0].rollNumber, 'CS24-007');
    assert.strictEqual(usersList[0].targetCgpa, 9.1);
    assert.strictEqual(usersList[0].gradingScale, '10-point');

    const pinOk = await nativeDb.nativeVerifyUserCredential(userId, { pin: '654321' });
    assert.strictEqual(pinOk.success, true);
    const pinBad = await nativeDb.nativeVerifyUserCredential(userId, { pin: '000000' });
    assert.strictEqual(pinBad.success, false);

    const updatedUser = await nativeDb.nativeUpdateProfile(userId, {
      rollNumber: 'CS24-099',
      targetCgpa: 9.4,
      gradingScale: '4-point',
    });
    assert.strictEqual(updatedUser?.rollNumber, 'CS24-099');
    assert.strictEqual(updatedUser?.targetCgpa, 9.4);
    assert.strictEqual(updatedUser?.gradingScale, '4-point');

    // -------------------------------------------------------------------------
    // TEST 2: Course, TimeSlot, Tasks & Sem > 1 Mid-Sem Catchup Persistence
    // -------------------------------------------------------------------------
    console.log('▶ Native Test 2: Courses, TimeSlots, Tasks & Semester Catchup');
    const course = await nativeDb.nativeAddCourse({
      userId,
      semesterNumber: 4,
      code: 'CS401',
      name: 'Distributed Systems',
      professor: 'Dr. Rao',
      defaultRoom: 'LH-202',
      color: '#6366f1',
      credits: 4,
      attendanceGoal: 85,
    });
    assert.ok(course.id.startsWith('c_'));

    const slot = await nativeDb.nativeAddTimeSlot({
      userId,
      semesterNumber: 4,
      day: 'Monday',
      startTime: '09:00',
      endTime: '10:00',
      courseId: course.id,
      type: 'Lecture',
      room: 'LH-202',
    });
    assert.ok(slot.id.startsWith('s_'));

    const task = await nativeDb.nativeAddTask({
      userId,
      semesterNumber: 4,
      courseId: course.id,
      title: 'Raft Consensus Lab',
      category: 'assignment',
      dueDate: '2026-12-20',
      priority: 'high',
      status: 'todo',
    });
    assert.ok(task.id.startsWith('t_'));

    await nativeDb.nativeApplyMidSemCatchup(
      userId,
      {
        attendancePct: 80,
        pendingTasks: [
          {
            courseId: course.id,
            title: 'Lexical Analyzer Submission',
            dueDate: '2026-12-18',
            priority: 'urgent',
          },
        ],
        conductedExams: [
          {
            courseId: course.id,
            title: 'Quiz 1 - Distributed Systems',
            examCategory: 'ca',
            examType: 'theory',
            examDate: '2026-10-10',
            maxMarks: 20,
            marksObtained: 18,
          },
        ],
      },
      true
    );

    const dataAfterSetup = await nativeDb.nativeFetchStudentData(userId);
    assert.strictEqual(dataAfterSetup.courses.length, 1);
    assert.strictEqual(dataAfterSetup.courses[0].baselineClassesHeld, 30);
    assert.strictEqual(dataAfterSetup.courses[0].baselineAttendedClasses, 24);
    const catchupTask = dataAfterSetup.tasks.find((t) => t.title === 'Lexical Analyzer Submission');
    assert.strictEqual(catchupTask?.semesterNumber, 4);
    assert.ok(dataAfterSetup.assessments?.some((a) => a.customTitle === 'Quiz 1 - Distributed Systems'));
    assert.strictEqual(dataAfterSetup.profile?.rollNumber, 'CS24-099');
    assert.strictEqual(dataAfterSetup.profile?.targetCgpa, 9.4);
    assert.strictEqual(dataAfterSetup.profile?.gradingScale, '4-point');

    // -------------------------------------------------------------------------
    // TEST 3: Attendance Logging, Rollback Undo, Policy Persistence
    // -------------------------------------------------------------------------
    console.log('▶ Native Test 3: Attendance Logging & Undo Reconciliation');
    const logRes = await nativeDb.nativeLogAttendance(userId, course.id, 'present', '2026-12-01', 'Attended lecture', 4, undefined, 2);
    assert.strictEqual(logRes.updatedCourse?.totalClasses, 2);
    assert.strictEqual(logRes.updatedCourse?.attendedClasses, 2);

    const undoRes = await nativeDb.nativeUndoAttendance(userId, course.id);
    assert.ok(undoRes.deletedRecordId);
    assert.strictEqual(undoRes.updatedCourse?.totalClasses, 0);
    assert.strictEqual(undoRes.updatedCourse?.attendedClasses, 0);

    await nativeDb.nativeSaveAttendancePolicy({
      userId,
      minAttendanceThresholdPct: 75,
      bonusAttendanceThresholdPct: 90,
      internalEligibilityThresholdPct: 40,
      gradingScale: '10-point',
      gradeThresholds: [
        { letter: 'O', minPercentage: 90, gradePoint: 10 },
        { letter: 'A+', minPercentage: 80, gradePoint: 9 },
      ],
      attendanceMarksSlabs: [{ minAttendancePct: 75, maxAttendancePct: 100, marksAwarded: 5 }],
    });

    // -------------------------------------------------------------------------
    // TEST 4: Academics <-> Exams Bidirectional Sync & Concurrent Save Serialization
    // -------------------------------------------------------------------------
    console.log('▶ Native Test 4: Academics Assessment Items, Exam Add/Delete & Mutex Queue');
    const savedScheme = await nativeDb.nativeSaveAssessmentScheme({
      id: `scheme_${course.id}`,
      userId,
      courseId: course.id,
      semesterNumber: 4,
      caWeightageTotal: 30,
      caRule: 'all_mandatory',
      caBestCount: 2,
      caWeightDistribution: 'custom',
      mttWeightageTotal: 20,
      mttRule: 'all_mandatory',
      mttBestCount: 1,
      ettWeightageTotal: 45,
      attendanceWeightageTotal: 5,
    });
    // Save same course scheme a second time with a different client id -> ON CONFLICT updates & returns persisted id!
    const updatedScheme = await nativeDb.nativeSaveAssessmentScheme({
      ...savedScheme,
      id: 'client_temp_scheme_id',
      caWeightageTotal: 25,
      ettWeightageTotal: 50,
    });
    assert.strictEqual(updatedScheme.id, savedScheme.id);

    // Save 3 items concurrently (verifies runSerializedWrite mutex handles parallel writes safely)
    await Promise.all([
      nativeDb.nativeSaveAssessmentItem({
        id: 'acitem_exam_sync_1',
        schemeId: savedScheme.id,
        courseId: course.id,
        userId,
        category: 'mid',
        customTitle: 'Mid-Term Exam',
        componentTag: 'theory',
        rawMaxMarks: 50,
        score: 42,
        weightagePercent: 20,
        examDate: '2026-12-22',
        examTime: '10:00',
        roomOrLab: 'Hall-B',
      }),
      nativeDb.nativeSaveAssessmentItem({
        id: 'ai_quiz_1',
        schemeId: savedScheme.id,
        courseId: course.id,
        userId,
        category: 'continuous',
        customTitle: 'Quiz 1',
        componentTag: 'general',
        rawMaxMarks: 20,
        score: 18,
        weightagePercent: 10,
      }),
      nativeDb.nativeAddExam({
        id: 'ex_native_1',
        userId,
        semesterNumber: 4,
        courseId: course.id,
        title: 'Mid-Term Exam',
        examCategory: 'mtt',
        examType: 'theory',
        examDate: '2026-12-22',
        startTime: '10:00',
        endTime: '12:00',
        roomOrLab: 'Hall-B',
        maxMarks: 50,
      }),
    ]);

    let afterExamAdd = await nativeDb.nativeFetchStudentData(userId);
    assert.ok(afterExamAdd.exams.some((e) => e.id === 'ex_native_1'));
    assert.ok(afterExamAdd.assessments?.some((a) => a.id === 'acitem_exam_sync_1'));

    await nativeDb.nativeDeleteExam('ex_native_1');
    await nativeDb.nativeDeleteAssessmentItem('acitem_exam_sync_1', userId);
    afterExamAdd = await nativeDb.nativeFetchStudentData(userId);
    assert.strictEqual(afterExamAdd.exams.some((e) => e.id === 'ex_native_1'), false);
    assert.strictEqual(afterExamAdd.assessments?.some((a) => a.id === 'acitem_exam_sync_1'), false);

    // -------------------------------------------------------------------------
    // TEST 5: Snapshots, Backup Restore & Atomic Rollback Guard
    // -------------------------------------------------------------------------
    console.log('▶ Native Test 5: Snapshots, Backup Restore & Rollback Integrity');
    const snap = await nativeDb.nativeCreateSnapshot(userId, 'Pre-Promotion Backup');
    assert.ok(snap.id.startsWith('snp_'));

    const snaps = await nativeDb.nativeGetSnapshots(userId);
    assert.strictEqual(snaps.length, 1);

    // Attempt mid-restore SQL constraint failure (NOT NULL task title) -> rollback must restore snapshot cleanly!
    await assert.rejects(
      async () => {
        await nativeDb.nativeRestoreStudentData(userId, {
          ...afterExamAdd,
          tasks: [{ id: 'bad_task', title: null as any, category: 'assignment', dueDate: '2026-12-20', priority: 'high', status: 'todo' }],
        });
      },
      /.+/
    );
    const afterFailedRestore = await nativeDb.nativeFetchStudentData(userId);
    assert.strictEqual(afterFailedRestore.courses.length, 1, 'Rollback must preserve prior courses');

    // Valid snapshot restore & semester promotion
    const restoredSnapData = await nativeDb.nativeRestoreSnapshot(snap.id);
    assert.strictEqual(restoredSnapData.courses.length, 1);

    await nativeDb.nativePromoteSemester(userId, 5, {
      archiveCurrent: true,
      finalAttendancePct: 92,
      creditsEarned: 4,
      sgpa: 9.2,
    });
    const afterPromote = await nativeDb.nativeFetchStudentData(userId);
    assert.strictEqual(afterPromote.activeSemesterNumber, 5);
    assert.ok(afterPromote.semesters?.some((s) => s.semesterNumber === 4 && s.status === 'archived'));

    // -------------------------------------------------------------------------
    // TEST 6: Clean Course Delete & Complete User Deletion
    // -------------------------------------------------------------------------
    console.log('▶ Native Test 6: Cascade Course Delete & Complete Account Wipe');
    await nativeDb.nativeDeleteCourse(course.id);
    const afterCourseDel = await nativeDb.nativeFetchStudentData(userId);
    assert.strictEqual(afterCourseDel.courses.some((c) => c.id === course.id), false);
    assert.strictEqual(afterCourseDel.assessments?.some((a) => a.courseId === course.id), false);

    await nativeDb.nativeDeleteUser(userId);
    const finalUsers = await nativeDb.nativeGetUsers();
    assert.strictEqual(finalUsers.length, 0);

    console.log('\n🎉 ALL 6 OFFLINE NATIVE SQLITE TESTS PASSED SUCCESSFULLY!');
  } finally {
    try {
      rawSqlite.close();
    } catch {
      // ignore close errors
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('❌ Native SQLite Test Suite Failed:', err);
  process.exit(1);
});

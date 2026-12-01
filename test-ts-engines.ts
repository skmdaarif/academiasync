import assert from 'node:assert';
import {
  evaluateContinuousAssessments,
  calculateCourseGradeSummary,
  calculateReverseTargetMarks,
  checkInternalPassingGuard,
} from './src/utils/gradeCalculator';
import {
  calculateEffectiveAttendance,
  calculateOverallAttendanceSummary,
  calculateAttendanceMarks,
} from './src/utils/attendanceMarks';
import { doIntervalsOverlap } from './src/utils/clashDetector';
import { getRemainingClassesForCourse, calculateAttendance } from './src/utils/timeUtils';
import type { Course, CourseAssessmentScheme, AssessmentItem, TimeSlot } from './src/types';

console.log('🧪 Starting Direct TypeScript Engine Verification Suite...\n');

// 1. Equal vs Custom CA Weightages
console.log('▶ Engine Test 1: Linear & Custom CA Weightage Distributions');
const caLinear = evaluateContinuousAssessments(
  [
    { id: 'c1', courseId: 'co1', category: 'continuous', customTitle: 'CA 1', componentTag: 'general', rawMaxMarks: 30, score: 24, weightagePercent: 12.5 },
    { id: 'c2', courseId: 'co1', category: 'continuous', customTitle: 'CA 2', componentTag: 'general', rawMaxMarks: 30, score: 27, weightagePercent: 12.5 },
    { id: 'c3', courseId: 'co1', category: 'continuous', customTitle: 'CA 3', componentTag: 'general', rawMaxMarks: 10, score: 8, weightagePercent: 12.5 },
  ],
  'all_mandatory',
  2,
  30,
  'equal'
);
assert.strictEqual(caLinear.activeWeightTotal, 30);
assert.strictEqual(caLinear.evaluated[0].effectiveWeightage, 10);
assert.strictEqual(caLinear.totalWeightedScore, 25);

const caCustom = evaluateContinuousAssessments(
  [
    { id: 'c1', courseId: 'co1', category: 'continuous', customTitle: 'CA 1', componentTag: 'general', rawMaxMarks: 30, score: 24, weightagePercent: 10 },
    { id: 'c2', courseId: 'co1', category: 'continuous', customTitle: 'CA 2', componentTag: 'general', rawMaxMarks: 20, score: 18, weightagePercent: 10 },
    { id: 'c3', courseId: 'co1', category: 'continuous', customTitle: 'CA 3', componentTag: 'general', rawMaxMarks: 10, score: 6, weightagePercent: 5 },
  ],
  'all_mandatory',
  2,
  25,
  'custom'
);
assert.strictEqual(caCustom.allocatedWeightTotal, 25);
assert.strictEqual(caCustom.activeWeightTotal, 25);
assert.strictEqual(caCustom.totalWeightedScore, 20);
console.log('  ✓ Linear (30/3 = 10 each) and Custom (10 + 10 + 5 = 25) CA math verified');

// 2. MTT & ETT Theory/Practical Splits + Partial Grading + Reverse Target
console.log('▶ Engine Test 2: MTT & ETT Theory/Practical Weight Splits & Reverse Target');
const course: Course = {
  id: 'co1',
  code: 'CS301',
  name: 'Operating Systems',
  color: '#3b82f6',
  credits: 4,
  totalClasses: 40,
  attendedClasses: 40,
};
const schemeCustomEtt: CourseAssessmentScheme = {
  id: 'sch1',
  courseId: 'co1',
  caEvaluationRule: 'all_mandatory',
  caWeightMode: 'custom',
  mttWeightMode: 'equal',
  ettWeightMode: 'custom',
  caWeightageTotal: 25,
  mttWeightageTotal: 20,
  ettWeightageTotal: 50,
  attendanceWeightageTotal: 5,
  hasSeparateTheoryPracticalEtt: true,
};
const itemsPartialEtt: AssessmentItem[] = [
  { id: 'a1', courseId: 'co1', category: 'continuous', customTitle: 'CA 1', componentTag: 'general', rawMaxMarks: 10, score: 8, weightagePercent: 10 },
  { id: 'a2', courseId: 'co1', category: 'continuous', customTitle: 'CA 2', componentTag: 'general', rawMaxMarks: 10, score: 9, weightagePercent: 10 },
  { id: 'a3', courseId: 'co1', category: 'continuous', customTitle: 'CA 3', componentTag: 'general', rawMaxMarks: 10, score: 8, weightagePercent: 5 },
  { id: 'm1', courseId: 'co1', category: 'mid', customTitle: 'MTT Theory', componentTag: 'theory', rawMaxMarks: 50, score: 40, weightagePercent: 12.5 }, // stale 12.5 ignored in equal mode -> 20
  { id: 'e1', courseId: 'co1', category: 'end', customTitle: 'ETT Practical', componentTag: 'practical', rawMaxMarks: 50, score: 45, weightagePercent: 20 },
  { id: 'e2', courseId: 'co1', category: 'end', customTitle: 'ETT Theory', componentTag: 'theory', rawMaxMarks: 100, score: undefined, weightagePercent: 30 },
];
const summaryEtt = calculateCourseGradeSummary(course, schemeCustomEtt, itemsPartialEtt);
// MTT = 40/50 * 20 = 16 (NOT 10 out of 12.5!)
assert.strictEqual(summaryEtt.mttScoreAchieved, 16);
// CAs = 8 + 9 + 4 = 21
assert.strictEqual(summaryEtt.caScoreAchieved, 21);
// Practical ETT = 45/50 * 20 = 18; Theory ETT (30%) still pending
assert.strictEqual(summaryEtt.ettScoreAchieved, 18);
assert.strictEqual(summaryEtt.ettScoredWeightTotal, 20);
assert.strictEqual(summaryEtt.ettRemainingWeightTotal, 30);
// Declared weight = 5 (Att) + 25 (CA) + 20 (MTT) + 20 (ETT Prac) = 70 (NOT 100!)
assert.strictEqual(summaryEtt.maxScoreDeclaredSoFar, 70);
// Score achieved = 5 + 21 + 16 + 18 = 60 -> 60/70 = 85.71%
assert.strictEqual(summaryEtt.totalCourseScoreAchieved, 60);
assert.strictEqual(summaryEtt.projectedPercentage, 85.71);

const revEtt = calculateReverseTargetMarks(summaryEtt, 'O'); // O min = 90 -> need 30 out of remaining 30 = 100/100
assert.strictEqual(revEtt.currentLockedScore, 60);
assert.strictEqual(revEtt.remainingWeightage, 30);
assert.strictEqual(revEtt.targetRemainingScoreNeeded, 100);
assert.strictEqual(revEtt.isAchievable, true);

const guard = checkInternalPassingGuard(summaryEtt);
assert.strictEqual(guard.isEligible, true);
console.log('  ✓ Stale 12.5 bypassed in MTT equal mode, partial ETT declaredWeight & Reverse Target verified');

// 3. Zero attendanceWeightageTotal parity
console.log('▶ Engine Test 3: Attendance Weight Scaling & Baseline+OD Parity');
const attCourse: Course = {
  id: 'co2',
  code: 'CS302',
  name: 'Networks',
  color: '#10b981',
  totalClasses: 0,
  attendedClasses: 0,
  baselineClassesHeld: 78,
  baselineAttendedClasses: 68,
  bonusClasses: 2,
};
const eff = calculateEffectiveAttendance(attCourse);
assert.strictEqual(eff.effectiveAttended, 70);
assert.strictEqual(eff.effectivePct, 89.7);
const overall = calculateOverallAttendanceSummary([attCourse]);
assert.strictEqual(overall.totalAttended, 70);
assert.strictEqual(overall.overallPercentage, 89.7);
const marks = calculateAttendanceMarks(89.7);
assert.strictEqual(marks.marksAwarded, 4);
console.log('  ✓ Baseline+OD effective attendance & ladder marks verified');

// 4. Time, Clash & Attendance Margin Utilities
console.log('▶ Engine Test 4: Time Slot Overlap, Remaining Classes & Safe Bunk Margin');
assert.strictEqual(doIntervalsOverlap('09:00', '10:00', '09:30', '10:30'), true);
assert.strictEqual(doIntervalsOverlap('09:00', '10:00', '10:00', '11:00'), false);
const mondaySlot: TimeSlot = {
  id: 's1',
  courseId: 'co1',
  day: 'Monday',
  startTime: '09:00',
  endTime: '10:00',
  type: 'Lecture',
};
const remaining = getRemainingClassesForCourse(
  'co1',
  [mondaySlot],
  new Date('2026-08-03T12:00:00'), // Monday -> projects from Tuesday Aug 4 through Aug 17 -> Aug 10 & Aug 17 = 2 Mondays
  '2026-08-17',
  [],
  [],
  '2026-08-01'
);
assert.strictEqual(remaining, 2);
const analysis = calculateAttendance(attCourse, 75, 75, remaining, '2026-08-17');
assert.strictEqual(analysis.percentage, 89.7);
assert.strictEqual(analysis.isCollegeSafe, true);
assert.strictEqual(analysis.remainingClasses, 2);
assert.strictEqual(analysis.collegeSafeBunks, 15);
assert.strictEqual(analysis.termCollegeSafeBunks, 2);
console.log('  ✓ Interval overlap, remaining classes count & calculateAttendance (89.7%, safe bunks) verified');

console.log('\n✅ ALL TYPESCRIPT ENGINE TESTS PASSED! (4/4)');

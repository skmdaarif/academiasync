import { Course, UserAttendancePolicy, DEFAULT_ATTENDANCE_POLICY } from '../types';

export interface EffectiveAttendanceResult {
  rawHeld: number;
  rawAttended: number;
  rawPct: number;
  bonusClasses: number;
  bonusPercentage: number;
  effectiveAttended: number;
  effectivePct: number;
  bonusReason?: string;
  hasBonus: boolean;
}

export interface AttendanceMarksResult {
  marksAwarded: number;
  maxMarks: number;
  isDebarred: boolean;
  tierLabel: string;
}

/**
 * Calculates both raw and effective attendance for a course.
 * Preserves the actual raw lecture logs while factoring in bonus classes
 * (On-Duty OD, sports, hackathons, medical leave) or percentage grace.
 */
export function calculateEffectiveAttendance(course: Course): EffectiveAttendanceResult {
  const rawHeld = Math.max(0, (course.totalClasses || 0) + (course.baselineClassesHeld || 0));
  const rawAttended = Math.max(0, (course.attendedClasses || 0) + (course.baselineAttendedClasses || 0));
  const rawPct = rawHeld > 0 ? (rawAttended / rawHeld) * 100 : 100;

  const bonusClasses = Math.max(0, course.bonusClasses || 0);
  const bonusPercentage = Math.max(0, course.bonusPercentage || 0);
  const hasBonus = bonusClasses > 0 || bonusPercentage > 0;

  // Mode A: Bonus classes (OD/medical/hackathon) add to attended count, capped at total held classes
  const effectiveAttended = rawHeld > 0
    ? Math.min(rawHeld, rawAttended + bonusClasses)
    : rawAttended + bonusClasses;
  let effectivePct = rawHeld > 0 ? (effectiveAttended / rawHeld) * 100 : 100;

  // Mode B: Flat percentage grace added to effective percentage
  if (bonusPercentage > 0) {
    effectivePct += bonusPercentage;
  }

  // Cap at 100%
  effectivePct = Math.min(100, Math.max(0, effectivePct));

  return {
    rawHeld,
    rawAttended,
    rawPct: Math.round(rawPct * 10) / 10,
    bonusClasses,
    bonusPercentage,
    effectiveAttended,
    effectivePct: Math.round(effectivePct * 10) / 10,
    bonusReason: course.bonusReason,
    hasBonus,
  };
}

/**
 * Computes aggregated overall attendance across courses, factoring in baselines, OD credits, and percentage grace.
 */
export function calculateOverallAttendanceSummary(
  courses: Course[],
  fallbackPct: number = 100
): { totalClasses: number; totalAttended: number; overallPercentage: number } {
  let totalClasses = 0;
  let totalAttended = 0;
  let weightedPctNumerator = 0;

  for (const c of courses) {
    const eff = calculateEffectiveAttendance(c);
    totalClasses += eff.rawHeld;
    totalAttended += eff.effectiveAttended;
    weightedPctNumerator += eff.rawHeld * eff.effectivePct;
  }

  const overallPercentage = totalClasses > 0
    ? Math.round((weightedPctNumerator / totalClasses) * 10) / 10
    : fallbackPct;

  return {
    totalClasses,
    totalAttended,
    overallPercentage: Math.min(100, Math.max(0, overallPercentage)),
  };
}

/**
 * Dynamically computes attendance marks awarded based on the student's institutional policy ladder.
 * 
 * Rules:
 * - If maxAttendanceMarks == 0, returns 0 marks (attendance un-graded).
 * - If effectivePct >= fullMarksFloor (e.g. 90% or 95%), awards maxAttendanceMarks.
 * - If effectivePct < debarmentFloor (e.g. 75%), marks awarded = 0, isDebarred = true.
 * - For each decrementStepPct (e.g. 5%) below fullMarksFloor, deducts 1 mark, down to 0 at the debarment floor.
 */
export function calculateAttendanceMarks(
  effectivePct: number,
  policy: UserAttendancePolicy = DEFAULT_ATTENDANCE_POLICY
): AttendanceMarksResult {
  const maxMarks = Math.max(0, policy.maxAttendanceMarks ?? 5);
  if (maxMarks === 0) {
    return {
      marksAwarded: 0,
      maxMarks: 0,
      isDebarred: effectivePct < (policy.debarmentFloor ?? 75),
      tierLabel: 'Attendance Un-graded',
    };
  }

  const fullMarksFloor = policy.fullMarksFloor ?? 90;
  const debarmentFloor = policy.debarmentFloor ?? 75;
  const decrementStepPct = Math.max(1, policy.decrementStepPct ?? 5);

  const isDebarred = effectivePct < debarmentFloor;

  // Full marks zone
  if (effectivePct >= fullMarksFloor) {
    return {
      marksAwarded: maxMarks,
      maxMarks,
      isDebarred: false,
      tierLabel: `Full Marks (≥ ${fullMarksFloor}%)`,
    };
  }

  // Below debarment threshold
  if (isDebarred) {
    return {
      marksAwarded: 0,
      maxMarks,
      isDebarred: true,
      tierLabel: `Debarred (< ${debarmentFloor}%)`,
    };
  }

  // Step-down calculation
  const shortfallFromFull = fullMarksFloor - effectivePct;
  const stepsLost = Math.ceil(shortfallFromFull / decrementStepPct);
  const marksAwarded = Math.max(0, maxMarks - stepsLost);

  const lowerBound = Math.max(debarmentFloor, fullMarksFloor - stepsLost * decrementStepPct);
  const upperBound = fullMarksFloor - (stepsLost - 1) * decrementStepPct;

  return {
    marksAwarded,
    maxMarks,
    isDebarred: false,
    tierLabel: `${marksAwarded}/${maxMarks} Marks (${lowerBound.toFixed(0)}% - ${upperBound.toFixed(0)}%)`,
  };
}

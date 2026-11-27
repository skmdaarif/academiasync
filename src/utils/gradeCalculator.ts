import {
  Course,
  CourseAssessmentScheme,
  AssessmentItem,
  UserAttendancePolicy,
  GradeBoundary,
  DEFAULT_10_POINT_SCALE,
  DEFAULT_4_POINT_SCALE,
  DEFAULT_ATTENDANCE_POLICY,
  EvaluatedComponent,
  CourseGradeSummary,
  ReverseTargetCalcResult,
  InternalPassingGuardResult,
  EvaluationRuleType
} from '../types';
import { calculateEffectiveAttendance, calculateAttendanceMarks } from './attendanceMarks';

/**
 * Resolves the active grade boundary scale based on the user's institutional policy.
 */
export function getGradeBoundariesForPolicy(policy: UserAttendancePolicy = DEFAULT_ATTENDANCE_POLICY): GradeBoundary[] {
  if (policy.gradingScale === 'custom' && policy.customGradeBoundaries && policy.customGradeBoundaries.length > 0) {
    return [...policy.customGradeBoundaries].sort((a, b) => b.minPercentage - a.minPercentage);
  }
  if (policy.gradingScale === '4-point') {
    return DEFAULT_4_POINT_SCALE;
  }
  return DEFAULT_10_POINT_SCALE;
}

/**
 * Maps an overall percentage to a letter grade and grade point.
 */
export function getGradeForPercentage(
  pct: number,
  boundaries: GradeBoundary[] = DEFAULT_10_POINT_SCALE
): GradeBoundary {
  const rounded = Math.round(pct * 100) / 100;
  for (const b of boundaries) {
    if (rounded >= b.minPercentage) {
      return b;
    }
  }
  return boundaries[boundaries.length - 1];
}

/**
 * Evaluates Continuous Assessment (CA) items according to institutional selection rules:
 * - 'all_mandatory': All assessments contribute equally or by weight.
 * - 'best_n_of_m': Only the top N highest percentage scores contribute.
 * - 'hybrid_conditional': Compulsory items are always included, plus the best of the remaining items.
 */
export function evaluateContinuousAssessments(
  items: AssessmentItem[],
  rule: EvaluationRuleType = 'all_mandatory',
  bestCount: number = 2
): { evaluated: EvaluatedComponent[]; totalWeightedScore: number; activeWeightTotal: number } {
  const caItems = items.filter((i) => i.category === 'continuous');
  if (caItems.length === 0) {
    return { evaluated: [], totalWeightedScore: 0, activeWeightTotal: 0 };
  }

  // Pre-calculate percentage score for each item
  const mapped = caItems.map((item) => {
    const rawMax = Math.max(1, item.rawMaxMarks || 100);
    const score = item.score !== undefined && item.score !== null ? Math.max(0, item.score) : 0;
    const scorePercentage = (score / rawMax) * 100;
    const weight = item.weightagePercent || 0;
    return {
      item,
      scorePercentage,
      weight,
      isCompulsory: !!item.isCompulsory,
    };
  });

  const evaluated: EvaluatedComponent[] = [];

  if (rule === 'all_mandatory' || mapped.length <= bestCount) {
    // Mode 1: All mandatory
    mapped.forEach((m) => {
      evaluated.push({
        item: { ...m.item, isDropped: false },
        scorePercentage: m.scorePercentage,
        weightedScoreAchieved: (m.scorePercentage / 100) * m.weight,
        isCounted: true,
      });
    });
  } else if (rule === 'hybrid_conditional') {
    // Mode 3: Compulsory items locked in + Best K of remaining
    const compulsory = mapped.filter((m) => m.isCompulsory);
    const nonCompulsory = mapped.filter((m) => !m.isCompulsory);

    // Lock in compulsory items
    compulsory.forEach((m) => {
      evaluated.push({
        item: { ...m.item, isDropped: false },
        scorePercentage: m.scorePercentage,
        weightedScoreAchieved: (m.scorePercentage / 100) * m.weight,
        isCounted: true,
      });
    });

    // Sort non-compulsory by percentage descending
    const sortedRemaining = [...nonCompulsory].sort((a, b) => b.scorePercentage - a.scorePercentage);
    const remainingSlots = Math.max(1, bestCount - compulsory.length);

    sortedRemaining.forEach((m, idx) => {
      const isCounted = idx < remainingSlots;
      evaluated.push({
        item: { ...m.item, isDropped: !isCounted },
        scorePercentage: m.scorePercentage,
        weightedScoreAchieved: isCounted ? (m.scorePercentage / 100) * m.weight : 0,
        isCounted,
        dropReason: isCounted ? undefined : 'Excluded by Best of Remaining rule',
      });
    });
  } else {
    // Mode 2: Standard Best N of M
    const sorted = [...mapped].sort((a, b) => b.scorePercentage - a.scorePercentage);
    sorted.forEach((m, idx) => {
      const isCounted = idx < bestCount;
      evaluated.push({
        item: { ...m.item, isDropped: !isCounted },
        scorePercentage: m.scorePercentage,
        weightedScoreAchieved: isCounted ? (m.scorePercentage / 100) * m.weight : 0,
        isCounted,
        dropReason: isCounted ? undefined : `Excluded by Best ${bestCount} of ${mapped.length} rule`,
      });
    });
  }

  // Calculate totals for counted items
  let totalWeightedScore = 0;
  let activeWeightTotal = 0;
  evaluated.forEach((e) => {
    if (e.isCounted) {
      totalWeightedScore += e.weightedScoreAchieved;
      activeWeightTotal += e.item.weightagePercent || 0;
    }
  });

  return {
    evaluated,
    totalWeightedScore: Math.round(totalWeightedScore * 100) / 100,
    activeWeightTotal,
  };
}

/**
 * Generic evaluator for exam components (Mid-Terms or End-Terms), handling Theory and Practical splits.
 */
function evaluateExamGroup(
  items: AssessmentItem[],
  category: 'mid' | 'end',
  totalCategoryWeight: number
): { evaluated: EvaluatedComponent[]; scoreAchieved: number } {
  const group = items.filter((i) => i.category === category);
  if (group.length === 0) {
    return { evaluated: [], scoreAchieved: 0 };
  }

  let scoreAchieved = 0;
  const evaluated: EvaluatedComponent[] = group.map((item) => {
    const rawMax = Math.max(1, item.rawMaxMarks || 100);
    const score = item.score !== undefined && item.score !== null ? Math.max(0, item.score) : 0;
    const scorePercentage = (score / rawMax) * 100;
    const weight = item.weightagePercent !== undefined && item.weightagePercent !== null
      ? item.weightagePercent
      : totalCategoryWeight / Math.max(1, group.length);

    const weightedScoreAchieved = (scorePercentage / 100) * weight;
    scoreAchieved += weightedScoreAchieved;

    return {
      item,
      scorePercentage: Math.round(scorePercentage * 100) / 100,
      weightedScoreAchieved: Math.round(weightedScoreAchieved * 100) / 100,
      isCounted: true,
    };
  });

  return {
    evaluated,
    scoreAchieved: Math.round(scoreAchieved * 100) / 100,
  };
}

/**
 * Calculates a complete, multi-component course grade summary.
 */
export function calculateCourseGradeSummary(
  course: Course,
  scheme: CourseAssessmentScheme,
  items: AssessmentItem[],
  policy: UserAttendancePolicy = DEFAULT_ATTENDANCE_POLICY
): CourseGradeSummary {
  const boundaries = getGradeBoundariesForPolicy(policy);

  // 1. Attendance Evaluation with Bonus
  const attendanceRes = calculateEffectiveAttendance(course);
  const marksRes = calculateAttendanceMarks(attendanceRes.effectivePct, policy);
  
  // Normalized attendance score to match attendanceWeightageTotal
  const attendanceWeight = scheme.attendanceWeightageTotal || 5;
  const attendanceScoreAchieved = marksRes.maxMarks > 0
    ? (marksRes.marksAwarded / marksRes.maxMarks) * attendanceWeight
    : 0;

  // 2. Continuous Assessments (CAs)
  const caRes = evaluateContinuousAssessments(items, scheme.caEvaluationRule, scheme.caBestCount || 2);

  // 3. Mid-Terms (MTTs) - Theory / Practical
  const mttRes = evaluateExamGroup(items, 'mid', scheme.mttWeightageTotal || 20);

  // 4. End-Terms (ETTs) - Theory / Practical
  const ettRes = evaluateExamGroup(items, 'end', scheme.ettWeightageTotal || 50);

  // 5. Internals Evaluation (CAs + MTT + Attendance)
  const totalInternalWeight = (scheme.caWeightageTotal || 25) + (scheme.mttWeightageTotal || 20) + attendanceWeight;
  const currentInternalScore = caRes.totalWeightedScore + mttRes.scoreAchieved + attendanceScoreAchieved;
  const currentInternalScorePct = totalInternalWeight > 0 ? (currentInternalScore / totalInternalWeight) * 100 : 100;

  const isEligibleForFinals = currentInternalScorePct >= (policy.internalEligibilityThresholdPct ?? 40);

  // 6. Overall Course Totals
  const totalCourseScoreAchieved = Math.round((currentInternalScore + ettRes.scoreAchieved) * 100) / 100;

  // Calculate weight of declared components
  let declaredWeight = attendanceWeight + (scheme.caWeightageTotal || 25);
  if (mttRes.evaluated.some((e) => e.item.status === 'declared' || e.item.score !== undefined)) {
    declaredWeight += scheme.mttWeightageTotal || 20;
  }
  if (ettRes.evaluated.some((e) => e.item.status === 'declared' || e.item.score !== undefined)) {
    declaredWeight += scheme.ettWeightageTotal || 50;
  }

  // Projected overall percentage
  const projectedPercentage = declaredWeight > 0
    ? Math.min(100, Math.round((totalCourseScoreAchieved / declaredWeight) * 10000) / 100)
    : 100;

  const projectedGrade = getGradeForPercentage(projectedPercentage, boundaries);

  return {
    courseId: course.id,
    effectiveAttendancePct: attendanceRes.effectivePct,
    rawAttendancePct: attendanceRes.rawPct,
    attendanceMarksAwarded: marksRes.marksAwarded,
    attendanceMaxMarks: marksRes.maxMarks,
    caEvaluatedItems: caRes.evaluated,
    caScoreAchieved: caRes.totalWeightedScore,
    caWeightageTotal: scheme.caWeightageTotal || 25,
    mttEvaluatedItems: mttRes.evaluated,
    mttScoreAchieved: mttRes.scoreAchieved,
    mttWeightageTotal: scheme.mttWeightageTotal || 20,
    ettEvaluatedItems: ettRes.evaluated,
    ettScoreAchieved: ettRes.scoreAchieved,
    ettWeightageTotal: scheme.ettWeightageTotal || 50,
    currentInternalScorePct: Math.round(currentInternalScorePct * 100) / 100,
    isEligibleForFinals,
    totalCourseScoreAchieved,
    maxScoreDeclaredSoFar: declaredWeight,
    projectedPercentage,
    projectedGrade,
    gradeStatus: declaredWeight >= 100 ? 'declared' : 'projected',
  };
}

/**
 * Reverse Target Marks Calculator ("What-If" Exam Marks Predictor):
 * Computes the exact score needed on remaining exam papers (e.g. End-Terms)
 * to secure a target letter grade (e.g. 'O', 'A+', 'A').
 */
export function calculateReverseTargetMarks(
  summary: CourseGradeSummary,
  targetGradeLetter: string,
  targetExamItem?: AssessmentItem,
  policy: UserAttendancePolicy = DEFAULT_ATTENDANCE_POLICY
): ReverseTargetCalcResult {
  const boundaries = getGradeBoundariesForPolicy(policy);
  const targetBoundary = boundaries.find((b) => b.letter.toUpperCase() === targetGradeLetter.toUpperCase()) || boundaries[0];

  const targetMinPct = targetBoundary.minPercentage;

  // Locked internal score = CAs achieved + MTT achieved + Attendance achieved
  const lockedInternalScore = summary.caScoreAchieved + summary.mttScoreAchieved + summary.attendanceMarksAwarded;

  // Remaining weight is usually ETT weightage
  const remainingWeight = summary.ettWeightageTotal || 50;
  const rawMax = targetExamItem ? targetExamItem.rawMaxMarks : 100;

  // Target overall points needed = targetMinPct
  const scoreNeededFromRemaining = Math.max(0, targetMinPct - lockedInternalScore);
  const targetRemainingScorePct = remainingWeight > 0 ? (scoreNeededFromRemaining / remainingWeight) * 100 : 0;
  const targetScoreNeeded = Math.round(((targetRemainingScorePct / 100) * rawMax) * 10) / 10;

  const isAchievable = targetRemainingScorePct <= 100;

  let notes = '';
  if (!isAchievable) {
    notes = `Mathematically unachievable for ${targetBoundary.letter} grade (requires > 100% on remaining papers).`;
  } else if (targetScoreNeeded <= 0) {
    notes = `Already secured! You have enough internal marks locked in to achieve ${targetBoundary.letter} grade.`;
  } else {
    notes = `Need ${targetScoreNeeded} / ${rawMax} (${targetRemainingScorePct.toFixed(1)}%) in upcoming papers.`;
  }

  return {
    targetGrade: targetBoundary,
    targetCoursePct: targetMinPct,
    currentLockedScore: Math.round(lockedInternalScore * 100) / 100,
    remainingWeightage: remainingWeight,
    targetRemainingScoreNeeded: Math.max(0, targetScoreNeeded),
    targetRemainingScorePct: Math.round(targetRemainingScorePct * 100) / 100,
    isAchievable,
    notes,
  };
}

/**
 * Checks the Internal Passing Guard threshold to verify eligibility for End-Term exams.
 */
export function checkInternalPassingGuard(
  summary: CourseGradeSummary,
  policy: UserAttendancePolicy = DEFAULT_ATTENDANCE_POLICY
): InternalPassingGuardResult {
  const required = policy.internalEligibilityThresholdPct ?? 40;
  const current = summary.currentInternalScorePct;
  const isEligible = current >= required;
  const shortfallPct = isEligible ? 0 : Math.round((required - current) * 100) / 100;

  return {
    isEligible,
    currentInternalsPct: current,
    requiredThresholdPct: required,
    shortfallPct,
    warningMessage: isEligible
      ? undefined
      : `Internal Assessment Alert: Current internal score is ${current.toFixed(1)}% (minimum ${required}% required to sit for End-Term exams). Shortfall of ${shortfallPct.toFixed(1)}%.`,
  };
}

/**
 * Calculates credit-weighted SGPA across all courses in a semester.
 */
export function calculateSemesterSgpa(
  courses: Course[],
  gradeSummaries: Record<string, CourseGradeSummary>
): { sgpa: number; totalCredits: number; earnedCredits: number } {
  let totalQualityPoints = 0;
  let totalCredits = 0;
  let earnedCredits = 0;

  courses.forEach((c) => {
    const credits = Math.max(1, c.credits || 3);
    totalCredits += credits;

    const summary = gradeSummaries[c.id];
    if (summary) {
      const gp = summary.projectedGrade.gradePoint;
      totalQualityPoints += credits * gp;
      if (gp > 0) {
        earnedCredits += credits;
      }
    }
  });

  const sgpa = totalCredits > 0 ? Math.round((totalQualityPoints / totalCredits) * 100) / 100 : 0;

  return {
    sgpa,
    totalCredits,
    earnedCredits,
  };
}

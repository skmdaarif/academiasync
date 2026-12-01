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
  EvaluationRuleType,
  CaWeightMode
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
  bestCount: number = 2,
  caWeightageTotal: number = 25,
  weightMode: CaWeightMode = 'equal'
): { evaluated: EvaluatedComponent[]; totalWeightedScore: number; activeWeightTotal: number; allocatedWeightTotal: number } {
  const caItems = items.filter((i) => i.category === 'continuous');
  if (caItems.length === 0) {
    return { evaluated: [], totalWeightedScore: 0, activeWeightTotal: 0, allocatedWeightTotal: 0 };
  }

  // Pre-calculate percentage score and base weight for each item
  const mapped = caItems.map((item) => {
    const rawMax = Math.max(1, item.rawMaxMarks || 100);
    const score = item.score !== undefined && item.score !== null ? Math.max(0, item.score) : 0;
    const scorePercentage = (score / rawMax) * 100;
    const rawWeight = Math.max(0, item.weightagePercent ?? 0);
    return {
      item,
      scorePercentage,
      rawWeight,
      isCompulsory: !!item.isCompulsory,
    };
  });

  const allocatedWeightTotal = Math.round(mapped.reduce((sum, m) => sum + m.rawWeight, 0) * 100) / 100;

  type SelectedItem = (typeof mapped)[number] & { isCounted: boolean; dropReason?: string };
  const selected: SelectedItem[] = [];

  if (rule === 'all_mandatory' || rule === 'weighted_custom' || mapped.length <= bestCount) {
    // Mode 1: All mandatory
    mapped.forEach((m) => {
      selected.push({ ...m, isCounted: true });
    });
  } else if (rule === 'hybrid_conditional') {
    // Mode 3: Compulsory items locked in + Best K of remaining
    const compulsory = mapped.filter((m) => m.isCompulsory);
    const nonCompulsory = mapped.filter((m) => !m.isCompulsory);

    compulsory.forEach((m) => {
      selected.push({ ...m, isCounted: true });
    });

    const sortedRemaining = [...nonCompulsory].sort(
      (a, b) => (b.scorePercentage - a.scorePercentage) || (b.rawWeight - a.rawWeight)
    );
    const remainingSlots = Math.max(1, bestCount - compulsory.length);

    sortedRemaining.forEach((m, idx) => {
      const isCounted = idx < remainingSlots;
      selected.push({
        ...m,
        isCounted,
        dropReason: isCounted ? undefined : 'Excluded by Best of Remaining rule',
      });
    });
  } else {
    // Mode 2: Standard Best N of M
    const sorted = [...mapped].sort(
      (a, b) => (b.scorePercentage - a.scorePercentage) || (b.rawWeight - a.rawWeight)
    );
    sorted.forEach((m, idx) => {
      const isCounted = idx < bestCount;
      selected.push({
        ...m,
        isCounted,
        dropReason: isCounted ? undefined : `Excluded by Best ${bestCount} of ${mapped.length} rule`,
      });
    });
  }

  // Assign effective weights according to equal vs custom distribution
  const counted = selected.filter((s) => s.isCounted);
  const hasDropped = selected.some((s) => !s.isCounted);
  const countedRawSum = counted.reduce((sum, s) => sum + s.rawWeight, 0);

  let rawTotalWeightedScore = 0;
  let rawActiveWeightTotal = 0;

  const evaluated: EvaluatedComponent[] = selected.map((s) => {
    let effectiveWeight = 0;
    if (s.isCounted) {
      if (weightMode === 'equal') {
        effectiveWeight = counted.length > 0 ? caWeightageTotal / counted.length : 0;
      } else if (hasDropped && countedRawSum > 0 && caWeightageTotal > 0) {
        // When Best-N / Hybrid drops a CA under custom weights, scale kept weights to fill caWeightageTotal
        effectiveWeight = s.rawWeight * (caWeightageTotal / countedRawSum);
      } else {
        effectiveWeight = s.rawWeight;
      }
    }

    const weightedScore = s.isCounted ? (s.scorePercentage / 100) * effectiveWeight : 0;
    if (s.isCounted) {
      rawTotalWeightedScore += weightedScore;
      rawActiveWeightTotal += effectiveWeight;
    }

    return {
      item: { ...s.item, isDropped: !s.isCounted },
      scorePercentage: s.scorePercentage,
      effectiveWeightage: Math.round(effectiveWeight * 100) / 100,
      weightedScoreAchieved: Math.round(weightedScore * 100) / 100,
      isCounted: s.isCounted,
      dropReason: s.dropReason,
    };
  });

  return {
    evaluated,
    totalWeightedScore: Math.round(rawTotalWeightedScore * 100) / 100,
    activeWeightTotal: Math.round(rawActiveWeightTotal * 100) / 100,
    allocatedWeightTotal,
  };
}

/**
 * Generic evaluator for exam components (Mid-Terms or End-Terms), handling Theory and Practical splits.
 */
function evaluateExamGroup(
  items: AssessmentItem[],
  category: 'mid' | 'end',
  totalCategoryWeight: number,
  weightMode: CaWeightMode = 'equal'
): {
  evaluated: EvaluatedComponent[];
  scoreAchieved: number;
  allocatedWeightTotal: number;
  scoredWeightTotal: number;
} {
  const group = items.filter((i) => i.category === category);
  if (group.length === 0) {
    return { evaluated: [], scoreAchieved: 0, allocatedWeightTotal: 0, scoredWeightTotal: 0 };
  }

  let scoreAchieved = 0;
  let allocatedWeightTotal = 0;
  let scoredWeightTotal = 0;

  const evaluated: EvaluatedComponent[] = group.map((item) => {
    const rawMax = Math.max(1, item.rawMaxMarks || 100);
    const hasScore = item.score !== undefined && item.score !== null;
    const score = hasScore ? Math.max(0, item.score!) : 0;
    const scorePercentage = (score / rawMax) * 100;
    const rawWeight = Math.max(0, item.weightagePercent ?? 0);
    allocatedWeightTotal += rawWeight;

    const effectiveWeight =
      weightMode === 'equal'
        ? totalCategoryWeight / Math.max(1, group.length)
        : rawWeight;

    const weightedScoreAchieved = hasScore ? (scorePercentage / 100) * effectiveWeight : 0;
    scoreAchieved += weightedScoreAchieved;
    if (hasScore) {
      scoredWeightTotal += effectiveWeight;
    }

    return {
      item,
      scorePercentage: Math.round(scorePercentage * 100) / 100,
      effectiveWeightage: Math.round(effectiveWeight * 100) / 100,
      weightedScoreAchieved: Math.round(weightedScoreAchieved * 100) / 100,
      isCounted: true,
    };
  });

  return {
    evaluated,
    scoreAchieved: Math.round(scoreAchieved * 100) / 100,
    allocatedWeightTotal: Math.round(allocatedWeightTotal * 100) / 100,
    scoredWeightTotal: Math.round(scoredWeightTotal * 100) / 100,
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
  
  const caWeightTotal = scheme.caWeightageTotal ?? 25;
  const caWeightMode: CaWeightMode = scheme.caWeightMode || 'equal';
  const mttWeightTotal = scheme.mttWeightageTotal ?? 20;
  const mttWeightMode: CaWeightMode = scheme.mttWeightMode || 'equal';
  const ettWeightTotal = scheme.ettWeightageTotal ?? 50;
  const ettWeightMode: CaWeightMode = scheme.ettWeightMode || 'equal';

  // Normalized attendance score to match attendanceWeightageTotal
  const attendanceWeight = scheme.attendanceWeightageTotal ?? 5;
  const attendanceScoreAchieved = marksRes.maxMarks > 0
    ? (marksRes.marksAwarded / marksRes.maxMarks) * attendanceWeight
    : 0;

  // 2. Continuous Assessments (CAs)
  const caRes = evaluateContinuousAssessments(
    items,
    scheme.caEvaluationRule,
    scheme.caBestCount || 2,
    caWeightTotal,
    caWeightMode
  );

  // 3. Mid-Terms (MTTs) - Theory / Practical
  const mttRes = evaluateExamGroup(items, 'mid', mttWeightTotal, mttWeightMode);

  // 4. End-Terms (ETTs) - Theory / Practical
  const ettRes = evaluateExamGroup(items, 'end', ettWeightTotal, ettWeightMode);

  // 5. Internals Evaluation (CAs + MTT + Attendance)
  const totalInternalWeight = caWeightTotal + mttWeightTotal + attendanceWeight;
  const currentInternalScore = caRes.totalWeightedScore + mttRes.scoreAchieved + attendanceScoreAchieved;
  const currentInternalScorePct = totalInternalWeight > 0 ? (currentInternalScore / totalInternalWeight) * 100 : 100;

  const isEligibleForFinals = currentInternalScorePct >= (policy.internalEligibilityThresholdPct ?? 40);

  // 6. Overall Course Totals
  const totalCourseScoreAchieved = Math.round((currentInternalScore + ettRes.scoreAchieved) * 100) / 100;

  // Calculate weight of declared components (count only scored CAs, MTTs, and ETTs so upcoming papers don't deflate projection)
  const scoredCaWeight = caRes.evaluated.reduce((sum, comp) => {
    if (!comp.isCounted) return sum;
    const hasScore = comp.item.score !== undefined && comp.item.score !== null;
    return hasScore ? sum + (comp.effectiveWeightage ?? comp.item.weightagePercent ?? 0) : sum;
  }, 0);

  let declaredWeight = attendanceWeight + scoredCaWeight + mttRes.scoredWeightTotal + ettRes.scoredWeightTotal;
  declaredWeight = Math.round(declaredWeight * 100) / 100;

  const ettRemainingWeightTotal = Math.max(
    0,
    Math.round((ettWeightTotal - ettRes.scoredWeightTotal) * 100) / 100
  );

  // Projected overall percentage
  const projectedPercentage = declaredWeight > 0
    ? Math.min(100, Math.round((totalCourseScoreAchieved / declaredWeight) * 10000) / 100)
    : 100;

  const projectedGrade = getGradeForPercentage(projectedPercentage, boundaries);

  return {
    courseId: course.id,
    effectiveAttendancePct: attendanceRes.effectivePct,
    rawAttendancePct: attendanceRes.rawPct,
    attendanceMarksAwarded: Math.round(attendanceScoreAchieved * 100) / 100,
    attendanceMaxMarks: attendanceWeight,
    caEvaluatedItems: caRes.evaluated,
    caScoreAchieved: caRes.totalWeightedScore,
    caWeightageTotal: caWeightTotal,
    caWeightMode,
    allocatedCaWeightTotal: caRes.allocatedWeightTotal,
    countedCaWeightTotal: caRes.activeWeightTotal,
    mttEvaluatedItems: mttRes.evaluated,
    mttScoreAchieved: mttRes.scoreAchieved,
    mttWeightageTotal: mttWeightTotal,
    mttWeightMode,
    allocatedMttWeightTotal: mttRes.allocatedWeightTotal,
    ettEvaluatedItems: ettRes.evaluated,
    ettScoreAchieved: ettRes.scoreAchieved,
    ettWeightageTotal: ettWeightTotal,
    ettWeightMode,
    allocatedEttWeightTotal: ettRes.allocatedWeightTotal,
    ettScoredWeightTotal: ettRes.scoredWeightTotal,
    ettRemainingWeightTotal,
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

  // Locked score = CAs achieved + MTT achieved + Attendance achieved + any already-scored ETT component (e.g. Practical)
  const lockedInternalScore =
    summary.caScoreAchieved +
    summary.mttScoreAchieved +
    summary.attendanceMarksAwarded +
    (summary.ettScoreAchieved || 0);

  // Remaining weight is ungraded ETT weightage (defaults to full ETT weight when none scored yet)
  const remainingWeight = summary.ettRemainingWeightTotal ?? (summary.ettWeightageTotal ?? 50);
  const rawMax = targetExamItem ? targetExamItem.rawMaxMarks : 100;

  // Target overall points needed = targetMinPct
  const scoreNeededFromRemaining = Math.max(0, targetMinPct - lockedInternalScore);
  const targetRemainingScorePct = remainingWeight > 0 ? (scoreNeededFromRemaining / remainingWeight) * 100 : 0;
  const targetScoreNeeded = Math.round(((targetRemainingScorePct / 100) * rawMax) * 10) / 10;

  const isAchievable = remainingWeight > 0 ? targetRemainingScorePct <= 100 : scoreNeededFromRemaining <= 0;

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

import { useState, useMemo } from 'react';
import {
  Course,
  StudentData,
  UserAccount,
  CourseAssessmentScheme,
  AssessmentItem,
  EvaluationRuleType,
  ExamComponentTag,
  DEFAULT_ATTENDANCE_POLICY
} from '../types';
import { THEMES } from '../styles/themes';
import {
  calculateCourseGradeSummary,
  calculateSemesterSgpa,
  calculateReverseTargetMarks,
  checkInternalPassingGuard,
  getGradeBoundariesForPolicy
} from '../utils/gradeCalculator';
import {
  GraduationCap,
  Award,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Trash2,
  Edit3,
  Sliders,
  Calendar,
  Layers,
  Sparkles,
  ChevronDown,
  ChevronUp,
  X,
  Target,
  FileText,
  ShieldAlert,
  Clock,
  Compass
} from 'lucide-react';

interface AcademicPerformanceHubProps {
  user: UserAccount;
  state: StudentData;
  onSaveAssessmentScheme: (scheme: CourseAssessmentScheme) => Promise<CourseAssessmentScheme | void>;
  onSaveAssessmentItem: (item: AssessmentItem) => Promise<AssessmentItem | void>;
  onDeleteAssessmentItem: (itemId: string) => Promise<void>;
  onOpenSettings?: () => void;
  onOpenVault?: () => void;
}

export function AcademicPerformanceHub({
  user,
  state,
  onSaveAssessmentScheme,
  onSaveAssessmentItem,
  onDeleteAssessmentItem,
  onOpenSettings,
  onOpenVault,
}: AcademicPerformanceHubProps) {
  const theme = THEMES[state.theme] || THEMES['dark-slate'];
  const policy = state.attendancePolicy || {
    ...DEFAULT_ATTENDANCE_POLICY,
    userId: user.id,
    gradingScale: user.gradingScale || '10-point',
    targetCgpa: user.targetCgpa || 8.5,
    debarmentFloor: user.collegeMinAttendance || 75,
  };

  const boundaries = useMemo(() => getGradeBoundariesForPolicy(policy), [policy]);

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    state.courses[0]?.id || ''
  );

  // Modal / Drawer state for adding or editing an assessment item
  const [editingItem, setEditingItem] = useState<Partial<AssessmentItem> | null>(null);
  const [isEditingScheme, setIsEditingScheme] = useState(false);
  const [schemeWeights, setSchemeWeights] = useState<{
    ca: number;
    mtt: number;
    ett: number;
    att: number;
    rule: EvaluationRuleType;
    bestCount: number;
  }>({
    ca: 25,
    mtt: 20,
    ett: 50,
    att: 5,
    rule: 'all_mandatory',
    bestCount: 2,
  });

  // What-If Simulator state
  const [simulatedTargetGrade, setSimulatedTargetGrade] = useState<string>(boundaries[0]?.letter || 'O');
  const [whatIfExamScore, setWhatIfExamScore] = useState<number | null>(null);

  // Compute Grade Summaries for all courses
  const courseSummaries = useMemo(() => {
    const map: Record<string, ReturnType<typeof calculateCourseGradeSummary>> = {};

    state.courses.forEach((course) => {
      // Find or synthesize scheme
      const existingScheme = state.assessmentSchemes?.find((s) => s.courseId === course.id);
      const scheme: CourseAssessmentScheme = existingScheme || {
        id: `synth_sch_${course.id}`,
        courseId: course.id,
        userId: user.id,
        caEvaluationRule: 'all_mandatory',
        caBestCount: 2,
        caWeightageTotal: 25,
        mttWeightageTotal: 20,
        ettWeightageTotal: 50,
        attendanceWeightageTotal: 5,
        semesterNumber: course.semesterNumber || 1,
      };

      const courseItems = (state.assessments || []).filter((a) => a.courseId === course.id);
      map[course.id] = calculateCourseGradeSummary(course, scheme, courseItems, policy);
    });

    return map;
  }, [state.courses, state.assessmentSchemes, state.assessments, policy, user.id]);

  // Semester SGPA & Credit Stats
  const semesterStats = useMemo(() => {
    return calculateSemesterSgpa(state.courses, courseSummaries);
  }, [state.courses, courseSummaries]);

  const activeCourse = state.courses.find((c) => c.id === selectedCourseId) || state.courses[0];
  const activeSummary = activeCourse ? courseSummaries[activeCourse.id] : null;
  const activeScheme = state.assessmentSchemes?.find((s) => s.courseId === activeCourse?.id);
  const activeAssessments = (state.assessments || []).filter((a) => a.courseId === activeCourse?.id);

  // Check Internal Passing Guard across all courses
  const debarredInternalsCourses = useMemo(() => {
    return state.courses.filter((c) => {
      const summary = courseSummaries[c.id];
      return summary && !summary.isEligibleForFinals;
    });
  }, [state.courses, courseSummaries]);

  // Open Scheme Editor
  const handleOpenSchemeEditor = () => {
    if (!activeCourse) return;
    setSchemeWeights({
      ca: activeScheme?.caWeightageTotal ?? 25,
      mtt: activeScheme?.mttWeightageTotal ?? 20,
      ett: activeScheme?.ettWeightageTotal ?? 50,
      att: activeScheme?.attendanceWeightageTotal ?? 5,
      rule: activeScheme?.caEvaluationRule || 'all_mandatory',
      bestCount: activeScheme?.caBestCount || 2,
    });
    setIsEditingScheme(true);
  };

  const handleSaveScheme = async () => {
    if (!activeCourse) return;
    await onSaveAssessmentScheme({
      id: activeScheme?.id || `sch_${Date.now()}`,
      userId: user.id,
      courseId: activeCourse.id,
      caEvaluationRule: schemeWeights.rule,
      caBestCount: schemeWeights.bestCount,
      caWeightageTotal: Number(schemeWeights.ca),
      mttWeightageTotal: Number(schemeWeights.mtt),
      ettWeightageTotal: Number(schemeWeights.ett),
      attendanceWeightageTotal: Number(schemeWeights.att),
      semesterNumber: activeCourse.semesterNumber || 1,
    });
    setIsEditingScheme(false);
  };

  const handleSaveAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCourse || !editingItem) return;

    await onSaveAssessmentItem({
      id: editingItem.id || `as_${Date.now()}`,
      userId: user.id,
      courseId: activeCourse.id,
      schemeId: activeScheme?.id,
      category: editingItem.category || 'continuous',
      customTitle: (editingItem.customTitle || 'Assessment').trim(),
      componentTag: editingItem.componentTag || 'general',
      rawMaxMarks: Number(editingItem.rawMaxMarks) || 30,
      score: editingItem.score !== undefined && editingItem.score !== null ? Number(editingItem.score) : undefined,
      weightagePercent: editingItem.weightagePercent !== undefined ? Number(editingItem.weightagePercent) : undefined,
      isCompulsory: Boolean(editingItem.isCompulsory),
      examDate: editingItem.examDate || undefined,
      startTime: editingItem.startTime || undefined,
      endTime: editingItem.endTime || undefined,
      roomOrLab: editingItem.roomOrLab || undefined,
      seatNumber: editingItem.seatNumber || undefined,
      status: editingItem.status || 'upcoming',
      semesterNumber: activeCourse.semesterNumber || 1,
    });

    setEditingItem(null);
  };

  // Reverse Target Calculator for active course
  const reverseCalc = useMemo(() => {
    if (!activeSummary) return null;
    return calculateReverseTargetMarks(activeSummary, simulatedTargetGrade, undefined, policy);
  }, [activeSummary, simulatedTargetGrade, policy]);

  // Internal Passing Guard for active course
  const passingGuard = useMemo(() => {
    if (!activeSummary) return null;
    return checkInternalPassingGuard(activeSummary, policy);
  }, [activeSummary, policy]);

  if (state.courses.length === 0) {
    return (
      <div
        className="rounded-3xl p-10 text-center border shadow-xl"
        style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
      >
        <GraduationCap className="w-12 h-12 text-cyan-400 mx-auto mb-3 opacity-80" />
        <h3 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
          No Registered Courses Found
        </h3>
        <p className="text-xs sm:text-sm max-w-sm mx-auto mt-1" style={{ color: theme.textSecondary }}>
          Add courses to your timetable to track semester marks, configure CAs and MTTs, and unlock the Reverse Target Calculator.
        </p>
      </div>
    );
  }

  const targetCgpaVal = policy.targetCgpa ?? (policy.gradingScale === '4-point' ? 3.7 : 8.5);
  const isCgpaOnTrack = semesterStats.sgpa >= targetCgpaVal;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">

      {/* 1. TOP STATS BAR: CGPA, SGPA & INTERNAL PASSING GUARD */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">

        {/* Projected SGPA Card */}
        <div 
          className="p-5 rounded-3xl border shadow-lg relative overflow-hidden"
          style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-400 mb-2">
            <span className="flex items-center gap-1.5 text-indigo-400">
              <TrendingUp className="w-4 h-4" />
              Projected SGPA
            </span>
            <span className="font-mono text-[10px] bg-indigo-500/10 px-2 py-0.5 rounded-full border border-indigo-500/20 text-indigo-300">
              {policy.gradingScale === '4-point' ? '4.00 Max' : '10.00 Max'}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl sm:text-4xl font-extrabold font-mono tracking-tight" style={{ color: theme.textPrimary }}>
              {semesterStats.sgpa.toFixed(2)}
            </span>
            <span className="text-xs font-medium text-slate-400">
              / {policy.gradingScale === '4-point' ? '4.00' : '10.00'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 flex items-center gap-1">
            Weighted across <strong className="text-slate-200">{semesterStats.totalCredits} credits</strong> ({state.courses.length} courses)
          </p>
        </div>

        {/* Target CGPA Goal Card */}
        <div 
          className="p-5 rounded-3xl border shadow-lg relative overflow-hidden"
          style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-400 mb-2">
            <span className="flex items-center gap-1.5 text-cyan-400">
              <Target className="w-4 h-4" />
              Student Goal
            </span>
            <button
              onClick={onOpenSettings}
              className="text-[10px] text-cyan-400 hover:text-cyan-300 underline font-medium"
            >
              Adjust Goal
            </button>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl sm:text-4xl font-extrabold font-mono tracking-tight text-cyan-300">
              {targetCgpaVal.toFixed(2)}
            </span>
            <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
              isCgpaOnTrack
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
            }`}>
              {isCgpaOnTrack ? '✓ On Track' : `${(targetCgpaVal - semesterStats.sgpa).toFixed(2)} shortfall`}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            {isCgpaOnTrack ? 'Current projections meet your semester target.' : 'Focus on upcoming papers to close the gap.'}
          </p>
        </div>

        {/* Credits Earned Card */}
        <div 
          className="p-5 rounded-3xl border shadow-lg relative overflow-hidden"
          style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-400 mb-2">
            <span className="flex items-center gap-1.5 text-amber-400">
              <Award className="w-4 h-4" />
              Registered Credits
            </span>
            {onOpenVault && (
              <button onClick={onOpenVault} className="text-[10px] text-amber-400 hover:underline">
                Vault →
              </button>
            )}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl sm:text-4xl font-extrabold font-mono tracking-tight" style={{ color: theme.textPrimary }}>
              {semesterStats.earnedCredits}
            </span>
            <span className="text-xs font-medium text-slate-400">
              / {semesterStats.totalCredits} Cr
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            Academic load for active semester
          </p>
        </div>

        {/* Internal Passing Guard Safety Card */}
        <div 
          className={`p-5 rounded-3xl border shadow-lg relative overflow-hidden ${
            debarredInternalsCourses.length > 0
              ? 'bg-rose-950/30 border-rose-500/30'
              : 'bg-emerald-950/20 border-emerald-500/20'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold mb-2">
            <span className={`flex items-center gap-1.5 ${debarredInternalsCourses.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              <ShieldAlert className="w-4 h-4" />
              Passing Guard
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              Floor: {policy.internalEligibilityThresholdPct}%
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className={`text-2xl sm:text-3xl font-extrabold tracking-tight ${
              debarredInternalsCourses.length > 0 ? 'text-rose-300' : 'text-emerald-300'
            }`}>
              {debarredInternalsCourses.length > 0 ? `${debarredInternalsCourses.length} Danger` : 'All Safe'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2">
            {debarredInternalsCourses.length > 0
              ? `Internal scores below ${policy.internalEligibilityThresholdPct}% in ${debarredInternalsCourses.map((c) => c.code).join(', ')}.`
              : 'All registered courses meet the minimum internal eligibility threshold.'}
          </p>
        </div>
      </div>

      {/* 2. COURSE SELECTOR TABS */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-thin">
        {state.courses.map((course) => {
          const summary = courseSummaries[course.id];
          const isSelected = course.id === activeCourse?.id;

          return (
            <button
              key={course.id}
              onClick={() => {
                setSelectedCourseId(course.id);
                setWhatIfExamScore(null);
              }}
              className={`px-4 py-2.5 rounded-2xl text-xs font-bold border transition-all flex items-center gap-2 shrink-0 ${
                isSelected
                  ? 'bg-white/10 text-white shadow-md border-white/20'
                  : 'bg-white/5 text-slate-400 hover:text-white border-white/5'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: course.color }} />
              <span className="font-mono">{course.code}</span>
              {summary && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono font-bold ${
                  summary.projectedGrade.gradePoint >= 8 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                }`}>
                  {summary.projectedGrade.letter}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 3. ACTIVE COURSE DETAILED COCKPIT */}
      {activeCourse && activeSummary && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

          {/* LEFT 7 COLS: ASSESSMENTS, MARKS & SCHEME BREAKDOWN */}
          <div className="lg:col-span-7 space-y-6">

            {/* Course Summary Card */}
            <div 
              className="p-6 rounded-3xl border shadow-xl relative overflow-hidden"
              style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-lg text-xs font-mono font-bold text-white shadow-sm" style={{ backgroundColor: activeCourse.color }}>
                      {activeCourse.code}
                    </span>
                    <span className="text-xs text-slate-400 font-mono">
                      {activeCourse.credits || 3} Credits
                    </span>
                  </div>
                  <h2 className="text-xl font-bold mt-1" style={{ color: theme.textPrimary }}>
                    {activeCourse.name}
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleOpenSchemeEditor}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-white/5 border border-white/10 transition-colors flex items-center gap-1.5"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    Configure Weights & Rules
                  </button>
                </div>
              </div>

              {/* Progress Bar & Projected Grade */}
              <div className="p-4 rounded-2xl bg-black/30 border border-white/5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400 font-medium">Projected Course Score:</span>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-xl font-extrabold font-mono text-white">
                      {activeSummary.totalCourseScoreAchieved.toFixed(1)}
                    </span>
                    <span className="text-xs text-slate-400 font-mono">/ 100%</span>
                    <span className="text-sm font-extrabold px-2 py-0.5 rounded-lg bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 ml-2">
                      {activeSummary.projectedGrade.letter} Grade ({activeSummary.projectedGrade.gradePoint} GP)
                    </span>
                  </div>
                </div>

                <div className="w-full bg-white/10 rounded-full h-2.5 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.min(100, activeSummary.totalCourseScoreAchieved)}%`,
                      backgroundColor: activeCourse.color,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                  <span>Declared Weight: {activeSummary.maxScoreDeclaredSoFar}%</span>
                  <span>Internal Score: {activeSummary.currentInternalScorePct.toFixed(1)}%</span>
                </div>
              </div>

              {/* Evaluation Rule Banner */}
              <div className="mt-3 p-3 rounded-2xl bg-white/5 border border-white/5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-semibold text-slate-300">Continuous Assessment Rule: </span>
                  <span className="text-indigo-400 font-bold uppercase">
                    {activeScheme?.caEvaluationRule === 'best_n_of_m'
                      ? `Best ${activeScheme?.caBestCount || 2} CAs Counted`
                      : activeScheme?.caEvaluationRule === 'hybrid_conditional'
                      ? `Hybrid Conditional (Compulsory + Best of Remaining)`
                      : 'All CAs Mandatory'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  CAs: {activeSummary.caWeightageTotal}% | MTT: {activeSummary.mttWeightageTotal}% | Att: {activeSummary.attendanceMaxMarks} Marks | ETT: {activeSummary.ettWeightageTotal}%
                </div>
              </div>
            </div>

            {/* Continuous Assessments (CAs / Assignments / Projects) */}
            <div 
              className="p-6 rounded-3xl border shadow-xl relative"
              style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-400" />
                    Continuous Assessments ({activeSummary.caWeightageTotal}% Weight)
                  </h3>
                  <p className="text-xs text-slate-400">
                    User-labeled quizzes, term projects, assignments, and presentations.
                  </p>
                </div>
                <button
                  onClick={() => setEditingItem({ category: 'continuous', customTitle: `CA ${activeSummary.caEvaluatedItems.length + 1}`, rawMaxMarks: 30, weightagePercent: 12.5 })}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Assessment
                </button>
              </div>

              {activeSummary.caEvaluatedItems.length === 0 ? (
                <div className="p-6 rounded-2xl bg-white/5 border border-white/5 text-center text-xs text-slate-400">
                  No continuous assessments recorded yet. Click "Add Assessment" to record CA 1, quizzes, or term projects.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeSummary.caEvaluatedItems.map((comp) => (
                    <div
                      key={comp.item.id}
                      className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between ${
                        comp.isCounted
                          ? 'bg-black/30 border-white/10'
                          : 'bg-white/[0.02] border-white/5 opacity-60'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs ${
                          comp.isCounted ? 'bg-indigo-500/20 text-indigo-300' : 'bg-slate-800 text-slate-400'
                        }`}>
                          {comp.item.isCompulsory ? '★' : 'CA'}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-white">
                              {comp.item.customTitle}
                            </span>
                            {comp.item.isCompulsory && (
                              <span className="text-[10px] font-semibold text-amber-300 bg-amber-500/10 px-1.5 py-0.2 rounded border border-amber-500/20">
                                Compulsory
                              </span>
                            )}
                            <span className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${
                              comp.isCounted
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-rose-500/15 text-rose-300'
                            }`}>
                              {comp.isCounted ? 'Counted' : (comp.dropReason || 'Dropped')}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {comp.item.examDate ? `Conducted on ${comp.item.examDate}` : 'Continuous Assessment'} • Max: {comp.item.rawMaxMarks}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="text-sm font-bold font-mono text-white">
                            {comp.item.score !== undefined ? `${comp.item.score} / ${comp.item.rawMaxMarks}` : 'Pending'}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {comp.scorePercentage.toFixed(1)}% ({comp.weightedScoreAchieved.toFixed(1)}% wt)
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setEditingItem(comp.item)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white bg-white/5 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onDeleteAssessmentItem(comp.item.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 bg-white/5 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Mid-Term & End-Term Exams Section */}
            <div 
              className="p-6 rounded-3xl border shadow-xl relative"
              style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-cyan-400" />
                    Examinations: Theory & Practical Splits
                  </h3>
                  <p className="text-xs text-slate-400">
                    Supports integrated courses with distinct Theory papers and Practical lab vivas.
                  </p>
                </div>
                <button
                  onClick={() => setEditingItem({ category: 'mid', customTitle: 'Mid-Term Theory', rawMaxMarks: 50, componentTag: 'theory' })}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-cyan-600 hover:bg-cyan-500 transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Exam Component
                </button>
              </div>

              {activeSummary.mttEvaluatedItems.length === 0 && activeSummary.ettEvaluatedItems.length === 0 ? (
                <div className="p-6 rounded-2xl bg-white/5 border border-white/5 text-center text-xs text-slate-400">
                  No MTT or ETT examination components added yet. Click above to add Theory or Practical slots with seating & room info.
                </div>
              ) : (
                <div className="space-y-2">
                  {[...activeSummary.mttEvaluatedItems, ...activeSummary.ettEvaluatedItems].map((comp) => (
                    <div
                      key={comp.item.id}
                      className="p-3.5 rounded-2xl bg-black/30 border border-white/10 flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center font-bold text-xs uppercase">
                          {comp.item.category === 'mid' ? 'MTT' : 'ETT'}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-white">
                              {comp.item.customTitle}
                            </span>
                            <span className="text-[10px] font-semibold text-cyan-300 bg-cyan-500/10 px-2 py-0.2 rounded-full border border-cyan-500/20 uppercase">
                              {comp.item.componentTag}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {comp.item.examDate ? `${comp.item.examDate}` : 'Date unassigned'}
                            {comp.item.roomOrLab && ` • Room: ${comp.item.roomOrLab}`}
                            {comp.item.seatNumber && ` • Seat: ${comp.item.seatNumber}`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="text-sm font-bold font-mono text-white">
                            {comp.item.score !== undefined ? `${comp.item.score} / ${comp.item.rawMaxMarks}` : 'Upcoming'}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {comp.item.score !== undefined ? `${comp.scorePercentage.toFixed(1)}%` : `Weight: ${comp.item.weightagePercent ?? (comp.item.category === 'mid' ? activeSummary.mttWeightageTotal : activeSummary.ettWeightageTotal)}%`}
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setEditingItem(comp.item)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white bg-white/5 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onDeleteAssessmentItem(comp.item.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 bg-white/5 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>

          {/* RIGHT 5 COLS: REVERSE TARGET CALCULATOR & LIVE WHAT-IF SIMULATOR */}
          <div className="lg:col-span-5 space-y-6">

            {/* COPILOT CARD: REVERSE TARGET CALCULATOR */}
            <div 
              className="p-6 rounded-3xl border shadow-xl relative overflow-hidden bg-gradient-to-br from-indigo-950/40 via-purple-950/20 to-slate-900/60"
              style={{ borderColor: theme.cardBorder }}
            >
              <div className="flex items-center gap-2.5 mb-3">
                <div className="w-9 h-9 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shadow-sm">
                  <Compass className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">
                    Intelligent Copilot
                  </span>
                  <h3 className="text-base font-bold text-white">
                    Reverse Target Marks Calculator
                  </h3>
                </div>
              </div>

              <p className="text-xs text-slate-300 mb-4 leading-relaxed">
                Works backwards from your target grade and calculates the exact score you need in remaining examinations.
              </p>

              {/* Target Grade Selector */}
              <div className="space-y-1.5 mb-4">
                <label className="text-[11px] font-semibold text-slate-300">
                  Select Target Letter Grade:
                </label>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                  {boundaries.map((b) => (
                    <button
                      key={b.letter}
                      type="button"
                      onClick={() => setSimulatedTargetGrade(b.letter)}
                      className={`py-1.5 rounded-xl text-xs font-bold border transition-all text-center ${
                        simulatedTargetGrade === b.letter
                          ? 'bg-indigo-500 text-white border-indigo-400 shadow-md scale-105'
                          : 'bg-white/5 text-slate-400 border-white/5 hover:text-white'
                      }`}
                    >
                      {b.letter}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reverse Calculation Result Card */}
              {reverseCalc && (
                <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-semibold">Locked Internal Score:</span>
                    <span className="font-mono font-bold text-white">
                      {reverseCalc.currentLockedScore} pts ({activeSummary.currentInternalScorePct.toFixed(1)}%)
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-semibold">Remaining Exam Weight:</span>
                    <span className="font-mono text-cyan-300 font-bold">{reverseCalc.remainingWeightage}% of Total</span>
                  </div>

                  <div className="pt-2 border-t border-white/10">
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs font-bold text-slate-200">Required Score in ETT:</span>
                      <span className={`text-xl font-extrabold font-mono ${
                        reverseCalc.isAchievable ? 'text-emerald-300' : 'text-rose-400'
                      }`}>
                        {reverseCalc.targetRemainingScoreNeeded} / 100
                      </span>
                    </div>
                    <div className="text-right text-[11px] font-mono text-slate-400">
                      ({reverseCalc.targetRemainingScorePct.toFixed(1)}% required on paper)
                    </div>
                  </div>

                  <div className={`p-2 rounded-xl text-xs font-medium border ${
                    reverseCalc.isAchievable
                      ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
                  }`}>
                    {reverseCalc.notes}
                  </div>
                </div>
              )}

              {/* Interactive What-If Slider */}
              <div className="mt-4 pt-4 border-t border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                  <span className="flex items-center gap-1.5 text-indigo-300">
                    <Sliders className="w-3.5 h-3.5" />
                    Interactive "What-If" Exam Slider:
                  </span>
                  <span className="font-mono text-white">
                    {whatIfExamScore !== null ? `${whatIfExamScore} Marks` : 'Drag to test'}
                  </span>
                </div>

                <input
                  type="range"
                  min="0"
                  max="100"
                  value={whatIfExamScore !== null ? whatIfExamScore : (reverseCalc?.targetRemainingScoreNeeded || 60)}
                  onChange={(e) => setWhatIfExamScore(parseInt(e.target.value, 10))}
                  className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-indigo-400"
                />

                {whatIfExamScore !== null && (
                  <div className="p-3 rounded-xl bg-white/5 border border-white/5 text-xs space-y-1">
                    {(() => {
                      const ettWeight = activeSummary.ettWeightageTotal || 50;
                      const ettContr = (whatIfExamScore / 100) * ettWeight;
                      const totalSim = activeSummary.caScoreAchieved + activeSummary.mttScoreAchieved + activeSummary.attendanceMarksAwarded + ettContr;
                      const simBound = boundaries.find((b) => totalSim >= b.minPercentage) || boundaries[boundaries.length - 1];

                      return (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-300">Resulting Total Course Score:</span>
                          <span className="font-mono font-bold text-white">
                            {totalSim.toFixed(1)}% ➜ <span className="text-emerald-300 font-extrabold">{simBound.letter} Grade</span> ({simBound.gradePoint} GP)
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>

            {/* COPILOT CARD: INTERNAL PASSING GUARD */}
            {passingGuard && (
              <div 
                className={`p-6 rounded-3xl border shadow-xl relative ${
                  passingGuard.isEligible
                    ? 'bg-emerald-950/20 border-emerald-500/20'
                    : 'bg-rose-950/30 border-rose-500/30'
                }`}
              >
                <div className="flex items-center gap-2 mb-2">
                  <ShieldAlert className={`w-5 h-5 ${passingGuard.isEligible ? 'text-emerald-400' : 'text-rose-400'}`} />
                  <h4 className="text-sm font-bold text-white">
                    Internal Eligibility Guard (CIE Passing Floor)
                  </h4>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">
                  {passingGuard.isEligible ? (
                    <span className="text-emerald-300">
                      ✓ Safe! Your current internal assessments ({activeSummary.currentInternalScorePct.toFixed(1)}%) meet the mandatory {policy.internalEligibilityThresholdPct}% institutional floor to sit for final End-Term exams.
                    </span>
                  ) : (
                    <span className="text-rose-300">
                      ⚠️ Warning: Current internal score is {activeSummary.currentInternalScorePct.toFixed(1)}%. You need at least {policy.internalEligibilityThresholdPct}% to be permitted to sit for the final examination. Shortfall: {passingGuard.shortfallPct.toFixed(1)}%.
                    </span>
                  )}
                </p>
              </div>
            )}

            {/* ATTENDANCE CONTRIBUTION TIER CARD */}
            <div 
              className="p-6 rounded-3xl border shadow-xl relative"
              style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-amber-400" />
                  Live Attendance Marks Contribution
                </span>
                <span className="text-xs font-mono font-bold text-white bg-white/5 px-2 py-0.5 rounded-lg border border-white/10">
                  {activeSummary.attendanceMarksAwarded} / {activeSummary.attendanceMaxMarks} Marks
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Based on your current effective attendance of <strong className="text-white">{activeSummary.effectiveAttendancePct}%</strong>, you earn <strong className="text-amber-300">{activeSummary.attendanceMarksAwarded} marks</strong> feeding directly into your continuous assessment total.
              </p>
            </div>

          </div>
        </div>
      )}

      {/* 4. MODAL: CONFIGURE WEIGHTS & EVALUATION RULE */}
      {isEditingScheme && activeCourse && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div 
            className="w-full max-w-lg rounded-3xl p-6 border shadow-2xl relative"
            style={{ backgroundColor: theme.headerBg, borderColor: theme.cardBorder }}
          >
            <button
              onClick={() => setIsEditingScheme(false)}
              className="absolute right-4 top-4 p-2 rounded-xl text-slate-400 hover:text-white bg-white/5"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 mb-4">
              <Sliders className="w-5 h-5 text-indigo-400" />
              <h3 className="font-bold text-base text-white">
                Configure Assessment Scheme: {activeCourse.code}
              </h3>
            </div>

            <p className="text-xs text-slate-300 mb-4">
              Define the percentage weightage distribution for continuous assessments, mid-terms, attendance, and end-term exams.
            </p>

            <div className="space-y-4 mb-6">
              {/* Continuous Assessment Rule */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Continuous Assessment (CA) Selection Rule
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSchemeWeights({ ...schemeWeights, rule: 'all_mandatory' })}
                    className={`p-2.5 rounded-xl text-xs font-bold border transition-all text-left ${
                      schemeWeights.rule === 'all_mandatory'
                        ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40'
                        : 'bg-white/5 text-slate-400 border-white/5'
                    }`}
                  >
                    <div>All Mandatory</div>
                    <div className="text-[10px] opacity-70 font-normal">All CAs count</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSchemeWeights({ ...schemeWeights, rule: 'best_n_of_m' })}
                    className={`p-2.5 rounded-xl text-xs font-bold border transition-all text-left ${
                      schemeWeights.rule === 'best_n_of_m'
                        ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40'
                        : 'bg-white/5 text-slate-400 border-white/5'
                    }`}
                  >
                    <div>Best N of M</div>
                    <div className="text-[10px] opacity-70 font-normal">e.g. Best 2 of 3</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSchemeWeights({ ...schemeWeights, rule: 'hybrid_conditional' })}
                    className={`p-2.5 rounded-xl text-xs font-bold border transition-all text-left ${
                      schemeWeights.rule === 'hybrid_conditional'
                        ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40'
                        : 'bg-white/5 text-slate-400 border-white/5'
                    }`}
                  >
                    <div>Hybrid Rule</div>
                    <div className="text-[10px] opacity-70 font-normal">Compulsory + Best</div>
                  </button>
                </div>
              </div>

              {(schemeWeights.rule === 'best_n_of_m' || schemeWeights.rule === 'hybrid_conditional') && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    How many total continuous assessments are counted? (N)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={schemeWeights.bestCount}
                    onChange={(e) => setSchemeWeights({ ...schemeWeights, bestCount: parseInt(e.target.value, 10) || 2 })}
                    className="w-24 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-center font-bold text-xs focus:outline-none"
                  />
                </div>
              )}

              {/* Weight Distribution Grid */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">
                  Course Weightage Percentages (Must sum to 100%)
                </label>
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">CAs (%)</span>
                    <input
                      type="number"
                      value={schemeWeights.ca}
                      onChange={(e) => setSchemeWeights({ ...schemeWeights, ca: parseFloat(e.target.value) || 0 })}
                      className="w-full px-2 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono font-bold text-center text-xs focus:outline-none"
                    />
                  </div>

                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">MTT (%)</span>
                    <input
                      type="number"
                      value={schemeWeights.mtt}
                      onChange={(e) => setSchemeWeights({ ...schemeWeights, mtt: parseFloat(e.target.value) || 0 })}
                      className="w-full px-2 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono font-bold text-center text-xs focus:outline-none"
                    />
                  </div>

                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Attendance (%)</span>
                    <input
                      type="number"
                      value={schemeWeights.att}
                      onChange={(e) => setSchemeWeights({ ...schemeWeights, att: parseFloat(e.target.value) || 0 })}
                      className="w-full px-2 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono font-bold text-center text-xs focus:outline-none"
                    />
                  </div>

                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">ETT (%)</span>
                    <input
                      type="number"
                      value={schemeWeights.ett}
                      onChange={(e) => setSchemeWeights({ ...schemeWeights, ett: parseFloat(e.target.value) || 0 })}
                      className="w-full px-2 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white font-mono font-bold text-center text-xs focus:outline-none"
                    />
                  </div>
                </div>

                <div className="text-right text-[11px] font-mono mt-1.5 text-slate-400">
                  Total Sum: <strong className={Number(schemeWeights.ca + schemeWeights.mtt + schemeWeights.att + schemeWeights.ett) === 100 ? 'text-emerald-400' : 'text-rose-400'}>
                    {schemeWeights.ca + schemeWeights.mtt + schemeWeights.att + schemeWeights.ett}%
                  </strong>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setIsEditingScheme(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveScheme}
                className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md"
              >
                Save Scheme
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. MODAL: ADD / EDIT ASSESSMENT ITEM */}
      {editingItem && activeCourse && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <form 
            onSubmit={handleSaveAssessment}
            className="w-full max-w-md rounded-3xl p-6 border shadow-2xl relative"
            style={{ backgroundColor: theme.headerBg, borderColor: theme.cardBorder }}
          >
            <button
              type="button"
              onClick={() => setEditingItem(null)}
              className="absolute right-4 top-4 p-2 rounded-xl text-slate-400 hover:text-white bg-white/5"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="font-bold text-base text-white mb-1">
              {editingItem.id ? 'Edit Assessment' : 'New Assessment Entry'}
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Enter assessment details for {activeCourse.code}.
            </p>

            <div className="space-y-3 mb-6">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Custom Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. CA 1 / Term Project / Quiz / Mid-Term Theory"
                  value={editingItem.customTitle || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, customTitle: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Category
                  </label>
                  <select
                    value={editingItem.category || 'continuous'}
                    onChange={(e) => setEditingItem({ ...editingItem, category: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                  >
                    <option value="continuous" className="bg-slate-900">Continuous Assessment (CA)</option>
                    <option value="mid" className="bg-slate-900">Mid-Term Examination (MTT)</option>
                    <option value="end" className="bg-slate-900">End-Term Examination (ETT)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Component Tag
                  </label>
                  <select
                    value={editingItem.componentTag || 'general'}
                    onChange={(e) => setEditingItem({ ...editingItem, componentTag: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                  >
                    <option value="theory" className="bg-slate-900">Theory</option>
                    <option value="practical" className="bg-slate-900">Practical / Lab</option>
                    <option value="viva" className="bg-slate-900">Viva / Presentation</option>
                    <option value="project" className="bg-slate-900">Project / Report</option>
                    <option value="general" className="bg-slate-900">General</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Score Obtained
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    placeholder="Marks (leave blank if pending)"
                    value={editingItem.score !== undefined ? editingItem.score : ''}
                    onChange={(e) => setEditingItem({ ...editingItem, score: e.target.value ? parseFloat(e.target.value) : undefined })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-xs focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Raw Max Marks *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="e.g. 30, 50, 100"
                    value={editingItem.rawMaxMarks || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, rawMaxMarks: parseFloat(e.target.value) || 30 })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono text-xs focus:outline-none"
                  />
                </div>
              </div>

              {editingItem.category === 'continuous' && (
                <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300 pt-1 select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(editingItem.isCompulsory)}
                    onChange={(e) => setEditingItem({ ...editingItem, isCompulsory: e.target.checked })}
                    className="rounded border-white/20 bg-white/5 text-indigo-500 focus:ring-0"
                  />
                  <span>Mark as Compulsory Assessment (cannot be dropped by Best N rule)</span>
                </label>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Exam / Due Date
                  </label>
                  <input
                    type="date"
                    value={editingItem.examDate || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, examDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Room / Lab Hall
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Room 34-201 / Lab 3"
                    value={editingItem.roomOrLab || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, roomOrLab: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Assigned Seat / Desk Number
                </label>
                <input
                  type="text"
                  placeholder="e.g. Desk B-14 / Seat 42"
                  value={editingItem.seatNumber || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, seatNumber: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md"
              >
                Save Entry
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}

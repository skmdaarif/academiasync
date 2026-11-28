import React, { useState, useMemo } from 'react';
import { StudentData, Course, UserAccount } from '../types';
import { THEMES } from '../styles/themes';
import { 
  X, 
  HelpCircle, 
  AlertTriangle, 
  CheckCircle2, 
  TrendingDown, 
  RotateCcw, 
  ArrowRight,
  ShieldAlert,
  Sparkles,
  Calendar,
  Layers,
  ChevronDown
} from 'lucide-react';

interface AttendanceSimulatorModalProps {
  user: UserAccount;
  state: StudentData;
  onClose: () => void;
  preselectedCourseId?: string;
}

export function AttendanceSimulatorModal({
  user,
  state,
  onClose,
  preselectedCourseId,
}: AttendanceSimulatorModalProps) {
  const theme = THEMES[state.theme] || THEMES['dark-slate'];

  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    preselectedCourseId || (state.courses.length > 0 ? state.courses[0].id : 'all')
  );
  const [simulatedAbsences, setSimulatedAbsences] = useState<number>(2);

  const policy = state.attendancePolicy;
  const userGoal = user.personalGoalAttendance || user.collegeMinAttendance || user.targetAttendance || 75;
  const debarmentFloor = policy?.debarmentFloor ?? (userGoal > 5 ? userGoal - 5 : 75);
  const targetThreshold = userGoal;

  const activeCourses = useMemo(() => {
    return state.courses.filter(
      (c) => (c.semesterNumber || 1) === (state.activeSemesterNumber || 1)
    );
  }, [state.courses, state.activeSemesterNumber]);

  const selectedCourse = useMemo(() => {
    return activeCourses.find((c) => c.id === selectedCourseId);
  }, [activeCourses, selectedCourseId]);

  // Simulation calculations
  const simulationResults = useMemo(() => {
    const coursesToSimulate = selectedCourseId === 'all'
      ? activeCourses
      : activeCourses.filter((c) => c.id === selectedCourseId);

    return coursesToSimulate.map((course) => {
      const totalHeld = (course.totalClasses || 0) + (course.baselineClassesHeld || 0);
      const totalAttended = (course.attendedClasses || 0) + (course.baselineAttendedClasses || 0);

      const currentPct = totalHeld > 0 ? (totalAttended / totalHeld) * 100 : 100;

      // In simulation: held increases by simulatedAbsences, attended remains same
      const projectedHeld = totalHeld + simulatedAbsences;
      const projectedAttended = totalAttended;
      const projectedPct = projectedHeld > 0 ? (projectedAttended / projectedHeld) * 100 : 100;
      const deltaPct = projectedPct - currentPct;

      const isDebarred = projectedPct < debarmentFloor;
      const isBelowGoal = projectedPct < targetThreshold;

      // Recovery calculation: How many consecutive future classes must be attended to reach targetThreshold?
      // Formula: (projectedAttended + R) / (projectedHeld + R) >= targetThreshold / 100
      // R * (1 - T) >= T * projectedHeld - projectedAttended
      // R >= (T * projectedHeld - projectedAttended) / (1 - T)
      let classesToRecover = 0;
      const targetRatio = targetThreshold / 100;
      if (projectedPct < targetThreshold && targetRatio < 1) {
        const numerator = targetRatio * projectedHeld - projectedAttended;
        const denominator = 1 - targetRatio;
        classesToRecover = Math.max(0, Math.ceil(numerator / denominator));
      }

      // Safe bunk headroom from current standing
      // (totalAttended) / (totalHeld + B) >= debarmentFloor / 100
      let safeBunksRemaining = 0;
      const floorRatio = debarmentFloor / 100;
      if (currentPct >= debarmentFloor && floorRatio > 0) {
        safeBunksRemaining = Math.max(0, Math.floor((totalAttended - floorRatio * totalHeld) / floorRatio));
      }

      return {
        course,
        totalHeld,
        totalAttended,
        currentPct,
        projectedHeld,
        projectedAttended,
        projectedPct,
        deltaPct,
        isDebarred,
        isBelowGoal,
        classesToRecover,
        safeBunksRemaining,
      };
    });
  }, [activeCourses, selectedCourseId, simulatedAbsences, debarmentFloor, targetThreshold]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div 
        className="w-full max-w-2xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.cardBorder,
        }}
      >
        {/* Header */}
        <div 
          className="p-5 border-b flex items-center justify-between"
          style={{ borderColor: theme.cardBorder, backgroundColor: theme.cardBg }}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <TrendingDown className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold" style={{ color: theme.textPrimary }}>
                Attendance "What-If" Simulator
              </h2>
              <p className="text-xs" style={{ color: theme.textSecondary }}>
                Project attendance impact and calculate recovery needed before skipping classes
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/10 transition-colors"
            style={{ color: theme.textSecondary }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Controls: Select Subject & Number of Missed Classes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-2" style={{ color: theme.textSecondary }}>
                Select Course to Simulate
              </label>
              <select
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border text-sm font-medium transition-all"
                style={{
                  backgroundColor: theme.cardBg,
                  borderColor: theme.cardBorder,
                  color: theme.textPrimary,
                }}
              >
                <option value="all">⚡ All Enrolled Courses</option>
                {activeCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}: {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold" style={{ color: theme.textSecondary }}>
                  Classes to Miss
                </label>
                <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30">
                  {simulatedAbsences} {simulatedAbsences === 1 ? 'class' : 'classes'}
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="15"
                value={simulatedAbsences}
                onChange={(e) => setSimulatedAbsences(Number(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-zinc-500 mt-1">
                <span>1 class</span>
                <span>5 classes</span>
                <span>10 classes</span>
                <span>15 classes</span>
              </div>
            </div>
          </div>

          {/* Quick preset buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium mr-1" style={{ color: theme.textSecondary }}>
              Quick Scenarios:
            </span>
            <button
              onClick={() => setSimulatedAbsences(1)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                simulatedAbsences === 1 ? 'bg-amber-500 text-black' : 'bg-white/5 hover:bg-white/10 text-zinc-300'
              }`}
            >
              Skip 1 Lecture
            </button>
            <button
              onClick={() => setSimulatedAbsences(2)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                simulatedAbsences === 2 ? 'bg-amber-500 text-black' : 'bg-white/5 hover:bg-white/10 text-zinc-300'
              }`}
            >
              Skip Full Day (2)
            </button>
            <button
              onClick={() => setSimulatedAbsences(4)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                simulatedAbsences === 4 ? 'bg-amber-500 text-black' : 'bg-white/5 hover:bg-white/10 text-zinc-300'
              }`}
            >
              Long Weekend (4)
            </button>
            <button
              onClick={() => setSimulatedAbsences(8)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                simulatedAbsences === 8 ? 'bg-amber-500 text-black' : 'bg-white/5 hover:bg-white/10 text-zinc-300'
              }`}
            >
              1-Week Absence (8)
            </button>
          </div>

          {/* Results Cards */}
          <div className="space-y-3">
            {simulationResults.map((res) => {
              const course = res.course;
              return (
                <div
                  key={course.id}
                  className="rounded-2xl border p-4 transition-all"
                  style={{
                    backgroundColor: theme.cardBg,
                    borderColor: res.isDebarred 
                      ? 'rgba(239, 68, 68, 0.4)' 
                      : res.isBelowGoal 
                      ? 'rgba(245, 158, 11, 0.4)' 
                      : theme.cardBorder,
                  }}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-3.5 h-3.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: course.color || '#6366f1' }}
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                            {course.code}
                          </span>
                          <span className="text-xs truncate max-w-[200px]" style={{ color: theme.textSecondary }}>
                            {course.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400 mt-0.5">
                          Currently: {res.totalAttended}/{res.totalHeld} attended (Goal: {targetThreshold}%)
                        </div>
                      </div>
                    </div>

                    {/* Percentage Comparison */}
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="text-xs text-zinc-400">Current</div>
                        <div className="text-sm font-bold" style={{ color: theme.textPrimary }}>
                          {res.currentPct.toFixed(1)}%
                        </div>
                      </div>

                      <ArrowRight className="w-4 h-4 text-zinc-500" />

                      <div className="text-right">
                        <div className="text-xs text-zinc-400">Projected</div>
                        <div
                          className={`text-base font-extrabold ${
                            res.isDebarred
                              ? 'text-red-400'
                              : res.isBelowGoal
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                          }`}
                        >
                          {res.projectedPct.toFixed(1)}%
                        </div>
                      </div>

                      <span
                        className={`text-xs px-2 py-0.5 rounded font-bold ${
                          res.deltaPct < 0 ? 'bg-red-500/10 text-red-400' : 'bg-zinc-500/10 text-zinc-400'
                        }`}
                      >
                        {res.deltaPct.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  {/* Insight / Recovery Advice Bar */}
                  <div className="mt-3 pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                    {res.isDebarred ? (
                      <div className="flex items-center gap-1.5 text-red-400 font-semibold">
                        <ShieldAlert className="w-4 h-4" />
                        <span>⚠️ Drops below debarment limit ({debarmentFloor}%)!</span>
                      </div>
                    ) : res.isBelowGoal ? (
                      <div className="flex items-center gap-1.5 text-amber-400 font-semibold">
                        <AlertTriangle className="w-4 h-4" />
                        <span>Drops below target goal ({targetThreshold}%)</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Safe! Remains comfortably above threshold</span>
                      </div>
                    )}

                    {res.classesToRecover > 0 ? (
                      <div className="text-zinc-300">
                        Must attend next <strong className="text-amber-400 font-bold">{res.classesToRecover}</strong> consecutive classes to recover to {targetThreshold}%.
                      </div>
                    ) : (
                      <div className="text-zinc-400">
                        Can safely miss up to <strong className="text-emerald-400">{res.safeBunksRemaining}</strong> more classes before hitting {debarmentFloor}%.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div 
          className="p-4 border-t flex items-center justify-between"
          style={{ borderColor: theme.cardBorder, backgroundColor: theme.cardBg }}
        >
          <div className="text-xs text-zinc-400 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>Simulation does not alter your saved attendance logs.</span>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md transition-all"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

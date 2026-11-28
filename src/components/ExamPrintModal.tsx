import React from 'react';
import { StudentData, UserAccount, Exam } from '../types';
import { X, Printer, Calendar, Clock, MapPin, CheckSquare, GraduationCap } from 'lucide-react';
import { formatTime12h } from '../utils/timeUtils';

interface ExamPrintModalProps {
  user: UserAccount;
  state: StudentData;
  onClose: () => void;
}

export function ExamPrintModal({ user, state, onClose }: ExamPrintModalProps) {
  const exams = (state.exams || []).slice().sort((a, b) => a.examDate.localeCompare(b.examDate));
  const courseMap = new Map(state.courses.map((c) => [c.id, c]));

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in print:p-0 print:bg-white print:static print:inset-auto">
      <div className="w-full max-w-3xl rounded-3xl border shadow-2xl bg-zinc-900 border-zinc-800 overflow-hidden flex flex-col max-h-[90vh] print:max-h-none print:shadow-none print:border-none print:bg-white print:text-black">
        {/* Modal Controls (Hidden in print) */}
        <div className="p-4 border-b border-zinc-800 bg-zinc-950 flex items-center justify-between print:hidden">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-indigo-400" />
            <h2 className="text-sm font-bold text-white">Examination Hall Summary & Pass</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-sm flex items-center gap-1.5 transition-all"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Save PDF</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-white/10 text-zinc-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Content */}
        <div className="p-8 overflow-y-auto print:p-6 print:overflow-visible">
          {/* Header Block */}
          <div className="border-b-2 border-indigo-500/30 pb-4 mb-6 print:border-black flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3">
            <div>
              <h1 className="text-2xl font-black tracking-tight text-white print:text-black">
                {user.collegeName || 'University Examinations'}
              </h1>
              <div className="text-xs text-zinc-400 print:text-zinc-600 mt-1">
                Examination Schedule & Admitted Materials Pass • Semester {state.activeSemesterNumber || user.semester || 1}
              </div>
            </div>
            <div className="text-left sm:text-right text-xs text-zinc-300 print:text-black">
              <div><strong>Candidate:</strong> {user.name}</div>
              {user.username && <div><strong>Username:</strong> @{user.username}</div>}
              {user.branch && <div><strong>Department:</strong> {user.branch}</div>}
            </div>
          </div>

          {/* Exam Table / Cards */}
          {exams.length === 0 ? (
            <div className="text-center py-12 text-zinc-500">
              No examination dates scheduled.
            </div>
          ) : (
            <div className="space-y-4">
              {exams.map((exam, idx) => {
                const course = exam.courseId ? courseMap.get(exam.courseId) : null;
                return (
                  <div
                    key={exam.id}
                    className="p-4 rounded-2xl border border-zinc-800 bg-zinc-950/50 print:border-zinc-400 print:bg-white print:text-black space-y-2 page-break-inside-avoid"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 print:border-black print:text-black print:bg-zinc-100 uppercase">
                          {exam.examCategory}
                        </span>
                        <h3 className="text-base font-extrabold text-white print:text-black">
                          {exam.title}
                        </h3>
                        {course && (
                          <span className="text-xs font-semibold text-zinc-400 print:text-zinc-700">
                            ({course.code} - {course.name})
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono font-bold text-amber-400 print:text-black flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{exam.examDate}</span>
                        {(exam.startTime || exam.endTime) && (
                          <>
                            <span className="text-zinc-600 print:text-zinc-400">•</span>
                            <Clock className="w-3.5 h-3.5" />
                            <span>
                              {exam.startTime ? formatTime12h(exam.startTime) : 'TBA'}
                              {exam.endTime ? ` - ${formatTime12h(exam.endTime)}` : ''}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Venue & Seat info */}
                    <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300 print:text-zinc-800 pt-1">
                      {exam.roomOrLab && (
                        <div className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-indigo-400 print:text-black" />
                          <span>Venue: <strong>{exam.roomOrLab}</strong></span>
                        </div>
                      )}
                      {exam.seatNumber && (
                        <div>
                          Seat / Desk: <strong>{exam.seatNumber}</strong>
                        </div>
                      )}
                      {exam.session && (
                        <div className="capitalize">
                          Session: <strong>{exam.session}</strong>
                        </div>
                      )}
                      {exam.maxMarks && (
                        <div>
                          Max Marks: <strong>{exam.maxMarks}</strong>
                        </div>
                      )}
                    </div>

                    {/* Admitted Materials Checklist */}
                    {exam.allowedMaterials && exam.allowedMaterials.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-zinc-800/80 print:border-zinc-200 text-xs">
                        <div className="text-[11px] font-bold text-zinc-400 print:text-zinc-700 uppercase mb-1">
                          Admitted Materials Checklist:
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {exam.allowedMaterials.map((mat, i) => (
                            <span
                              key={i}
                              className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300 print:bg-zinc-100 print:border-zinc-400 print:text-black text-[11px] flex items-center gap-1"
                            >
                              <CheckSquare className="w-3 h-3 text-emerald-400 print:text-black" />
                              <span>{mat}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Footer Guidelines */}
          <div className="mt-8 pt-4 border-t border-zinc-800 print:border-zinc-300 text-[11px] text-zinc-500 print:text-zinc-600 flex justify-between items-center">
            <div>Generated by AcademiaSync Academic Companion</div>
            <div>Report to examination hall 15 minutes prior to scheduled time</div>
          </div>
        </div>
      </div>
    </div>
  );
}

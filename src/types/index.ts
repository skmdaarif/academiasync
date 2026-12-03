export type DayOfWeek = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';

export type SlotType = 'Lecture' | 'Lab' | 'Tutorial' | 'Seminar' | 'Club / Activity';

export type AdmissionType = 'fresh' | 'lateral' | 'continuing';

export interface AcademicSemester {
  id: string;
  userId?: string;
  semesterNumber: number;
  title: string; // e.g. "Semester 1", "Semester 3"
  status: 'active' | 'archived' | 'backfilled';
  startDate?: string;
  endDate?: string;
  finalAttendancePct?: number;
  creditsEarned: number;
  sgpa?: number;
  marksheetRef?: string; // Link to official marksheet / grade card PDF or image
  notes?: string;
  createdAt?: string;
}

export interface UserAccount {
  id: string;
  email?: string; // Required for web accounts; optional for offline accounts
  username?: string; // Required for offline accounts (case-sensitive); optional for web accounts
  passwordHash?: string;
  hasPassword?: boolean;
  name: string;
  country: string;
  collegeName: string;
  branch: string;
  degreeType: string;
  semester: string;
  totalSemesters: number;
  rollNumber?: string; // University Roll Number or Student VID
  vid?: string; // Alias for student VID
  studentBatch?: string; // e.g. "Batch A", "B1", "Section 2"
  admissionType?: AdmissionType;
  activeSemesterNumber?: number;
  semesterStartDate?: string; // e.g. "2026-08-01"
  classesEndDate?: string; // e.g. "2026-12-15" (Exact last date of regular lectures before ETT/finals; treated as true)
  collegeMinAttendance: number; // e.g. 75% set by University
  personalGoalAttendance: number; // e.g. 90% custom student target (>= collegeMinAttendance)
  targetAttendance?: number; // legacy alias for compatibility
  initialAttendancePct?: number; // Baseline attendance % if onboarded mid-semester
  excusedPolicy?: 'exemption' | 'credit'; // 'exemption' (default): excludes from total classes; 'credit': counts as attended
  theme?: ThemeKey;
  staySignedIn?: boolean;
  pin?: string; // Optional 6-digit quick switch PIN
  requirePinOnSwitch?: boolean; // Whether PIN entry is required when switching to this user
  avatarColor?: string; // Profile visual accent color
  storageMode?: 'sqlite' | 'local' | 'postgres';
  targetCgpa?: number; // Target CGPA goal (e.g. 8.5 on 10-point scale or 3.7 on 4-point scale)
  gradingScale?: GradingScaleType;
  createdAt?: string;
}

export interface Course {
  id: string;
  userId?: string;
  code: string; // e.g. "CS301"
  name: string; // e.g. "Database Management Systems"
  professor?: string;
  defaultRoom?: string;
  color: string; // Hex color
  credits?: number;
  attendanceGoal?: number; // Custom course-specific target
  totalClasses: number;
  attendedClasses: number;
  baselineClassesHeld?: number; // Portal baseline prior to joining
  baselineAttendedClasses?: number; // Portal baseline attended
  syllabusUrl?: string; // Link to syllabus PDF or web document
  driveFolderLink?: string; // Google Drive / LMS folder link
  professorEmail?: string; // Faculty email for direct contact
  cabinRoom?: string; // Faculty office or cabin location
  semesterNumber?: number;
  bonusClasses?: number; // Extra classes credited via On-Duty (OD), sports, hackathons, or medical leave
  bonusPercentage?: number; // Flat grace percentage boost granted by department/dean
  bonusReason?: string; // Reason or tag for the bonus (e.g. "Smart India Hackathon OD")
}

export type SlotRecurrence = 'all' | 'odd_weeks' | 'even_weeks';

export interface TimeSlot {
  id: string;
  userId?: string;
  courseId: string;
  day: DayOfWeek;
  startTime: string; // "09:00"
  endTime: string;   // "10:00"
  room?: string;
  type: SlotType;
  recurrence?: SlotRecurrence;
  isOneOff?: boolean;
  specificDate?: string; // YYYY-MM-DD
  batch?: string; // e.g. "B1", "B2"
  durationMultiplier?: number; // e.g. 2 for 2-hour lab, 3 for 3-hour lab
  notes?: string;
  meetingLink?: string;
  semesterNumber?: number;
}

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in-progress' | 'submitted' | 'graded' | 'completed';
export type TaskCategory = 'assignment' | 'exam' | 'project' | 'quiz' | 'reading' | 'personal';

export interface SubTask {
  id: string;
  title: string;
  completed: boolean;
}

export interface Task {
  id: string;
  userId?: string;
  title: string;
  description?: string;
  courseId?: string;
  dueDate: string;   // YYYY-MM-DD
  dueTime?: string;  // "23:59"
  priority: TaskPriority;
  status: TaskStatus;
  category: TaskCategory;
  submissionUrl?: string; // Link to LMS portal (Google Classroom, Canvas, Moodle, Teams)
  subtasks?: SubTask[];
  caComponentId?: string; // Link to Continuous Assessment component in Grade Hub
  scoreObtained?: number; // Score obtained (e.g. 18.5)
  maxScore?: number;      // Maximum possible score (e.g. 20)
  semesterNumber?: number;
  createdAt?: string;
}

export type AttendanceStatus = 'present' | 'absent' | 'cancelled' | 'holiday' | 'excused';

export interface AttendanceRecord {
  id: string;
  userId?: string;
  courseId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  slotId?: string;
  periodsCount?: number; // Count of periods credited/debited (e.g. 2 or 3 for multi-hour labs)
  note?: string;
  documentRef?: string; // Certificate / Proof Link / OD Token
  semesterNumber?: number;
}

export type ExamCategory = 'mtt' | 'ett' | 'ca' | 'viva' | 'quiz' | 'project' | 'backlog' | 'other';
export type ExamType = 'theory' | 'practical' | 'hybrid';

export interface SyllabusUnit {
  id: string;
  title: string;
  completed: boolean;
}

export interface Exam {
  id: string;
  userId?: string;
  courseId?: string;
  title: string;
  examCategory: ExamCategory;
  examType: ExamType;
  examDate: string; // YYYY-MM-DD
  startTime?: string; // "09:00"
  endTime?: string;   // "12:00"
  roomOrLab?: string;
  seatNumber?: string; // Desk / Seat / Row Number
  session?: 'morning' | 'afternoon';
  maxMarks?: number;
  marksObtained?: number;
  isResultAwaiting?: boolean; // Exam conducted, paper submitted, but marks pending declaration
  resultStatus?: 'declared' | 'awaiting' | 'upcoming';
  allowedMaterials?: string[]; // e.g. ["Scientific Calculator", "Student ID Card", "Blue Pen", "Lab Coat"]
  syllabusUnits?: SyllabusUnit[];
  semesterNumber?: number;
  notes?: string;
  createdAt?: string;
}

export interface LocalSnapshot {
  id: string;
  userId: string;
  label: string;
  createdAt: string;
  dataSize?: number;
  courseCount?: number;
  slotCount?: number;
  taskCount?: number;
}

export interface AcademicHoliday {
  id: string;
  userId?: string;
  title: string; // e.g. "Diwali Vacation", "Mid-Term Recess", "Sports Fest"
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  isOffDay?: boolean;
  notes?: string;
  semesterNumber?: number;
  createdAt?: string;
}

export interface ScheduleOverride {
  id: string;
  userId?: string;
  date: string; // YYYY-MM-DD
  runDaySchedule: DayOfWeek; // e.g. "Monday"
  reason?: string; // e.g. "Follow Monday Timetable on Saturday"
  createdAt?: string;
}

export type ThemeKey = 
  | 'dark-slate' 
  | 'cyberpunk' 
  | 'midnight-oled' 
  | 'emerald-forest' 
  | 'sunset-amber' 
  | 'light-minimal';

export interface StudentData {
  profile?: UserAccount;
  courses: Course[];
  timeSlots: TimeSlot[];
  tasks: Task[];
  attendanceRecords: AttendanceRecord[];
  semesters?: AcademicSemester[];
  exams?: Exam[];
  holidays?: AcademicHoliday[];
  scheduleOverrides?: ScheduleOverride[];
  activeSemesterNumber?: number;
  theme: ThemeKey;
  activeView: 'dashboard' | 'timetable' | 'tasks' | 'attendance' | 'exams' | 'performance';
  assessmentSchemes?: CourseAssessmentScheme[];
  assessments?: AssessmentItem[];
  attendancePolicy?: UserAttendancePolicy;
}

// ----------------------------------------------------------------------------
// UNIVERSAL GRADING & CGPA ENGINE TYPES
// ----------------------------------------------------------------------------
export type GradingScaleType = '10-point' | '4-point' | 'percentage' | 'custom';

export interface GradeBoundary {
  letter: string; // e.g. "O", "A+", "A", "B+", "B", "C", "F"
  gradePoint: number; // e.g. 10.0, 9.0, 4.0, 3.7
  minPercentage: number; // e.g. 90.0
  maxPercentage?: number; // e.g. 100.0
  description?: string; // e.g. "Outstanding", "Excellent"
}

export const DEFAULT_10_POINT_SCALE: GradeBoundary[] = [
  { letter: 'O', gradePoint: 10, minPercentage: 90, maxPercentage: 100, description: 'Outstanding' },
  { letter: 'A+', gradePoint: 9, minPercentage: 80, maxPercentage: 89.99, description: 'Excellent' },
  { letter: 'A', gradePoint: 8, minPercentage: 70, maxPercentage: 79.99, description: 'Very Good' },
  { letter: 'B+', gradePoint: 7, minPercentage: 60, maxPercentage: 69.99, description: 'Good' },
  { letter: 'B', gradePoint: 6, minPercentage: 50, maxPercentage: 59.99, description: 'Above Average' },
  { letter: 'C', gradePoint: 5, minPercentage: 40, maxPercentage: 49.99, description: 'Pass' },
  { letter: 'F', gradePoint: 0, minPercentage: 0, maxPercentage: 39.99, description: 'Fail / Re-appear' },
];

export const DEFAULT_4_POINT_SCALE: GradeBoundary[] = [
  { letter: 'A', gradePoint: 4.0, minPercentage: 93, maxPercentage: 100, description: 'Excellent' },
  { letter: 'A-', gradePoint: 3.7, minPercentage: 90, maxPercentage: 92.99, description: 'Superior' },
  { letter: 'B+', gradePoint: 3.3, minPercentage: 87, maxPercentage: 89.99, description: 'Very Good' },
  { letter: 'B', gradePoint: 3.0, minPercentage: 83, maxPercentage: 86.99, description: 'Good' },
  { letter: 'B-', gradePoint: 2.7, minPercentage: 80, maxPercentage: 82.99, description: 'Above Average' },
  { letter: 'C+', gradePoint: 2.3, minPercentage: 77, maxPercentage: 79.99, description: 'Average' },
  { letter: 'C', gradePoint: 2.0, minPercentage: 73, maxPercentage: 76.99, description: 'Below Average' },
  { letter: 'C-', gradePoint: 1.7, minPercentage: 70, maxPercentage: 72.99, description: 'Adequate' },
  { letter: 'D', gradePoint: 1.0, minPercentage: 60, maxPercentage: 69.99, description: 'Minimum Pass' },
  { letter: 'F', gradePoint: 0.0, minPercentage: 0, maxPercentage: 59.99, description: 'Fail' },
];

export interface UserAttendancePolicy {
  userId?: string;
  maxAttendanceMarks: number; // e.g. 5 or 10 marks (0 if attendance is un-graded)
  fullMarksFloor: number; // e.g. 90 or 95%
  debarmentFloor: number; // e.g. 75%
  decrementStepPct: number; // e.g. 5% or 3% drop per mark loss
  internalEligibilityThresholdPct: number; // e.g. 40% in internal CIE required to sit in final exams
  gradingScale: GradingScaleType;
  customGradeBoundaries?: GradeBoundary[];
  targetCgpa?: number;
}

export const DEFAULT_ATTENDANCE_POLICY: UserAttendancePolicy = {
  maxAttendanceMarks: 5,
  fullMarksFloor: 90,
  debarmentFloor: 75,
  decrementStepPct: 5,
  internalEligibilityThresholdPct: 40,
  gradingScale: '10-point',
  targetCgpa: 8.5,
};

// ----------------------------------------------------------------------------
// NEUTRAL ASSESSMENT & SCHEME TYPES
// ----------------------------------------------------------------------------
export type AssessmentCategory = 'continuous' | 'mid' | 'end' | 'attendance' | 'other';
export type ExamComponentTag = 'theory' | 'practical' | 'viva' | 'project' | 'general';
export type EvaluationRuleType = 'all_mandatory' | 'best_n_of_m' | 'hybrid_conditional' | 'weighted_custom';
export type CaWeightMode = 'equal' | 'custom';

export interface CourseAssessmentScheme {
  id: string;
  courseId: string;
  userId?: string;
  caEvaluationRule: EvaluationRuleType; // 'all_mandatory' | 'best_n_of_m' | 'hybrid_conditional'
  caWeightMode?: CaWeightMode; // 'equal' (linear division) | 'custom' (explicit per-CA weights)
  mttWeightMode?: CaWeightMode; // 'equal' | 'custom' for Theory/Practical splits
  ettWeightMode?: CaWeightMode; // 'equal' | 'custom' for Theory/Practical splits
  caBestCount?: number; // e.g. 2 for "Best 2 of 3"
  caWeightageTotal: number; // e.g. 25 (%)
  mttWeightageTotal: number; // e.g. 20 (%)
  ettWeightageTotal: number; // e.g. 50 (%)
  attendanceWeightageTotal: number; // e.g. 5 (%)
  hasSeparateTheoryPracticalMtt?: boolean;
  hasSeparateTheoryPracticalEtt?: boolean;
  notes?: string;
  semesterNumber?: number;
  createdAt?: string;
}

export interface AssessmentItem {
  id: string;
  courseId: string;
  userId?: string;
  schemeId?: string;
  category: AssessmentCategory; // 'continuous' (CA), 'mid' (MTT), 'end' (ETT)
  customTitle: string; // User-defined title e.g. "Term Project", "CA 1", "Mid-Term Theory"
  componentTag: ExamComponentTag; // 'theory' | 'practical' | 'viva' | 'project' | 'general'
  rawMaxMarks: number; // Graded out of e.g. 30, 50, 100
  score?: number; // Marks obtained
  weightagePercent?: number; // e.g. 12.5% of course total
  isCompulsory?: boolean; // For hybrid conditional rule: marked as non-droppable
  isDropped?: boolean; // Set dynamically by evaluation engine if excluded by Best N rule
  examDate?: string; // YYYY-MM-DD
  startTime?: string; // "09:00"
  endTime?: string; // "12:00"
  roomOrLab?: string; // Room number or Lab hall
  seatNumber?: string; // Student seat / desk number
  status?: 'upcoming' | 'completed' | 'declared';
  semesterNumber?: number;
  createdAt?: string;
}

export interface EvaluatedComponent {
  item: AssessmentItem;
  scorePercentage: number;
  weightedScoreAchieved: number;
  effectiveWeightage?: number;
  isCounted: boolean;
  dropReason?: string;
}

export interface CourseGradeSummary {
  courseId: string;
  effectiveAttendancePct: number;
  rawAttendancePct: number;
  attendanceMarksAwarded: number;
  attendanceMaxMarks: number;
  caEvaluatedItems: EvaluatedComponent[];
  caScoreAchieved: number; // out of caWeightageTotal
  caWeightageTotal: number;
  caWeightMode?: CaWeightMode;
  allocatedCaWeightTotal?: number;
  countedCaWeightTotal?: number;
  mttEvaluatedItems: EvaluatedComponent[];
  mttScoreAchieved: number; // out of mttWeightageTotal
  mttWeightageTotal: number;
  mttWeightMode?: CaWeightMode;
  allocatedMttWeightTotal?: number;
  ettEvaluatedItems: EvaluatedComponent[];
  ettScoreAchieved: number; // out of ettWeightageTotal
  ettWeightageTotal: number;
  ettWeightMode?: CaWeightMode;
  allocatedEttWeightTotal?: number;
  ettScoredWeightTotal?: number;
  ettRemainingWeightTotal?: number;
  currentInternalScorePct: number; // CAs + MTT + Attendance normalized to 100
  isEligibleForFinals: boolean; // True if >= internalEligibilityThresholdPct
  totalCourseScoreAchieved: number; // sum of weighted scores so far
  maxScoreDeclaredSoFar: number; // sum of weights declared so far
  projectedPercentage: number; // projected overall course percentage
  projectedGrade: GradeBoundary;
  gradeStatus: 'declared' | 'projected' | 'pending';
}

export interface ReverseTargetCalcResult {
  targetGrade: GradeBoundary;
  targetCoursePct: number;
  currentLockedScore: number; // CAs + MTT + Attendance already scored
  remainingWeightage: number; // Usually ETT weightage
  targetRemainingScoreNeeded: number; // Marks needed in remaining exams
  targetRemainingScorePct: number; // % needed in remaining exam (e.g. 84.5%)
  isAchievable: boolean;
  notes: string;
}

export interface InternalPassingGuardResult {
  isEligible: boolean;
  currentInternalsPct: number;
  requiredThresholdPct: number;
  shortfallPct: number;
  warningMessage?: string;
}

export interface MidSemCatchupTask {
  title: string;
  courseId?: string;
  courseCode?: string;
  dueDate: string;
  dueTime?: string;
  priority?: TaskPriority;
  status: 'completed' | 'todo' | 'in-progress';
  submissionUrl?: string;
}

export interface MidSemCatchupExam {
  title: string;
  courseId?: string;
  courseCode?: string;
  examCategory: ExamCategory;
  examType?: ExamType;
  examDate: string;
  maxMarks?: number;
  marksObtained?: number;
  isResultAwaiting?: boolean;
  resultStatus?: 'declared' | 'awaiting' | 'upcoming';
  isCompleted?: boolean;
}

export interface MidSemCatchupData {
  attendancePct?: number;
  completedTasks: MidSemCatchupTask[];
  pendingTasks: MidSemCatchupTask[];
  conductedExams: MidSemCatchupExam[];
}

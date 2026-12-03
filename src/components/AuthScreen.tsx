import React, { useState, useEffect } from 'react';
import { UserAccount, StudentData, AdmissionType, AcademicSemester, MidSemCatchupData, MidSemCatchupTask, MidSemCatchupExam, TaskPriority, ExamCategory } from '../types';
import { apiLogin, apiRegister, apiCheckHealth, apiGetSavedProfiles, apiFetchStudentData, apiSeedDemoUser } from '../services/api';
import { COUNTRIES_UNIVERSITIES } from '../data/universities';
import { DEGREE_PROGRAMS, getSemestersForDegree } from '../data/degrees';
import { getDemoStudentUser, getDemoStudentData } from '../data/demoSchedule';
import { getLocalDateString } from '../utils/timeUtils';
import { isNativeApp } from '../services/platform';
import { validateUsername, validate6DigitPin } from '../utils/usernameValidation';
import { 
  GraduationCap, 
  Mail, 
  AtSign,
  Lock, 
  User, 
  Building2, 
  BookOpen, 
  ArrowRight, 
  Eye, 
  EyeOff, 
  Globe,
  Award,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  Database,
  History,
  Calendar,
  Plus,
  Trash2,
  ClipboardList,
  FileText,
  CheckSquare,
  Users,
  ArrowLeft
} from 'lucide-react';

interface AuthScreenProps {
  onAuthenticated: (user: UserAccount, data: StudentData) => void;
  sessionExpiredNotice?: boolean;
}

export function AuthScreen({ onAuthenticated, sessionExpiredNotice }: AuthScreenProps) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [staySignedIn, setStaySignedIn] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showTimeoutAlert, setShowTimeoutAlert] = useState(!isNativeApp() && (sessionExpiredNotice || false));
  const [serverMode, setServerMode] = useState<'sqlite' | 'local'>('local');

  useEffect(() => {
    apiCheckHealth().then((h) => {
      setServerMode(h.mode === 'sqlite' ? 'sqlite' : 'local');
    });
  }, []);

  // Form State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState('India');
  const [collegeName, setCollegeName] = useState(COUNTRIES_UNIVERSITIES[0].universities[0]);
  const [customCollege, setCustomCollege] = useState('');
  const [isCustomCollege, setIsCustomCollege] = useState(false);
  const [branch, setBranch] = useState('');
  const [degreeType, setDegreeType] = useState(DEGREE_PROGRAMS[0].id);
  const [semester, setSemester] = useState('Semester 1');
  const [semesterStartDate, setSemesterStartDate] = useState(getLocalDateString());
  const [classesEndDate, setClassesEndDate] = useState(() => {
    return getLocalDateString(new Date(Date.now() + 15 * 7 * 24 * 60 * 60 * 1000));
  });
  const [collegeMinAttendance, setCollegeMinAttendance] = useState(75);
  const [personalGoalAttendance, setPersonalGoalAttendance] = useState(90);

  // Smart Multi-Semester Onboarding State
  const [admissionType, setAdmissionType] = useState<AdmissionType>('fresh');
  const [backfillEntries, setBackfillEntries] = useState<Record<number, { finalAttendancePct: number; creditsEarned: number; sgpa: string }>>({});
  const [skipBackfill, setSkipBackfill] = useState(false);

  const currentSemNum = parseInt(semester.replace(/\D/g, ''), 10) || 1;

  // Mid-Semester Catch-Up / Calibration State (when classes started before today)
  const todayStr = getLocalDateString();
  const isPastTermStart = semesterStartDate && semesterStartDate < todayStr;
  const elapsedDays = isPastTermStart
    ? Math.max(0, Math.floor((new Date(todayStr).getTime() - new Date(semesterStartDate).getTime()) / (1000 * 60 * 60 * 24)))
    : 0;
  const elapsedWeeks = Math.floor(elapsedDays / 7);

  const [skipMidSemCatchup, setSkipMidSemCatchup] = useState(false);
  const [midSemAttendancePct, setMidSemAttendancePct] = useState(80);
  const [completedTasksList, setCompletedTasksList] = useState<MidSemCatchupTask[]>([]);
  const [pendingTasksList, setPendingTasksList] = useState<MidSemCatchupTask[]>([]);
  const [conductedExamsList, setConductedExamsList] = useState<MidSemCatchupExam[]>([]);

  // Multi-Profile & Quick Switch PIN State
  const [pin, setPin] = useState('');
  const [savedProfiles, setSavedProfiles] = useState<UserAccount[]>([]);
  const [selectedProfileForPin, setSelectedProfileForPin] = useState<UserAccount | null>(null);
  const [quickPinInput, setQuickPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  useEffect(() => {
    apiGetSavedProfiles()
      .then((profiles) => {
        setSavedProfiles(profiles);
      })
      .catch((err: any) => {
        console.error('Failed to load saved profiles:', err);
        setError(err?.message || 'Unable to load saved student profiles.');
      });
  }, [isSignUp]);

  const handleSelectSavedProfile = async (profile: UserAccount) => {
    setError('');
    setPinError('');
    setQuickPinInput('');

    if (profile.pin && profile.requirePinOnSwitch !== false) {
      setSelectedProfileForPin(profile);
    } else {
      setLoading(true);
      try {
        const data = await apiFetchStudentData(profile.id);
        onAuthenticated({ ...profile, staySignedIn }, data);
      } catch (err: any) {
        setError(err.message || 'Failed to switch to profile');
      } finally {
        setLoading(false);
      }
    }
  };

  const handleVerifyQuickPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfileForPin) return;
    if (quickPinInput !== selectedProfileForPin.pin) {
      setPinError('Incorrect PIN. Please try again.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetchStudentData(selectedProfileForPin.id);
      onAuthenticated({ ...selectedProfileForPin, staySignedIn }, data);
    } catch (err: any) {
      setPinError(err.message || 'Failed to load profile data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentSemNum > 1) {
      setBackfillEntries((prev) => {
        const updated = { ...prev };
        for (let s = 1; s < currentSemNum; s++) {
          if (!updated[s]) {
            updated[s] = { finalAttendancePct: 80, creditsEarned: 20, sgpa: '8.0' };
          }
        }
        return updated;
      });
    }
  }, [currentSemNum]);

  // Universities for selected country
  const selectedCountryObj = COUNTRIES_UNIVERSITIES.find((c) => c.country === country) || COUNTRIES_UNIVERSITIES[0];
  const universitiesList = selectedCountryObj.universities;

  // Semesters for selected degree
  const availableSemesters = getSemestersForDegree(degreeType);
  const selectedDegreeObj = DEGREE_PROGRAMS.find((d) => d.id === degreeType) || DEGREE_PROGRAMS[0];

  const handleCountryChange = (newCountry: string) => {
    setCountry(newCountry);
    const countryObj = COUNTRIES_UNIVERSITIES.find((c) => c.country === newCountry) || COUNTRIES_UNIVERSITIES[0];
    setCollegeName(countryObj.universities[0]);
    setIsCustomCollege(false);
  };

  const handleDegreeChange = (newDegreeId: string) => {
    setDegreeType(newDegreeId);
    const sems = getSemestersForDegree(newDegreeId);
    if (!sems.includes(semester)) {
      setSemester(sems[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (isSignUp) {
        if (!name.trim()) {
          setError('Please enter your full name.');
          setLoading(false);
          return;
        }

        if (isNativeApp()) {
          const uVal = validateUsername(username);
          if (!uVal.isValid) {
            setError(uVal.error || 'Please provide a valid username.');
            setLoading(false);
            return;
          }
        } else {
          if (!email.trim() || !email.includes('@')) {
            setError('Please provide a valid email address.');
            setLoading(false);
            return;
          }
        }

        if (pin.trim()) {
          const pVal = validate6DigitPin(pin);
          if (!pVal.isValid) {
            setError(pVal.error || 'PIN must be exactly 6 numeric digits.');
            setLoading(false);
            return;
          }
        }

        // Standard Password Constraints
        if (password.length < 8) {
          setError('Password must be at least 8 characters long.');
          setLoading(false);
          return;
        }
        if (!/[A-Z]/.test(password)) {
          setError('Password must contain at least one uppercase letter (A-Z).');
          setLoading(false);
          return;
        }
        if (!/[a-z]/.test(password)) {
          setError('Password must contain at least one lowercase letter (a-z).');
          setLoading(false);
          return;
        }
        if (!/[0-9]/.test(password)) {
          setError('Password must contain at least one number (0-9).');
          setLoading(false);
          return;
        }
        if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(password)) {
          setError('Password must contain at least one special character (e.g. !@#$%^&*).');
          setLoading(false);
          return;
        }

        const finalCollege = isCustomCollege ? (customCollege.trim() || 'University') : collegeName;

        let finalBackfilledSemesters: AcademicSemester[] | undefined = undefined;
        if (admissionType === 'continuing' && !skipBackfill && currentSemNum > 1) {
          finalBackfilledSemesters = Array.from({ length: currentSemNum - 1 }, (_, i) => i + 1).map((sNum) => {
            const entry = backfillEntries[sNum] || { finalAttendancePct: 80, creditsEarned: 20, sgpa: '8.0' };
            const parsedSgpa = parseFloat(entry.sgpa);
            return {
              id: `sem_${Date.now()}_${sNum}`,
              semesterNumber: sNum,
              title: `Semester ${sNum}`,
              status: 'backfilled' as const,
              finalAttendancePct: Number(entry.finalAttendancePct) || 80,
              creditsEarned: Number(entry.creditsEarned) || 20,
              sgpa: !isNaN(parsedSgpa) && parsedSgpa > 0 ? parsedSgpa : undefined,
            };
          });
        }

        let finalMidSemCatchup: MidSemCatchupData | undefined = undefined;
        if (isPastTermStart && !skipMidSemCatchup) {
          finalMidSemCatchup = {
            attendancePct: Number(midSemAttendancePct) || 80,
            completedTasks: completedTasksList.filter((t) => t.title && t.title.trim()),
            pendingTasks: pendingTasksList.filter((t) => t.title && t.title.trim()),
            conductedExams: conductedExamsList.filter((e) => e.title && e.title.trim()),
          };
        }

        const res = await apiRegister({
          name,
          email: !isNativeApp() ? email.trim() : undefined,
          username: isNativeApp() ? username.trim() : undefined,
          password,
          country,
          collegeName: finalCollege,
          branch: branch.trim() || 'General Studies',
          degreeType: selectedDegreeObj.name,
          semester,
          semesterStartDate,
          classesEndDate,
          collegeMinAttendance,
          personalGoalAttendance,
          targetAttendance: collegeMinAttendance,
          staySignedIn,
          admissionType: currentSemNum > 1 ? admissionType : 'fresh',
          backfilledSemesters: finalBackfilledSemesters,
          midSemCatchup: finalMidSemCatchup,
          pin: pin.trim() || undefined,
          requirePinOnSwitch: Boolean(pin.trim()),
        });

        if (res.success && res.user && res.data) {
          onAuthenticated({ ...res.user, staySignedIn }, res.data);
        } else {
          setError(res.error || 'Failed to register.');
        }
      } else {
        const loginIdentifier = isNativeApp() ? username.trim() : email.trim();
        if (!loginIdentifier || !password) {
          setError(isNativeApp() ? 'Please enter your username and password.' : 'Please enter your email and password.');
          setLoading(false);
          return;
        }

        const res = await apiLogin(loginIdentifier, password, staySignedIn);
        if (res.success && res.user && res.data) {
          onAuthenticated({ ...res.user, staySignedIn }, res.data);
        } else {
          setError(res.error || 'Login failed.');
        }
      }
    } catch (err: any) {
      setError(err.message || 'Authentication error.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadDemo = async () => {
    setError('');
    setLoading(true);
    try {
      const demoUser = getDemoStudentUser();
      const demoData = getDemoStudentData();
      const seededData = await apiSeedDemoUser(demoUser, demoData);
      onAuthenticated(demoUser, seededData);
    } catch (err: any) {
      setError(err?.message || 'Failed to initialize demo schedule.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100 flex flex-col justify-center items-center p-4 sm:p-6 relative overflow-hidden">
      
      {/* Background Glows */}
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-indigo-600/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-purple-600/20 rounded-full blur-3xl pointer-events-none" />

      {/* Main Card Container */}
      <div className={`w-full ${isSignUp && isPastTermStart && !skipMidSemCatchup ? 'max-w-2xl' : 'max-w-xl'} rounded-3xl bg-slate-900/85 backdrop-blur-2xl border border-white/10 p-6 sm:p-8 shadow-2xl relative z-10 my-8 transition-all duration-300`}>
        
        {/* Brand Header */}
        <div className="text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-indigo-600 flex items-center justify-center mx-auto shadow-lg shadow-indigo-500/25 mb-3">
            <GraduationCap className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white">
            Academia<span className="text-indigo-400">Sync</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1 font-medium">
            Smart College Timetable, Safe-Bunk Attendance Engine & Task Hub
          </p>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold mt-2.5 bg-white/5 border border-white/10 text-slate-300">
            {serverMode === 'sqlite' ? (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>🗄️ Embedded SQLite Database (Local)</span>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-sky-400" />
                <span>🟢 Zero-Setup Local Storage Mode</span>
              </>
            )}
          </div>
        </div>

        {/* 1-Click Demo Mode Banner */}
        <div className="mb-6 p-4 rounded-2xl bg-gradient-to-r from-indigo-950/70 via-purple-950/60 to-indigo-950/70 border border-indigo-500/30 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-lg">
          <div className="text-left">
            <span className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Just testing it out?
            </span>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Instant access with a preloaded university schedule (no sign up needed).
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadDemo}
            className="w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md transition-all hover:scale-105 active:scale-95 shrink-0"
          >
            🚀 Try Demo Schedule
          </button>
        </div>

        {/* Tab Switcher: Sign In vs Sign Up */}
        <div className="flex p-1 rounded-2xl bg-white/5 border border-white/5 mb-6">
          <button
            type="button"
            onClick={() => {
              setIsSignUp(false);
              setError('');
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${
              !isSignUp ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            Student Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setIsSignUp(true);
              setError('');
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all ${
              isSignUp ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            New Student Sign Up
          </button>
        </div>

        {/* Inactivity Logout Alert */}
        {showTimeoutAlert && (
          <div className="mb-4 p-3 rounded-2xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-center justify-between gap-2 shadow-lg">
            <div className="flex items-center gap-2">
              <span className="text-base">⏳</span>
              <span>You were automatically signed out due to 10 minutes of inactivity.</span>
            </div>
            <button
              type="button"
              onClick={() => setShowTimeoutAlert(false)}
              className="text-amber-400 hover:text-white text-xs px-2 py-0.5 rounded bg-white/5"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-950/40 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-2">
            <span>⚠️</span>
            <span>{error}</span>
          </div>
        )}

        {/* Saved Profiles Quick Login / Switcher on this Device */}
        {!isSignUp && savedProfiles.length > 0 && !selectedProfileForPin && (
          <div className="mb-6 p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-indigo-400" />
                Saved Student Profiles
              </span>
              <span className="text-[10px] text-indigo-400 font-semibold px-2 py-0.5 rounded-full bg-indigo-500/10 border border-indigo-500/20">
                1-Click Switch
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {savedProfiles.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectSavedProfile(p)}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 hover:bg-indigo-500/15 border border-white/5 hover:border-indigo-500/40 text-left transition-all group"
                >
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center font-black text-sm text-white shadow-md group-hover:scale-105 transition-transform shrink-0">
                    {p.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white truncate group-hover:text-indigo-200">
                      {p.name}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate">
                      {p.branch} • {p.semester}
                    </p>
                  </div>
                  {p.pin && (
                    <span className="text-xs text-amber-400 px-1.5 py-0.5 rounded bg-amber-500/10" title="PIN Protected">
                      🔒
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className="text-center pt-1 border-t border-white/5">
              <span className="text-[11px] text-slate-400">or sign in with email and password below</span>
            </div>
          </div>
        )}

        {/* Selected Profile PIN Prompt */}
        {!isSignUp && selectedProfileForPin && (
          <div className="mb-6 p-5 rounded-2xl bg-indigo-950/60 border border-indigo-500/40 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setSelectedProfileForPin(null);
                  setQuickPinInput('');
                  setPinError('');
                }}
                className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
              <span className="text-xs font-bold text-indigo-300">Quick Switch Unlock</span>
            </div>

            <div className="text-center space-y-1">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center font-black text-lg text-white mx-auto shadow-lg">
                {selectedProfileForPin.name.charAt(0).toUpperCase()}
              </div>
              <h3 className="text-sm font-bold text-white">{selectedProfileForPin.name}</h3>
              <p className="text-xs text-slate-400">Enter your 6-digit PIN to switch to this profile</p>
            </div>

            {pinError && (
              <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-300 text-xs font-semibold text-center">
                {pinError}
              </div>
            )}

            <form onSubmit={handleVerifyQuickPin} className="space-y-3">
              <input
                type="password"
                maxLength={6}
                autoFocus
                placeholder="••••••"
                value={quickPinInput}
                onChange={(e) => {
                  setPinError('');
                  setQuickPinInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                }}
                className="w-48 mx-auto block px-4 py-2 rounded-xl bg-black/40 border border-white/20 text-white font-mono text-xl tracking-[0.5em] text-center focus:outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={loading || quickPinInput.length !== 6}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-lg transition-all"
              >
                {loading ? 'Unlocking...' : 'Unlock Profile'}
              </button>
            </form>
          </div>
        )}

        {/* Auth Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          
          {/* Sign Up Specific Fields */}
          {isSignUp && (
            <>
              {/* Full Name */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Full Name *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    placeholder="e.g. Alex Rivera"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required={isSignUp}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
                  />
                </div>
              </div>

              {/* Country Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-400" />
                  Country of University *
                </label>
                <select
                  value={country}
                  onChange={(e) => handleCountryChange(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:border-indigo-400"
                >
                  {COUNTRIES_UNIVERSITIES.map((c) => (
                    <option key={c.country} value={c.country} className="bg-slate-900">
                      {c.country}
                    </option>
                  ))}
                </select>
              </div>

              {/* University / College Dropdown with Custom option */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-sky-400" />
                    University / College ({country}) *
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsCustomCollege(!isCustomCollege)}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 underline"
                  >
                    {isCustomCollege ? 'Select from list' : 'Type custom college'}
                  </button>
                </div>

                {isCustomCollege ? (
                  <input
                    type="text"
                    placeholder="Type your college/institution name..."
                    value={customCollege}
                    onChange={(e) => setCustomCollege(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
                  />
                ) : (
                  <select
                    value={collegeName}
                    onChange={(e) => {
                      if (e.target.value === 'Other / College Not Listed' || e.target.value === 'Other / Custom University') {
                        setIsCustomCollege(true);
                      } else {
                        setCollegeName(e.target.value);
                      }
                    }}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:border-indigo-400"
                  >
                    {universitiesList.map((uni) => (
                      <option key={uni} value={uni} className="bg-slate-900">
                        {uni}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Degree Program Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-amber-400" />
                  Degree / Program Being Pursued *
                </label>
                <select
                  value={degreeType}
                  onChange={(e) => handleDegreeChange(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:border-indigo-400"
                >
                  <optgroup label="🎓 Bachelor Degrees (Undergraduate)" className="bg-slate-900 font-bold">
                    {DEGREE_PROGRAMS.filter((d) => d.level === 'bachelor').map((d) => (
                      <option key={d.id} value={d.id} className="bg-slate-900 font-normal">
                        {d.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="📜 Master Degrees (Postgraduate)" className="bg-slate-900 font-bold">
                    {DEGREE_PROGRAMS.filter((d) => d.level === 'master').map((d) => (
                      <option key={d.id} value={d.id} className="bg-slate-900 font-normal">
                        {d.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="🔬 Doctorate & Diplomas" className="bg-slate-900 font-bold">
                    {DEGREE_PROGRAMS.filter((d) => d.level === 'doctorate' || d.level === 'diploma').map((d) => (
                      <option key={d.id} value={d.id} className="bg-slate-900 font-normal">
                        {d.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              {/* Branch & Dynamic Semester Selection */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Branch / Major *
                  </label>
                  <div className="relative">
                    <BookOpen className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="text"
                      placeholder="e.g. CSE / IT / Mech"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      required
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs placeholder:text-slate-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Current Semester ({availableSemesters.length} Total)
                  </label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                  >
                    {availableSemesters.map((sem) => (
                      <option key={sem} value={sem} className="bg-slate-900">
                        {sem}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Term / Classes Commencement Date Anchor */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    When do classes start? (Term Commencement)
                  </label>
                  <span className="text-[10px] text-indigo-400 font-mono">Day 1 Anchor</span>
                </div>
                <div className="relative">
                  <Calendar className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="date"
                    value={semesterStartDate}
                    onChange={(e) => setSemesterStartDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Timetable and attendance tracking anchor from this exact date onward (editable anytime after login).
                </p>
              </div>

              {/* Last Date of Regular Classes */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    Classes End Date (Teaching Ends)
                  </label>
                  <span className="text-[10px] text-emerald-400 font-mono">Confirmed Date (±2–5d editable anytime)</span>
                </div>
                <div className="relative">
                  <Calendar className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="date"
                    value={classesEndDate}
                    onChange={(e) => setClassesEndDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Expected last date of regular classes (±2–5 days variation is normal). Treated as true for exact remaining lectures & debarment math — update anytime after login.
                </p>
              </div>

              {/* Dual Attendance Targets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* 1. College Minimum Requirement */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                    College Minimum (%)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[70, 75, 80].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setCollegeMinAttendance(t);
                          if (personalGoalAttendance < t) setPersonalGoalAttendance(t);
                        }}
                        className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-all ${
                          collegeMinAttendance === t
                            ? 'bg-amber-500 text-slate-950 font-black shadow-md'
                            : 'bg-white/5 text-slate-400 hover:text-white'
                        }`}
                      >
                        {t}%
                      </button>
                    ))}
                    <div className="w-14">
                      <input
                        type="number"
                        min="50"
                        max="100"
                        value={collegeMinAttendance}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 75;
                          setCollegeMinAttendance(val);
                          if (personalGoalAttendance < val) setPersonalGoalAttendance(val);
                        }}
                        className="w-full px-1.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs text-center font-bold focus:outline-none"
                      />
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">Debarment criteria set by university.</p>
                </div>

                {/* 2. Personal Attendance Goal */}
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-indigo-400" />
                    Personal Goal (%)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[80, 85, 90, 95].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setPersonalGoalAttendance(Math.max(t, collegeMinAttendance))}
                        className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-all ${
                          personalGoalAttendance === t
                            ? 'bg-indigo-600 text-white font-black shadow-md'
                            : 'bg-white/5 text-slate-400 hover:text-white'
                        }`}
                      >
                        {t}%
                      </button>
                    ))}
                    <div className="w-14">
                      <input
                        type="number"
                        min={collegeMinAttendance}
                        max="100"
                        value={personalGoalAttendance}
                        onChange={(e) => {
                          const val = Math.max(collegeMinAttendance, Number(e.target.value) || collegeMinAttendance);
                          setPersonalGoalAttendance(val);
                        }}
                        className="w-full px-1.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs text-center font-bold focus:outline-none"
                      />
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">Your aspirational attendance goal.</p>
                </div>
              </div>

              {/* Mid-Semester Catch-Up / Calibration (When classes started prior to today) */}
              {isPastTermStart && (
                <div className="p-3.5 rounded-2xl bg-amber-950/40 border border-amber-500/30 space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        Mid-Semester Catch-Up ({elapsedWeeks > 0 ? `${elapsedWeeks} week${elapsedWeeks > 1 ? 's' : ''}` : `${elapsedDays} day${elapsedDays > 1 ? 's' : ''}`} elapsed)
                      </span>
                      <p className="text-[11px] text-slate-300 mt-0.5">
                        Classes started on {semesterStartDate}. Let's calibrate your progress so your safe-bunks and exam goals start accurate.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSkipMidSemCatchup(!skipMidSemCatchup)}
                      className="text-[10px] text-amber-400 hover:text-amber-200 underline font-medium whitespace-nowrap"
                    >
                      {skipMidSemCatchup ? 'Configure Catch-Up' : 'Skip for now'}
                    </button>
                  </div>

                  {!skipMidSemCatchup && (
                    <div className="space-y-4 pt-2 border-t border-amber-500/20">
                      {/* Question 1: Overall Attendance % till now */}
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                          1. What is your approximate attendance percentage till now?
                        </label>
                        <div className="flex items-center gap-2">
                          {[70, 75, 80, 85, 90, 95].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => setMidSemAttendancePct(pct)}
                              className={`flex-1 py-1 rounded-lg text-xs font-bold transition-all ${
                                midSemAttendancePct === pct
                                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                                  : 'bg-white/5 text-slate-400 hover:text-white'
                              }`}
                            >
                              {pct}%
                            </button>
                          ))}
                          <div className="w-16">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={midSemAttendancePct}
                              onChange={(e) => setMidSemAttendancePct(Number(e.target.value) || 0)}
                              className="w-full px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs text-center font-bold focus:outline-none"
                            />
                          </div>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-1">
                          Calibrates your baseline attendance so safe-bunk capacity reflects elapsed lectures.
                        </p>
                      </div>

                      {/* Question 2: Completed / Already Submitted Assignments */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                            <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                            2. Any assignments already submitted / completed?
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setCompletedTasksList([
                                ...completedTasksList,
                                {
                                  title: `Assignment ${completedTasksList.length + 1}`,
                                  dueDate: semesterStartDate,
                                  status: 'completed',
                                },
                              ]);
                            }}
                            className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-semibold"
                          >
                            <Plus className="w-3 h-3" /> Add Completed
                          </button>
                        </div>

                        {completedTasksList.length === 0 ? (
                          <p className="text-[10px] text-slate-400 italic">None added yet. Click above if you have already submitted past lab reports or assignments.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {completedTasksList.map((t, idx) => (
                              <div key={idx} className="flex items-center gap-2 bg-black/40 p-2 rounded-xl border border-white/10">
                                <input
                                  type="text"
                                  placeholder="e.g. Lab Report 1 / Case Study"
                                  value={t.title}
                                  onChange={(e) => {
                                    const updated = [...completedTasksList];
                                    updated[idx].title = e.target.value;
                                    setCompletedTasksList(updated);
                                  }}
                                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                                />
                                <input
                                  type="date"
                                  value={t.dueDate}
                                  onChange={(e) => {
                                    const updated = [...completedTasksList];
                                    updated[idx].dueDate = e.target.value;
                                    setCompletedTasksList(updated);
                                  }}
                                  className="w-32 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none shrink-0"
                                />
                                <button
                                  type="button"
                                  onClick={() => setCompletedTasksList(completedTasksList.filter((_, i) => i !== idx))}
                                  className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-rose-500/10 rounded-lg transition-colors shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Question 3: Pending / Ongoing Assignments Currently Assigned */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                            <ClipboardList className="w-3.5 h-3.5 text-amber-400" />
                            3. Any assignments currently pending or ongoing?
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const inOneWeek = getLocalDateString(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
                              setPendingTasksList([
                                ...pendingTasksList,
                                {
                                  title: `Assignment ${pendingTasksList.length + 1}`,
                                  dueDate: inOneWeek,
                                  priority: 'medium',
                                  status: 'todo',
                                },
                              ]);
                            }}
                            className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold"
                          >
                            <Plus className="w-3 h-3" /> Add Pending
                          </button>
                        </div>

                        {pendingTasksList.length === 0 ? (
                          <p className="text-[10px] text-slate-400 italic">None added yet. Click above to track active homework or project submissions.</p>
                        ) : (
                          <div className="space-y-2">
                            {pendingTasksList.map((t, idx) => (
                              <div key={idx} className="p-2.5 rounded-xl bg-black/40 border border-white/10 space-y-2">
                                <div className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    placeholder="e.g. Operating Systems Paging Problem"
                                    value={t.title}
                                    onChange={(e) => {
                                      const updated = [...pendingTasksList];
                                      updated[idx].title = e.target.value;
                                      setPendingTasksList(updated);
                                    }}
                                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none"
                                  />
                                  <select
                                    value={t.priority || 'medium'}
                                    onChange={(e) => {
                                      const updated = [...pendingTasksList];
                                      updated[idx].priority = e.target.value as TaskPriority;
                                      setPendingTasksList(updated);
                                    }}
                                    className="w-24 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-xs focus:outline-none shrink-0"
                                  >
                                    <option value="low" className="bg-slate-900">Low</option>
                                    <option value="medium" className="bg-slate-900">Medium</option>
                                    <option value="high" className="bg-slate-900">High</option>
                                    <option value="urgent" className="bg-slate-900">Urgent</option>
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => setPendingTasksList(pendingTasksList.filter((_, i) => i !== idx))}
                                    className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-rose-500/10 rounded-lg transition-colors shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <div className="flex items-center gap-2 pt-1 border-t border-white/5">
                                  <input
                                    type="date"
                                    value={t.dueDate}
                                    onChange={(e) => {
                                      const updated = [...pendingTasksList];
                                      updated[idx].dueDate = e.target.value;
                                      setPendingTasksList(updated);
                                    }}
                                    className="w-32 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none shrink-0"
                                  />
                                  <input
                                    type="url"
                                    placeholder="Optional LMS submission link (Classroom / Moodle / Drive)"
                                    value={t.submissionUrl || ''}
                                    onChange={(e) => {
                                      const updated = [...pendingTasksList];
                                      updated[idx].submissionUrl = e.target.value;
                                      setPendingTasksList(updated);
                                    }}
                                    className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-xs focus:outline-none placeholder:text-slate-500"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Question 4: Already Conducted Exams / Tests */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5 flex-wrap gap-1">
                          <label className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-cyan-400" />
                            4. Which exams have already been conducted?
                            {conductedExamsList.length > 0 && (
                              <span className="text-[10px] text-amber-300/80 font-normal">
                                ({conductedExamsList.filter(e => !e.isResultAwaiting && e.marksObtained != null).length} declared, {conductedExamsList.filter(e => e.isResultAwaiting || e.marksObtained == null).length} awaiting)
                              </span>
                            )}
                          </label>
                          <div className="flex items-center gap-1 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                setConductedExamsList([
                                  ...conductedExamsList,
                                  {
                                    title: `CA ${conductedExamsList.filter(e => e.examCategory === 'ca').length + 1}`,
                                    examCategory: 'ca',
                                    examDate: semesterStartDate,
                                    maxMarks: 20,
                                    marksObtained: 18,
                                    isResultAwaiting: false,
                                  },
                                ]);
                              }}
                              className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 font-semibold"
                            >
                              <Plus className="w-3 h-3" /> + Declared CA
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConductedExamsList([
                                  ...conductedExamsList,
                                  {
                                    title: `CA ${conductedExamsList.filter(e => e.examCategory === 'ca').length + 1}`,
                                    examCategory: 'ca',
                                    examDate: semesterStartDate,
                                    maxMarks: 20,
                                    isResultAwaiting: true,
                                  },
                                ]);
                              }}
                              className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold"
                            >
                              <Plus className="w-3 h-3" /> + ⏳ Awaiting CA
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConductedExamsList([
                                  ...conductedExamsList,
                                  {
                                    title: `MTT ${conductedExamsList.filter(e => e.examCategory === 'mtt').length + 1}`,
                                    examCategory: 'mtt',
                                    examDate: semesterStartDate,
                                    maxMarks: 30,
                                    marksObtained: 24,
                                    isResultAwaiting: false,
                                  },
                                ]);
                              }}
                              className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 font-semibold"
                            >
                              <Plus className="w-3 h-3" /> + MTT
                            </button>
                          </div>
                        </div>

                        {conductedExamsList.length === 0 ? (
                          <p className="text-[10px] text-slate-400 italic">None added yet. Click above to log past MTTs, CAs, Quizzes, or Vivas with marks obtained or pending.</p>
                        ) : (
                          <div className="space-y-2">
                            {conductedExamsList.map((e, idx) => (
                              <div key={idx} className="p-2.5 rounded-xl bg-black/40 border border-white/10 space-y-2">
                                {/* Row 1: Title, Category, Delete */}
                                <div className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    placeholder="Exam title (e.g. CA 1, Mid-Term, Viva)"
                                    value={e.title}
                                    onChange={(ev) => {
                                      const updated = [...conductedExamsList];
                                      updated[idx].title = ev.target.value;
                                      setConductedExamsList(updated);
                                    }}
                                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400/50"
                                  />
                                  <select
                                    value={e.examCategory}
                                    onChange={(ev) => {
                                      const updated = [...conductedExamsList];
                                      updated[idx].examCategory = ev.target.value as ExamCategory;
                                      setConductedExamsList(updated);
                                    }}
                                    className="w-24 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-xs focus:outline-none shrink-0"
                                  >
                                    <option value="ca" className="bg-slate-900">CA</option>
                                    <option value="mtt" className="bg-slate-900">MTT</option>
                                    <option value="quiz" className="bg-slate-900">Quiz</option>
                                    <option value="viva" className="bg-slate-900">Viva</option>
                                    <option value="ett" className="bg-slate-900">ETT</option>
                                    <option value="project" className="bg-slate-900">Project</option>
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => setConductedExamsList(conductedExamsList.filter((_, i) => i !== idx))}
                                    className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-rose-500/10 rounded-lg transition-colors shrink-0"
                                    title="Remove exam"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {/* Row 2: Date, Declared / Awaiting Toggle, Marks */}
                                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-between pt-1 border-t border-white/5 text-xs">
                                  <div className="flex items-center gap-2 flex-1 min-w-[140px]">
                                    <input
                                      type="date"
                                      value={e.examDate}
                                      onChange={(ev) => {
                                        const updated = [...conductedExamsList];
                                        updated[idx].examDate = ev.target.value;
                                        setConductedExamsList(updated);
                                      }}
                                      className="w-32 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none shrink-0"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = [...conductedExamsList];
                                        const nextState = !updated[idx].isResultAwaiting;
                                        updated[idx].isResultAwaiting = nextState;
                                        if (nextState) {
                                          updated[idx].marksObtained = undefined;
                                        } else if (updated[idx].marksObtained === undefined) {
                                          updated[idx].marksObtained = Math.round((updated[idx].maxMarks || 20) * 0.85);
                                        }
                                        setConductedExamsList(updated);
                                      }}
                                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all whitespace-nowrap shrink-0 ${
                                        e.isResultAwaiting
                                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                      }`}
                                      title="Toggle whether marks have been declared by faculty"
                                    >
                                      {e.isResultAwaiting ? '⏳ Awaiting' : '✅ Declared'}
                                    </button>
                                  </div>

                                  <div className="flex items-center gap-1.5 ml-auto">
                                    {!e.isResultAwaiting ? (
                                      <>
                                        <span className="text-[10px] text-slate-400 font-medium">Marks:</span>
                                        <input
                                          type="number"
                                          placeholder="Score"
                                          value={e.marksObtained ?? ''}
                                          onChange={(ev) => {
                                            const updated = [...conductedExamsList];
                                            updated[idx].marksObtained = ev.target.value ? Number(ev.target.value) : undefined;
                                            setConductedExamsList(updated);
                                          }}
                                          className="w-14 px-1.5 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs text-center font-bold focus:outline-none"
                                        />
                                        <span className="text-slate-400 text-xs">/</span>
                                      </>
                                    ) : (
                                      <span className="text-[10px] text-amber-400 font-mono">Max:</span>
                                    )}
                                    <input
                                      type="number"
                                      placeholder="Max"
                                      value={e.maxMarks ?? ''}
                                      onChange={(ev) => {
                                        const updated = [...conductedExamsList];
                                        updated[idx].maxMarks = ev.target.value ? Number(ev.target.value) : undefined;
                                        setConductedExamsList(updated);
                                      }}
                                      className="w-14 px-1.5 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-xs text-center font-bold focus:outline-none"
                                    />
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                        <p className="text-[10px] text-slate-400 mt-1">
                          Marks scored feed straight into your CIE:SEE Final Exam target calculations.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* If semester > 1, Ask Fresh/Lateral vs Continuing Student */}
              {currentSemNum > 1 && (
                <div className="p-3.5 rounded-2xl bg-indigo-950/40 border border-indigo-500/30 space-y-3">
                  <div>
                    <span className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-indigo-400" />
                      Admission Status for {semester}
                    </span>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Are you a direct lateral entry student or continuing your degree from earlier semesters?
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAdmissionType('fresh')}
                      className={`p-2.5 rounded-xl text-left border transition-all ${
                        admissionType === 'fresh'
                          ? 'bg-indigo-600/30 border-indigo-500 text-white shadow-sm ring-1 ring-indigo-500'
                          : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-200">🌱 Fresh / Lateral</div>
                      <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                        Starting directly at {semester}. No prior semesters to log.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAdmissionType('continuing')}
                      className={`p-2.5 rounded-xl text-left border transition-all ${
                        admissionType === 'continuing'
                          ? 'bg-indigo-600/30 border-indigo-500 text-white shadow-sm ring-1 ring-indigo-500'
                          : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-200">📚 Continuing Student</div>
                      <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                        Log past semesters (Sem 1 to {currentSemNum - 1}) performance.
                      </div>
                    </button>
                  </div>

                  {admissionType === 'continuing' && (
                    <div className="space-y-2.5 pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-300">
                          Past Semester Performance Records
                        </span>
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer hover:text-white select-none">
                          <input
                            type="checkbox"
                            checked={skipBackfill}
                            onChange={(e) => setSkipBackfill(e.target.checked)}
                            className="rounded bg-white/10 border-white/20 text-indigo-500 focus:ring-0 w-3.5 h-3.5"
                          />
                          Skip for now (fill later in Vault)
                        </label>
                      </div>

                      {!skipBackfill && (
                        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                          {Array.from({ length: currentSemNum - 1 }, (_, i) => i + 1).map((sNum) => {
                            const entry = backfillEntries[sNum] || { finalAttendancePct: 80, creditsEarned: 20, sgpa: '8.0' };
                            return (
                              <div key={sNum} className="p-2.5 rounded-xl bg-slate-900/90 border border-white/10 grid grid-cols-3 gap-2 items-center">
                                <div>
                                  <span className="text-[11px] font-bold text-indigo-300">Sem {sNum}</span>
                                  <span className="block text-[9px] text-slate-400">Archived Record</span>
                                </div>
                                <div>
                                  <label className="block text-[9px] text-slate-400 mb-0.5">Attendance %</label>
                                  <input
                                    type="number"
                                    min="0"
                                    max="100"
                                    value={entry.finalAttendancePct}
                                    onChange={(e) => {
                                      const val = Math.min(100, Math.max(0, parseFloat(e.target.value) || 0));
                                      setBackfillEntries((prev) => ({
                                        ...prev,
                                        [sNum]: { ...entry, finalAttendancePct: val },
                                      }));
                                    }}
                                    className="w-full px-2 py-1 text-xs rounded-lg bg-white/5 border border-white/10 text-white focus:outline-none focus:border-indigo-400"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[9px] text-slate-400 mb-0.5">Credits / SGPA</label>
                                  <div className="flex gap-1">
                                    <input
                                      type="number"
                                      min="0"
                                      placeholder="Cr"
                                      value={entry.creditsEarned}
                                      onChange={(e) => {
                                        const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                                        setBackfillEntries((prev) => ({
                                          ...prev,
                                          [sNum]: { ...entry, creditsEarned: val },
                                        }));
                                      }}
                                      className="w-1/2 px-2 py-1 text-xs rounded-lg bg-white/5 border border-white/10 text-white focus:outline-none focus:border-indigo-400"
                                      title="Credits Earned"
                                    />
                                    <input
                                      type="text"
                                      placeholder="SGPA"
                                      value={entry.sgpa}
                                      onChange={(e) => {
                                        setBackfillEntries((prev) => ({
                                          ...prev,
                                          [sNum]: { ...entry, sgpa: e.target.value },
                                        }));
                                      }}
                                      className="w-1/2 px-2 py-1 text-xs rounded-lg bg-white/5 border border-white/10 text-white focus:outline-none focus:border-indigo-400"
                                      title="Optional SGPA (e.g. 8.2)"
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Email Address (Web Mode) vs Username (Offline Desktop Mode) */}
          {!isNativeApp() ? (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Student Email Address *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="email"
                  placeholder="student@college.edu"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
                />
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-300">
                  Student Username *
                </label>
                <span className="text-[10px] text-indigo-400 font-mono font-bold">Case-Sensitive</span>
              </div>
              <div className="relative">
                <AtSign className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  placeholder={isSignUp ? "e.g. Aarif_99 or _developer" : "Username or legacy email"}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs placeholder:text-slate-500 focus:outline-none focus:border-indigo-400 font-mono"
                />
              </div>

              {/* Live Username Requirement Checklist during Sign Up */}
              {isSignUp && (() => {
                const uVal = validateUsername(username);
                return (
                  <div className="mt-2.5 p-3 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Username Rules (Case-Sensitive)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                      <div className={`flex items-center gap-1.5 transition-colors ${uVal.checks.length ? 'text-emerald-400 font-semibold' : 'text-slate-400'}`}>
                        <span className="w-3.5 h-3.5 flex items-center justify-center rounded-full text-[9px] border border-current">
                          {uVal.checks.length ? '✓' : '•'}
                        </span>
                        <span>6 to 25 Characters</span>
                      </div>
                      <div className={`flex items-center gap-1.5 transition-colors ${uVal.checks.firstChar ? 'text-emerald-400 font-semibold' : 'text-slate-400'}`}>
                        <span className="w-3.5 h-3.5 flex items-center justify-center rounded-full text-[9px] border border-current">
                          {uVal.checks.firstChar ? '✓' : '•'}
                        </span>
                        <span>Starts with letter or _</span>
                      </div>
                      <div className={`flex items-center gap-1.5 transition-colors ${uVal.checks.allowedChars ? 'text-emerald-400 font-semibold' : 'text-slate-400'}`}>
                        <span className="w-3.5 h-3.5 flex items-center justify-center rounded-full text-[9px] border border-current">
                          {uVal.checks.allowedChars ? '✓' : '•'}
                        </span>
                        <span>Only a-z, A-Z, 0-9, _, -, ., ^</span>
                      </div>
                      <div className={`flex items-center gap-1.5 transition-colors ${uVal.checks.noSpaces && uVal.checks.noHash ? 'text-emerald-400 font-semibold' : 'text-slate-400'}`}>
                        <span className="w-3.5 h-3.5 flex items-center justify-center rounded-full text-[9px] border border-current">
                          {uVal.checks.noSpaces && uVal.checks.noHash ? '✓' : '•'}
                        </span>
                        <span>No spaces or '#' symbol</span>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Password */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Password *
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-xs placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-white"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {/* Live Password Constraint Checklist during Sign Up */}
            {isSignUp && (
              <div className="mt-2.5 p-3 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Password Requirements
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                  <div className={`flex items-center gap-1.5 transition-colors ${password.length >= 8 ? 'text-emerald-400 font-semibold' : 'text-slate-400'}`}>
                    <span className="w-3.5 h-3.5 flex items-center justify-center rounded-full text-[9px] border border-current">
                      {password.length >= 8 ? '✓' : '•'}
                    </span>
                    <span>8+ Characters</span>
                  </div>
                  <div className={`flex items-center gap-1.5 transition-colors ${/[A-Z]/.test(password) ? 'text-emerald-400 font-semibold' : 'text-slate-400'}`}>
                    <span className="w-3.5 h-3.5 flex items-center justify-center rounded-full text-[9px] border border-current">
                      {/[A-Z]/.test(password) ? '✓' : '•'}
                    </span>
                    <span>1 Uppercase (A-Z)</span>
                  </div>
                  <div className={`flex items-center gap-1.5 transition-colors ${/[a-z]/.test(password) ? 'text-emerald-400 font-semibold' : 'text-slate-400'}`}>
                    <span className="w-3.5 h-3.5 flex items-center justify-center rounded-full text-[9px] border border-current">
                      {/[a-z]/.test(password) ? '✓' : '•'}
                    </span>
                    <span>1 Lowercase (a-z)</span>
                  </div>
                  <div className={`flex items-center gap-1.5 transition-colors ${/[0-9]/.test(password) ? 'text-emerald-400 font-semibold' : 'text-slate-400'}`}>
                    <span className="w-3.5 h-3.5 flex items-center justify-center rounded-full text-[9px] border border-current">
                      {/[0-9]/.test(password) ? '✓' : '•'}
                    </span>
                    <span>1 Number (0-9)</span>
                  </div>
                  <div className={`flex items-center gap-1.5 sm:col-span-2 transition-colors ${/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(password) ? 'text-emerald-400 font-semibold' : 'text-slate-400'}`}>
                    <span className="w-3.5 h-3.5 flex items-center justify-center rounded-full text-[9px] border border-current">
                      {/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(password) ? '✓' : '•'}
                    </span>
                    <span>1 Special Symbol (!@#$%^&*)</span>
                  </div>
                </div>
              </div>
            )}

            {/* Optional Quick Switch PIN Setup */}
            {isSignUp && (
              <div className="mt-3 p-3 rounded-xl bg-indigo-950/30 border border-indigo-500/20 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                    Quick Switch PIN (Optional)
                  </label>
                  <span className="text-[10px] text-slate-400">6 digits</span>
                </div>
                <input
                  type="password"
                  maxLength={6}
                  placeholder="Set 6-digit PIN for rapid user switching"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-mono tracking-widest text-center text-xs focus:outline-none focus:border-indigo-400 placeholder:text-slate-500 placeholder:tracking-normal"
                />
                <p className="text-[10px] text-slate-400">
                  Allows you to switch between student profiles in 1 second on this computer without re-entering your password.
                </p>
              </div>
            )}
            {/* Stay Signed In Toggle / Desktop Session Badge */}
            {!isNativeApp() ? (
              <label className="flex items-center gap-2 cursor-pointer pt-2 text-xs text-slate-300 hover:text-white transition-colors">
                <input
                  type="checkbox"
                  checked={staySignedIn}
                  onChange={(e) => setStaySignedIn(e.target.checked)}
                  className="w-4 h-4 rounded bg-white/10 border-white/20 text-indigo-600 focus:ring-0"
                />
                <span>Remember me on this computer (disable 10-minute timeout)</span>
              </label>
            ) : (
              <div className="flex items-center gap-1.5 pt-2 text-[11px] text-emerald-400 font-medium select-none">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Desktop Offline App: Permanent Session (never signs out automatically)</span>
              </div>
            )}
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 mt-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] disabled:opacity-60"
          >
            {loading ? (
              <span>Authenticating...</span>
            ) : (
              <>
                <span>{isSignUp ? 'Create My Student Account' : 'Sign In to Dashboard'}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {/* Database / Persistence Badge */}
        <div className="mt-6 pt-5 border-t border-white/10 grid grid-cols-2 gap-2 text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            {serverMode === 'sqlite' ? 'SQLite Engine: academiasync.db' : 'Engine: Local Browser Storage'}
          </span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
            Zero Setup • Works 100% Offline
          </span>
        </div>

      </div>

      <p className="text-xs text-slate-500 mt-2 relative z-10">
        AcademiaSync • Modern University Timetable & Academic Productivity Suite
      </p>

    </div>
  );
}

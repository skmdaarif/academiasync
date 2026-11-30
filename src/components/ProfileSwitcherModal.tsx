import React, { useState, useEffect } from 'react';
import { UserAccount, ThemeKey } from '../types';
import { THEMES } from '../styles/themes';
import { apiVerifyUserCredential } from '../services/api';
import { 
  Users, 
  Lock, 
  CheckCircle2, 
  Plus, 
  X, 
  ArrowLeft,
  GraduationCap,
  Trash2,
  AlertTriangle
} from 'lucide-react';

interface ProfileSwitcherModalProps {
  currentUser: UserAccount;
  allUsers: UserAccount[];
  themeKey?: string;
  onClose: () => void;
  onSwitchUser: (user: UserAccount) => void;
  onAddNewProfile: () => void;
  onDeleteProfile?: (userId: string, credential?: { pin?: string; password?: string }) => Promise<void> | void;
}

export function ProfileSwitcherModal({
  currentUser,
  allUsers,
  themeKey = 'dark-slate',
  onClose,
  onSwitchUser,
  onAddNewProfile,
  onDeleteProfile,
}: ProfileSwitcherModalProps) {
  const theme = THEMES[themeKey as ThemeKey] || THEMES['dark-slate'];

  // State: 'list' (view all profiles) | 'pin' (enter PIN for selected profile) | 'password' (fallback)
  const [viewState, setViewState] = useState<'list' | 'pin' | 'password'>('list');
  const [selectedUser, setSelectedUser] = useState<UserAccount | null>(null);
  const [userToDelete, setUserToDelete] = useState<UserAccount | null>(null);
  const [deleteAuthMode, setDeleteAuthMode] = useState<'pin' | 'password'>('pin');
  const [deleteCredentialInput, setDeleteCredentialInput] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteIsShaking, setDeleteIsShaking] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isShaking, setIsShaking] = useState(false);

  const handleConfirmDeleteProfile = async () => {
    if (!onDeleteProfile || !userToDelete) return;
    const requiresCred = Boolean(userToDelete.pin || userToDelete.hasPassword || userToDelete.passwordHash);
    if (!requiresCred) {
      setIsDeleting(true);
      try {
        await onDeleteProfile(userToDelete.id);
        setUserToDelete(null);
      } catch (err: any) {
        setDeleteError(err.message || 'Deletion failed.');
      } finally {
        setIsDeleting(false);
      }
      return;
    }
    if (!deleteCredentialInput.trim()) {
      setDeleteError(deleteAuthMode === 'pin' ? 'Please enter the 6-digit PIN.' : 'Please enter the password.');
      return;
    }
    setIsDeleting(true);
    setDeleteError('');
    try {
      const cred = deleteAuthMode === 'pin'
        ? { pin: deleteCredentialInput.trim() }
        : { password: deleteCredentialInput.trim() };

      const res = await apiVerifyUserCredential(userToDelete.id, cred);
      if (res.success) {
        await onDeleteProfile(userToDelete.id, cred);
        setUserToDelete(null);
      } else {
        setDeleteError(res.error || 'Incorrect PIN or Password.');
        setDeleteIsShaking(true);
        setTimeout(() => setDeleteIsShaking(false), 600);
      }
    } catch (err: any) {
      setDeleteError(err.message || 'Authorization failed.');
      setDeleteIsShaking(true);
      setTimeout(() => setDeleteIsShaking(false), 600);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSelectProfile = (user: UserAccount) => {
    setErrorMessage('');
    setPinInput('');
    setPasswordInput('');

    if (user.id === currentUser.id) {
      onClose();
      return;
    }

    if (user.pin && user.requirePinOnSwitch !== false) {
      setSelectedUser(user);
      setViewState('pin');
    } else {
      onSwitchUser(user);
      onClose();
    }
  };

  const handleKeypadPress = (digit: string) => {
    if (pinInput.length >= 6) return;
    setErrorMessage('');
    const nextPin = pinInput + digit;
    setPinInput(nextPin);

    // Auto-verify on 6th digit
    if (nextPin.length === 6 && selectedUser) {
      verifyPin(nextPin, selectedUser);
    }
  };

  const handleBackspace = () => {
    setPinInput((prev) => prev.slice(0, -1));
    setErrorMessage('');
  };

  const verifyPin = (pin: string, user: UserAccount) => {
    if (user.pin === pin) {
      onSwitchUser(user);
      onClose();
    } else {
      setIsShaking(true);
      setErrorMessage('Incorrect PIN. Please try again.');
      setTimeout(() => {
        setIsShaking(false);
        setPinInput('');
      }, 600);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !passwordInput.trim()) return;
    setErrorMessage('');

    const res = await apiVerifyUserCredential(selectedUser.id, { password: passwordInput });
    if (res.success) {
      onSwitchUser(selectedUser);
      onClose();
    } else {
      setErrorMessage(res.error || 'Invalid password.');
    }
  };

  // Listen to physical keyboard for PIN entry
  useEffect(() => {
    if (viewState !== 'pin') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleKeypadPress(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Escape') {
        setViewState('list');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewState, pinInput, selectedUser]);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div 
        className="w-full max-w-md rounded-3xl border shadow-2xl relative overflow-hidden transition-all duration-300"
        style={{
          backgroundColor: theme.headerBg,
          borderColor: theme.cardBorder,
        }}
      >
        {/* Top Header */}
        <div className="p-6 pb-4 border-b border-white/5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {viewState !== 'list' ? (
              <button
                type="button"
                onClick={() => {
                  setViewState('list');
                  setPinInput('');
                  setErrorMessage('');
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors mr-1"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            ) : (
              <div className="w-9 h-9 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center">
                <Users className="w-5 h-5 text-indigo-400" />
              </div>
            )}
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-white">
                {viewState === 'list' 
                  ? 'Switch Student Profile' 
                  : viewState === 'pin' 
                  ? 'Enter Security PIN' 
                  : 'Verify Password'}
              </h3>
              <p className="text-[11px] text-slate-400">
                {viewState === 'list' 
                  ? 'Select an account on this computer' 
                  : `Unlocking ${selectedUser?.name}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* VIEW 1: PROFILE LIST */}
        {viewState === 'list' && (
          <div className="p-6 space-y-3">
            <div className="max-h-72 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
              {allUsers.map((u) => {
                const isActive = u.id === currentUser.id;
                const initials = u.name
                  .split(' ')
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase();

                return (
                  <div
                    key={u.id}
                    className={`w-full p-3.5 rounded-2xl border text-left transition-all flex items-center justify-between group ${
                      isActive 
                        ? 'bg-indigo-600/15 border-indigo-500/40 shadow-sm' 
                        : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/5 hover:border-white/10'
                    }`}
                  >
                    <div 
                      onClick={() => handleSelectProfile(u)}
                      className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                    >
                      <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-sm text-white shrink-0 shadow-md ${
                        isActive ? 'bg-gradient-to-tr from-indigo-600 to-indigo-400' : 'bg-gradient-to-tr from-slate-700 to-slate-600 group-hover:from-indigo-600 group-hover:to-indigo-500'
                      }`}>
                        {initials || <GraduationCap className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-sm text-white truncate">
                            {u.name}
                          </span>
                          {u.username && (
                            <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                              @{u.username}
                            </span>
                          )}
                          {u.pin ? (
                            <span title="Protected by 6-digit PIN">
                              <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {u.degreeType || 'Student'} • {u.semester || 'Semester 1'}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 pl-2 flex items-center gap-2">
                      {isActive ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold text-emerald-400 bg-emerald-950/40 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" /> Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSelectProfile(u)}
                          className="px-2.5 py-1 rounded-xl text-xs font-semibold text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 transition-colors"
                        >
                          Switch →
                        </button>
                      )}

                      {onDeleteProfile && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteCredentialInput('');
                            setDeleteError('');
                            setDeleteAuthMode(u.pin ? 'pin' : 'password');
                            setUserToDelete(u);
                          }}
                          className="p-1.5 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 transition-colors"
                          title={`Permanently delete profile for ${u.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Actions */}
            <div className="pt-2 border-t border-white/5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAddNewProfile();
                }}
                className="w-full py-2.5 px-3 rounded-xl text-xs font-bold text-indigo-300 bg-indigo-600/10 hover:bg-indigo-600/20 border border-indigo-500/20 hover:border-indigo-500/40 transition-all flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4 text-indigo-400" />
                Add Another Student / Profile
              </button>
            </div>
          </div>
        )}

        {/* VIEW 2: PIN ENTRY KEYPAD */}
        {viewState === 'pin' && selectedUser && (
          <div className="p-6 flex flex-col items-center">
            {/* User Badge */}
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-indigo-600 to-indigo-400 flex items-center justify-center font-black text-lg text-white shadow-lg mb-2">
              {selectedUser.name
                .split(' ')
                .map((n) => n[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </div>
            <h4 className="font-bold text-sm text-white">{selectedUser.name}</h4>
            <p className="text-[11px] text-slate-400 mb-4">Enter 6-digit PIN to switch profile</p>

            {/* 6 Circular PIN Dots */}
            <div className={`flex items-center gap-3 mb-5 ${isShaking ? 'animate-bounce' : ''}`}>
              {[0, 1, 2, 3, 4, 5].map((index) => {
                const isFilled = pinInput.length > index;
                return (
                  <div
                    key={index}
                    className={`w-4 h-4 rounded-full border-2 transition-all duration-200 ${
                      isFilled
                        ? 'bg-amber-400 border-amber-400 shadow-md shadow-amber-400/30 scale-110'
                        : 'border-white/20 bg-white/5'
                    }`}
                  />
                );
              })}
            </div>

            {errorMessage && (
              <p className="text-xs text-rose-400 font-semibold mb-3">
                {errorMessage}
              </p>
            )}

            {/* 3x4 Numeric Keypad */}
            <div className="grid grid-cols-3 gap-2.5 w-60 mb-4">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => handleKeypadPress(digit)}
                  className="h-12 rounded-2xl bg-white/5 hover:bg-white/10 active:bg-indigo-600/30 text-white font-bold text-lg border border-white/5 transition-all flex items-center justify-center shadow-sm"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPinInput('')}
                className="h-12 rounded-2xl text-[11px] font-semibold text-slate-400 hover:text-white hover:bg-white/5 transition-colors flex items-center justify-center"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => handleKeypadPress('0')}
                className="h-12 rounded-2xl bg-white/5 hover:bg-white/10 active:bg-indigo-600/30 text-white font-bold text-lg border border-white/5 transition-all flex items-center justify-center shadow-sm"
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                className="h-12 rounded-2xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-white/5 transition-colors flex items-center justify-center"
              >
                ⌫
              </button>
            </div>

            {/* Password Fallback */}
            <button
              type="button"
              onClick={() => setViewState('password')}
              className="text-xs text-indigo-400 hover:text-indigo-300 font-medium transition-colors"
            >
              Forgot PIN? Use Account Password →
            </button>
          </div>
        )}

        {/* VIEW 3: PASSWORD FALLBACK */}
        {viewState === 'password' && selectedUser && (
          <form onSubmit={handlePasswordSubmit} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Enter password for {selectedUser.name}
              </label>
              <input
                type="password"
                placeholder="Account password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                autoFocus
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:border-indigo-400"
              />
              {errorMessage && (
                <p className="text-xs text-rose-400 font-semibold mt-1.5">{errorMessage}</p>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setViewState('pin')}
                className="flex-1 py-2 rounded-xl text-xs font-bold text-slate-300 bg-white/5 border border-white/10 hover:bg-white/10"
              >
                Back to PIN
              </button>
              <button
                type="submit"
                className="flex-1 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 shadow-lg shadow-indigo-600/30"
              >
                Unlock Profile
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Delete Profile Confirmation Sub-Modal */}
      {userToDelete && (
        <div className="fixed inset-0 z-60 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-sm rounded-3xl p-6 border border-rose-500/40 shadow-2xl relative bg-slate-950 text-white space-y-4">
            <div className="w-11 h-11 rounded-2xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <Trash2 className="w-5 h-5" />
            </div>

            <div>
              <h4 className="text-base font-bold text-white">
                Delete Profile: {userToDelete.name}?
              </h4>
              <p className="text-xs text-rose-200/80 mt-1 leading-relaxed">
                This will permanently delete this student account {userToDelete.username ? `(@${userToDelete.username})` : ''} and all its courses, timetable slots, attendance records, tasks, and exams from this computer.
              </p>
              <p className="text-[11px] text-rose-400 font-semibold mt-1">
                ⚠️ This action cannot be undone.
              </p>
            </div>

            {/* Credential Authorization Input */}
            {(userToDelete.pin || userToDelete.hasPassword || userToDelete.passwordHash) ? (
            <div className={`p-3 rounded-2xl bg-white/5 border border-white/10 space-y-2 transition-all ${
              deleteIsShaking ? 'animate-bounce border-rose-500/60 bg-rose-950/30' : ''
            }`}>
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    {deleteAuthMode === 'pin' ? 'Enter 6-Digit PIN to Authorize *' : 'Enter Password to Authorize *'}
                  </span>
                </label>
                {userToDelete.pin && (userToDelete.hasPassword || userToDelete.passwordHash) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteAuthMode(deleteAuthMode === 'pin' ? 'password' : 'pin');
                      setDeleteCredentialInput('');
                      setDeleteError('');
                    }}
                    className="text-[10px] text-indigo-400 hover:text-indigo-300 font-semibold"
                  >
                    {deleteAuthMode === 'pin' ? 'Use Password' : 'Use PIN'}
                  </button>
                )}
              </div>

              {deleteAuthMode === 'pin' ? (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••••"
                  value={deleteCredentialInput}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setDeleteCredentialInput(cleaned);
                    setDeleteError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && deleteCredentialInput.trim() && !isDeleting) {
                      e.preventDefault();
                      handleConfirmDeleteProfile();
                    }
                  }}
                  autoFocus
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-center font-mono tracking-widest text-base focus:outline-none focus:border-rose-400"
                />
              ) : (
                <input
                  type="password"
                  placeholder="Enter account password"
                  value={deleteCredentialInput}
                  onChange={(e) => {
                    setDeleteCredentialInput(e.target.value);
                    setDeleteError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && deleteCredentialInput.trim() && !isDeleting) {
                      e.preventDefault();
                      handleConfirmDeleteProfile();
                    }
                  }}
                  autoFocus
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs focus:outline-none focus:border-rose-400"
                />
              )}

              {deleteError && (
                <p className="text-[11px] font-semibold text-rose-400 flex items-center gap-1">
                  <span>⚠️</span> {deleteError}
                </p>
              )}
            </div>
            ) : (
              <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                No PIN or password is configured on this demo/legacy profile. Confirm below to remove it cleanly.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setUserToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting || (Boolean(userToDelete.pin || userToDelete.hasPassword || userToDelete.passwordHash) && !deleteCredentialInput.trim())}
                onClick={handleConfirmDeleteProfile}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 disabled:opacity-50 disabled:cursor-not-allowed shadow-md transition-colors flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {isDeleting ? 'Verifying...' : 'Authorize & Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

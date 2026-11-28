/**
 * Username & Security PIN Validation Engine
 * 
 * Rules for Username (Offline Desktop Mode):
 * 1. Only letter (a-z, A-Z) or underscore (_) allowed as the first character.
 *    Numbers (0-9) and other symbols cannot be the first character.
 * 2. Allowed body characters: a-z, A-Z, 0-9, and _, -, ., ^
 * 3. # and spaces are strictly excluded.
 * 4. Length: strictly 6 to 25 characters inclusive.
 * 5. Case-sensitive exact matching.
 * 
 * Rules for PIN:
 * 1. Exactly 6 numeric digits (0-9).
 */

export const USERNAME_REGEX = /^[a-zA-Z_][a-zA-Z0-9_\.\^-]{5,24}$/;

export interface UsernameValidationResult {
  isValid: boolean;
  error?: string;
  checks: {
    length: boolean;          // 6-25 characters
    firstChar: boolean;       // starts with letter or '_'
    allowedChars: boolean;    // only a-z, A-Z, 0-9, _, -, ., ^
    noSpaces: boolean;        // no spaces
    noHash: boolean;          // no #
  };
}

export function validateUsername(username: string): UsernameValidationResult {
  const raw = username || '';
  const noSpaces = !/\s/.test(raw);
  const noHash = !/#/.test(raw);
  const length = raw.length >= 6 && raw.length <= 25;
  const firstChar = /^[a-zA-Z_]/.test(raw);
  const allowedChars = /^[a-zA-Z0-9_\.\^-]+$/.test(raw);

  const isValid = noSpaces && noHash && length && firstChar && allowedChars;

  let error: string | undefined;
  if (!raw) {
    error = 'Username is required.';
  } else if (!noSpaces) {
    error = 'Username cannot contain spaces.';
  } else if (!noHash) {
    error = 'Special symbol "#" is not permitted in username.';
  } else if (!firstChar) {
    error = 'First character must be a letter (A-Z, a-z) or an underscore (_). Numbers and other symbols are not allowed as the first character.';
  } else if (!allowedChars) {
    error = 'Only letters, numbers, and symbols (_, -, ., ^) are allowed.';
  } else if (!length) {
    error = 'Username must be between 6 and 25 characters in length.';
  }

  return {
    isValid,
    error,
    checks: {
      length,
      firstChar,
      allowedChars,
      noSpaces,
      noHash,
    },
  };
}

export function validate6DigitPin(pin: string): { isValid: boolean; error?: string } {
  if (!pin) return { isValid: true };
  const clean = pin.trim();
  if (!/^\d{6}$/.test(clean)) {
    return { isValid: false, error: 'PIN must be exactly 6 numeric digits.' };
  }
  return { isValid: true };
}

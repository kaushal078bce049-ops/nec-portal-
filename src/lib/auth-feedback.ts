import { z } from 'zod';

export const signInCredentials = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.').max(200, 'That password is too long.'),
});

export const newAccountCredentials = signInCredentials.extend({
  password: z.string().min(10, 'Use at least 10 characters.').max(200, 'That password is too long.'),
});

type AuthFailure = { message: string; status?: number; code?: string };

export function isAuthUnavailable(error: AuthFailure): boolean {
  return error.status === 0
    || (error.status !== undefined && error.status >= 500)
    || /fetch failed|failed to fetch|network|enotfound|timeout|timed out/i.test(error.message);
}

export function authFailureMessage(error: AuthFailure): string {
  if (isAuthUnavailable(error)) {
    return 'Account services are temporarily unavailable. The server cannot reach its authentication backend. '
      + 'Please try again later; changing your password will not fix this.';
  }
  if (error.status === 429 || /rate_limit|too many/i.test(error.code ?? error.message)) {
    return 'Too many authentication attempts. Please wait a few minutes and try again.';
  }
  if (error.code === 'email_not_confirmed') {
    return 'Please confirm your email using the link in your inbox before signing in. '
      + 'Contact the administrator if the confirmation email did not arrive.';
  }
  if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message)) {
    return 'That email and password do not match.';
  }
  console.error('[auth] request failed', { code: error.code, status: error.status });
  return 'Account services could not complete this request. Please try again or contact the administrator.';
}

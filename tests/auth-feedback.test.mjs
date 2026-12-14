import assert from 'node:assert/strict';
import test from 'node:test';

import {
  authFailureMessage,
  newAccountCredentials,
  signInCredentials,
} from '../src/lib/auth-feedback.ts';

test('existing shorter passwords can sign in without weakening signup requirements', () => {
  const credentials = { email: 'student@example.com', password: 'older123' };
  assert.equal(signInCredentials.safeParse(credentials).success, true);
  assert.equal(newAccountCredentials.safeParse(credentials).success, false);
  assert.equal(signInCredentials.safeParse({ ...credentials, password: '' }).success, false);
});

test('backend outages are not reported as incorrect passwords', () => {
  for (const error of [
    { message: 'fetch failed', status: 0 },
    { message: 'Service unavailable', status: 503 },
    { message: 'Network request failed' },
  ]) {
    assert.match(authFailureMessage(error), /temporarily unavailable/);
    assert.doesNotMatch(authFailureMessage(error), /do not match/);
  }
});

test('invalid credentials, unconfirmed email and throttling have distinct remedies', () => {
  assert.match(authFailureMessage({ code: 'invalid_credentials', message: 'Invalid login credentials', status: 400 }), /do not match/);
  assert.match(authFailureMessage({ code: 'email_not_confirmed', message: 'Email not confirmed', status: 400 }), /confirm your email/);
  assert.match(authFailureMessage({ message: 'Too many requests', status: 429 }), /wait a few minutes/);
});

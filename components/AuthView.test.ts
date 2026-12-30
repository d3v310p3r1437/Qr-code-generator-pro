import { describe, expect, it } from 'vitest';
import { linkErrorMessage, newPasswordErrorMessage, resetLinkErrorMessage, resetRequestErrorMessage, signupErrorMessage } from './AuthView';

describe('sign-up messages', () => {
  it('explains an expired or refused link from the address', () => {
    expect(linkErrorMessage('#error=access_denied&error_code=otp_expired&error_description=x', '')).toMatch(/хугацаа дууссан/);
    expect(linkErrorMessage('', '?error=access_denied')).toMatch(/зөвшөөрөл/);
    expect(linkErrorMessage('#access_token=abc', '')).toBeNull();
    expect(linkErrorMessage('', '')).toBeNull();
  });

  it('never says whether an address already has an account', () => {
    expect(signupErrorMessage({ code: 'weak_password' })).toMatch(/сул/);
    expect(signupErrorMessage({ code: 'signup_disabled' })).toMatch(/хаалттай/);
    expect(signupErrorMessage({ code: 'user_already_exists', status: 422 })).toBe('Бүртгүүлж чадсангүй. Дахин оролдоно уу.');
    expect(signupErrorMessage({ status: 429 })).toMatch(/Хэт олон/);
  });
});

describe('password reset messages', () => {
  it('answers a reset request the same way for known and unknown addresses', () => {
    expect(resetRequestErrorMessage({ code: 'user_not_found', status: 400 })).toBeNull();
    expect(resetRequestErrorMessage({ status: 422 })).toBeNull();
    expect(resetRequestErrorMessage({ code: 'over_email_send_rate_limit', status: 429 })).toMatch(/Хэт олон/);
    expect(resetRequestErrorMessage({ name: 'AuthRetryableFetchError' })).toMatch(/Сүлжээ/);
  });

  it('explains why a new password was refused', () => {
    expect(newPasswordErrorMessage({ code: 'same_password' })).toMatch(/хуучнаасаа өөр/);
    expect(newPasswordErrorMessage({ code: 'weak_password' })).toMatch(/сул/);
    expect(newPasswordErrorMessage({ status: 401 })).toMatch(/Шинэ холбоос/);
  });

  it('turns an expired reset link into a reset message', () => {
    expect(resetLinkErrorMessage('#error=access_denied&error_code=otp_expired', '')).toMatch(/Шинэ холбоос авна уу/);
    expect(resetLinkErrorMessage('#access_token=abc&type=recovery', '')).toBeNull();
  });
});

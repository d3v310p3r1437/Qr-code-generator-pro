import { describe, expect, it } from 'vitest';
import { linkErrorMessage, signupErrorMessage } from './AuthView';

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

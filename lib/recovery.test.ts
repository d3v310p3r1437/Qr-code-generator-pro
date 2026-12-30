import { describe, expect, it, vi } from 'vitest';
import { recovery, recoveryFromUrl } from './recovery';

describe('password reset link', () => {
  it('spots a Supabase recovery link with a token', () => {
    expect(recoveryFromUrl('#access_token=abc&refresh_token=x&type=recovery')).toBe(true);
    expect(recoveryFromUrl('#type=recovery')).toBe(false);
    expect(recoveryFromUrl('#access_token=abc&type=signup')).toBe(false);
    expect(recoveryFromUrl('#error=access_denied&error_code=otp_expired')).toBe(false);
    expect(recoveryFromUrl('')).toBe(false);
  });

  it('lets the reset form open only after Supabase confirms the link', () => {
    const seen = vi.fn();
    const off = recovery.subscribe(seen);
    expect(recovery.get()).toBe('none');
    recovery.confirm();
    expect(recovery.get()).toBe('confirmed');
    recovery.clear();
    expect(recovery.get()).toBe('none');
    expect(seen).toHaveBeenCalledTimes(2);
    off();
    recovery.confirm();
    expect(seen).toHaveBeenCalledTimes(2);
    recovery.clear();
  });
});

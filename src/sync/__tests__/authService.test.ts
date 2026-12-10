import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ configured: true, getSession: vi.fn(), updateUser: vi.fn(), signUp: vi.fn() }));
vi.mock('../supabaseClient', () => ({
  get supabase() { return mock.configured ? { auth: mock } : null; },
}));
import { setAccountPassword } from '../authService';

describe('adding a password to the signed-in Google account', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mock.configured = true;
    mock.getSession.mockResolvedValue({ data: { session: { user: { id: 'google-user' } } }, error: null });
    mock.updateUser.mockResolvedValue({ data: { user: { id: 'google-user', email: 'person@gmail.com' } }, error: null });
  });

  it('updates only the current user password, preserving its ID and password whitespace', async () => {
    const result = await setAccountPassword('google-user', ' password with spaces ');
    expect(result.data.user?.id).toBe('google-user');
    expect(mock.updateUser).toHaveBeenCalledExactlyOnceWith({ password: ' password with spaces ' });
    expect(mock.signUp).not.toHaveBeenCalled();
  });

  it.each([null, { user: { id: 'another-account' } }])('rejects a missing or switched session: %j', async session => {
    mock.getSession.mockResolvedValue({ data: { session }, error: null });
    expect((await setAccountPassword('google-user', 'secret')).error).toBeTruthy();
    expect(mock.updateUser).not.toHaveBeenCalled();
  });

  it('propagates session errors without changing a password', async () => {
    const error = new Error('Session expired');
    mock.getSession.mockResolvedValue({ data: { session: null }, error });
    expect((await setAccountPassword('google-user', 'secret')).error).toBe(error);
    expect(mock.updateUser).not.toHaveBeenCalled();
  });

  it('returns password policy or reauthentication errors for the form to handle', async () => {
    const error = { code: 'reauthentication_needed', message: 'Reauthentication required' };
    mock.updateUser.mockResolvedValue({ data: { user: null }, error });
    expect((await setAccountPassword('google-user', 'secret')).error).toBe(error);
  });

  it('is safe when Supabase is not configured', async () => {
    mock.configured = false;
    expect((await setAccountPassword('google-user', 'secret')).error).toBeTruthy();
    expect(mock.getSession).not.toHaveBeenCalled();
    expect(mock.updateUser).not.toHaveBeenCalled();
  });
});

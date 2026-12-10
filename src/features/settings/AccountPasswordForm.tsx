import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { useAuthSync } from '@/contexts/AuthSyncContext';

export function AccountPasswordForm({ userId, email }: { userId: string; email: string }) {
  const { setAccountPassword, isOnline } = useAuthSync();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const submitting = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || !isOnline || !password || !confirmation) return;
    if (password !== confirmation) {
      setMessage({ text: 'Hai lần nhập mật khẩu chưa khớp.', error: true });
      return;
    }
    submitting.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const { data, error } = await setAccountPassword(userId, password);
      if (error) throw error;
      if (!data.user || data.user.id !== userId) throw new Error('Không xác nhận được tài khoản. Vui lòng đăng nhập lại rồi thử.');
      if (!mounted.current) return;
      setPassword('');
      setConfirmation('');
      setMessage({ text: `Đã lưu mật khẩu. Bạn có thể đăng nhập bằng ${email} và mật khẩu vừa đặt, hoặc tiếp tục dùng Google.`, error: false });
    } catch (error) {
      if (!mounted.current) return;
      const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
      setMessage({
        text: code === 'reauthentication_needed' || code === 'reauthentication_not_valid'
          ? 'Vui lòng đăng nhập lại bằng Google rồi thử lưu mật khẩu.'
          : error instanceof Error ? error.message : 'Chưa lưu được mật khẩu. Vui lòng thử lại.',
        error: true,
      });
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const inputClass = 'w-full min-h-11 lg:min-h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-sm outline-none';
  return (
    <form onSubmit={event => void submit(event)} aria-label="Thiết lập mật khẩu đăng nhập email" className="pt-3 border-t border-[var(--border)] space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Đăng nhập bằng email và mật khẩu</h3>
        <p className="text-xs text-[var(--muted-text)] mt-1">Thiết lập mật khẩu riêng cho Cadence để dùng cùng tài khoản và dữ liệu hiện có. Bạn vẫn có thể đăng nhập Google.</p>
      </div>
      <label className="block text-xs font-medium space-y-1.5">
        <span>Email tài khoản</span>
        <input type="email" name="username" autoComplete="username" value={email} readOnly className={inputClass} />
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block text-xs font-medium space-y-1.5">
          <span>Mật khẩu mới cho Cadence</span>
          <input type="password" name="new-password" autoComplete="new-password" required disabled={busy} value={password} onChange={event => { setPassword(event.target.value); setMessage(null); }} className={inputClass} />
        </label>
        <label className="block text-xs font-medium space-y-1.5">
          <span>Nhập lại mật khẩu mới</span>
          <input type="password" name="confirm-password" autoComplete="new-password" required disabled={busy} value={confirmation} onChange={event => { setConfirmation(event.target.value); setMessage(null); }} className={inputClass} />
        </label>
      </div>
      {!isOnline && <p className="text-xs text-[var(--muted-text)]">Cần kết nối mạng để thiết lập mật khẩu.</p>}
      {message && <p role={message.error ? 'alert' : 'status'} className={`text-xs ${message.error ? 'text-[var(--rose)]' : 'text-[var(--green)]'}`}>{message.text}</p>}
      <Button type="submit" size="sm" disabled={busy || !isOnline || !password || !confirmation}>{busy ? 'Đang lưu mật khẩu...' : 'Lưu mật khẩu'}</Button>
    </form>
  );
}

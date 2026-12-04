import { Component, type ReactNode } from 'react';
import { exportBackupJson } from '../engines/backupEngine';

/** Preserve access to a backup if pre-existing local data fails to render. */
export class DataErrorBoundary extends Component<{ userId: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  private download = async () => {
    const data = await exportBackupJson(this.props.userId);
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'cadence-recovery.json';
    link.click();
    URL.revokeObjectURL(url);
  };
  render() {
    return this.state.failed ? <main role="alert">
      <p>Không thể hiển thị dữ liệu Cadence. Dữ liệu cục bộ vẫn được giữ nguyên.</p>
      <button onClick={() => void this.download()}>Tải bản sao dữ liệu</button>
      <button onClick={() => window.location.reload()}>Tải lại</button>
    </main> : this.props.children;
  }
}

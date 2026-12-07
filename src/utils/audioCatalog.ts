import type { AlarmTone, FocusPreset } from '../types/audio';

export const ALARM_TONES: ReadonlyArray<{ id: AlarmTone; label: string }> = [
  { id: 'classic', label: 'Chuông đồng hồ' },
  { id: 'digital', label: 'Chuông điện tử' },
  { id: 'chime', label: 'Chuông ngân' },
];

export const FOCUS_PRESETS: ReadonlyArray<{ id: FocusPreset; label: string; description: string }> = [
  { id: 'off', label: 'Tắt', description: 'Không phát nhạc nền' },
  { id: 'rain', label: 'Mưa', description: 'Mưa đều, không tiếng sấm' },
  { id: 'ocean', label: 'Sóng biển', description: 'Nhịp sóng nhẹ' },
  { id: 'brown', label: 'Brown noise', description: 'Tiếng nền trầm, đều' },
  { id: 'lofi', label: 'Lo-fi', description: 'Nhịp chậm, hợp âm ấm' },
  { id: 'piano', label: 'Piano', description: 'Giai điệu nhẹ, không lời' },
  { id: 'ambient', label: 'Ambient', description: 'Lớp âm kéo dài, thư giãn' },
];

export const audioAssetUrl = (name: string) => `${import.meta.env.BASE_URL}audio/${name}.mp3`;

import type { AlarmTone, FocusPreset } from '../types/audio';
import { audioAssetUrl } from './audioCatalog';

interface Playback { source: AudioBufferSourceNode; gain: GainNode }
interface AudioStatus {
  ready: boolean;
  alarmPlaying: boolean;
  focusPlaying: boolean;
  previewPlaying: boolean;
  error: string | null;
}

class AudioPlayer {
  private context: AudioContext | null = null;
  private alarm: Playback | null = null;
  private focus: Playback | null = null;
  private preview: Playback | null = null;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private alarmKey = '';
  private focusKey = '';
  private alarmGeneration = 0;
  private focusGeneration = 0;
  private previewGeneration = 0;
  private listeners = new Set<() => void>();
  private status: AudioStatus = { ready: false, alarmPlaying: false, focusPlaying: false, previewPlaying: false, error: null };

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.status;
  private publish(patch: Partial<AudioStatus>) {
    if (Object.entries(patch).every(([key, value]) => this.status[key as keyof AudioStatus] === value)) return;
    this.status = { ...this.status, ...patch };
    this.listeners.forEach(listener => listener());
  }

  unlock = async (): Promise<boolean> => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Unsupported audio');
      if (!this.context) {
        this.context = new AudioCtx();
        this.context.onstatechange = () => this.publish({ ready: this.context?.state === 'running' });
      }
      if (this.context.state !== 'running') await this.context.resume();
      const ready = this.context.state === 'running';
      this.publish({ ready, error: ready ? null : 'Bấm Bật âm thanh để cho phép trình duyệt phát.' });
      return ready;
    } catch {
      this.publish({ ready: false, error: 'Chưa bật được âm thanh. Hãy bấm Bật âm thanh để thử lại.' });
      return false;
    }
  };

  private load(name: string): Promise<AudioBuffer> {
    const cached = this.buffers.get(name);
    if (cached) return cached;
    const context = this.context!;
    const promise = fetch(audioAssetUrl(name)).then(response => {
      if (!response.ok) throw new Error('Audio file unavailable');
      return response.arrayBuffer();
    }).then(bytes => context.decodeAudioData(bytes)).catch(error => {
      this.buffers.delete(name);
      throw error;
    });
    this.buffers.set(name, promise);
    if (this.buffers.size > 4) this.buffers.delete(this.buffers.keys().next().value!);
    return promise;
  }

  private play(buffer: AudioBuffer, volume: number, fadeSec: number): Playback {
    const context = this.context!;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer; source.loop = true;
    gain.gain.setValueAtTime(0, context.currentTime);
    gain.gain.linearRampToValueAtTime(volume, context.currentTime + fadeSec);
    source.connect(gain).connect(context.destination);
    source.start();
    return { source, gain };
  }

  private stop(playback: Playback | null, fadeSec = 0.08) {
    if (!playback || !this.context) return;
    const now = this.context.currentTime;
    playback.gain.gain.cancelScheduledValues(now);
    playback.gain.gain.setValueAtTime(playback.gain.gain.value, now);
    playback.gain.gain.linearRampToValueAtTime(0, now + fadeSec);
    try { playback.source.stop(now + fadeSec); } catch { /* Already stopped at its deadline. */ }
    playback.source.onended = () => { playback.source.disconnect(); playback.gain.disconnect(); };
  }

  stopAlarm = () => {
    this.alarmGeneration++; this.alarmKey = '';
    this.stop(this.alarm); this.alarm = null;
    this.publish({ alarmPlaying: false });
  };

  setAlarm = async (tone: AlarmTone, volume: number, deadline: number | null, leaseUntil: number) => {
    if (!deadline || deadline <= Date.now() || leaseUntil <= Date.now() || volume <= 0 || !this.status.ready) { this.stopAlarm(); return; }
    const key = `${tone}/${deadline}`;
    if (key === this.alarmKey) {
      this.alarm?.gain.gain.setTargetAtTime(volume, this.context!.currentTime, 0.08);
      this.alarm?.source.stop(this.context!.currentTime + Math.max(0, (Math.min(deadline, leaseUntil) - Date.now()) / 1000));
      return;
    }
    this.stopAlarm(); this.stopPreview(); this.stopFocus();
    this.alarmKey = key;
    const generation = ++this.alarmGeneration;
    try {
      let buffer: AudioBuffer;
      try { buffer = await this.load(`alarm-${tone}`); }
      catch { buffer = this.fallbackAlarm(); }
      if (generation !== this.alarmGeneration || Math.min(deadline, leaseUntil) <= Date.now() || !this.status.ready) { if (generation === this.alarmGeneration) this.alarmKey = ''; return; }
      const playback = this.play(buffer, volume, 1.5);
      this.alarm = playback;
      // The audio clock stops playback even when JavaScript timers are throttled.
      playback.source.stop(this.context!.currentTime + Math.min(60, (Math.min(deadline, leaseUntil) - Date.now()) / 1000));
      playback.source.onended = () => {
        playback.source.disconnect(); playback.gain.disconnect();
        if (this.alarm === playback) {
          this.alarm = null; this.alarmKey = '';
          this.publish({ alarmPlaying: false });
        }
      };
      this.publish({ alarmPlaying: true, error: null });
    } catch {
      this.alarmKey = '';
      this.publish({ error: 'Không phát được chuông. Thông báo vẫn được giữ bên dưới.' });
    }
  };

  private fallbackAlarm(): AudioBuffer {
    const context = this.context!;
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / context.sampleRate, beat = t % 0.5;
      data[i] = beat < 0.2 ? Math.sin(t * Math.PI * 2 * 660) * Math.sin(beat / 0.2 * Math.PI) * 0.22 : 0;
    }
    return buffer;
  }

  stopFocus = () => {
    this.focusGeneration++; this.focusKey = '';
    this.stop(this.focus, 0.2); this.focus = null;
    this.publish({ focusPlaying: false });
  };

  setFocus = async (preset: FocusPreset, volume: number, enabled: boolean, leaseUntil: number) => {
    if (!enabled || preset === 'off' || volume <= 0 || leaseUntil <= Date.now() || !this.status.ready || this.alarmKey || this.preview) { this.stopFocus(); return; }
    if (this.focusKey === preset) {
      this.focus?.gain.gain.setTargetAtTime(volume, this.context!.currentTime, 0.12);
      this.focus?.source.stop(this.context!.currentTime + Math.max(0, (leaseUntil - Date.now()) / 1000));
      return;
    }
    this.stopFocus(); this.focusKey = preset;
    const generation = ++this.focusGeneration;
    try {
      const buffer = await this.load(`focus-${preset}`);
      if (generation !== this.focusGeneration || this.alarmKey || leaseUntil <= Date.now() || !this.status.ready) { if (generation === this.focusGeneration) this.focusKey = ''; return; }
      const playback = this.play(buffer, volume, 0.5);
      this.focus = playback;
      playback.source.stop(this.context!.currentTime + Math.max(0, (leaseUntil - Date.now()) / 1000));
      playback.source.onended = () => {
        playback.source.disconnect(); playback.gain.disconnect();
        if (this.focus === playback) { this.focus = null; this.focusKey = ''; this.publish({ focusPlaying: false }); }
      };
      this.publish({ focusPlaying: true, error: null });
    } catch {
      if (generation !== this.focusGeneration) return;
      this.focusKey = '';
      this.publish({ error: 'Không tải được nhạc Focus. Kết nối mạng và thử phát lại để tải bản offline.' });
    }
  };

  stopPreview = () => {
    this.previewGeneration++;
    this.stop(this.preview); this.preview = null;
    this.publish({ previewPlaying: false });
  };

  previewAlarm = async (tone: AlarmTone, volume: number) => {
    this.stopPreview();
    const generation = ++this.previewGeneration;
    if (!(await this.unlock()) || this.alarmKey || generation !== this.previewGeneration) return;
    this.stopFocus();
    try {
      const buffer = await this.load(`alarm-${tone}`).catch(() => this.fallbackAlarm());
      if (generation !== this.previewGeneration || this.alarmKey) return;
      const playback = this.play(buffer, volume, 0.2);
      this.preview = playback;
      playback.source.stop(this.context!.currentTime + 4);
      playback.source.onended = () => {
        playback.source.disconnect(); playback.gain.disconnect();
        if (this.preview === playback) { this.preview = null; this.publish({ previewPlaying: false }); }
      };
      this.publish({ previewPlaying: true });
    } catch { this.publish({ error: 'Không phát được âm thanh thử.' }); }
  };

  playReminder = async () => {
    if (!this.status.ready || this.alarmKey) return;
    const context = this.context!, oscillator = context.createOscillator(), gain = context.createGain();
    oscillator.frequency.value = 660;
    gain.gain.setValueAtTime(0.001, context.currentTime);
    gain.gain.linearRampToValueAtTime(0.08, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.4);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(); oscillator.stop(context.currentTime + 0.42);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  };

  stopAll = () => { this.stopAlarm(); this.stopFocus(); this.stopPreview(); };
}

export const audioPlayer = new AudioPlayer();
export function playTaskCompleteChime(): void { void audioPlayer.playReminder(); }

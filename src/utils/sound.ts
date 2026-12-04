function playToneSequence(
  notes: ReadonlyArray<{ freq: number; delay: number; duration: number }>,
): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const baseTime = ctx.currentTime;

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, baseTime + note.delay);

      gain.gain.setValueAtTime(0.001, baseTime + note.delay);
      gain.gain.exponentialRampToValueAtTime(
        0.08,
        baseTime + note.delay + 0.02,
      );
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        baseTime + note.delay + note.duration,
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(baseTime + note.delay);
      osc.stop(baseTime + note.delay + note.duration + 0.02);
    }

    const totalMs =
      Math.max(...notes.map((n) => n.delay + n.duration)) * 1000 + 150;
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, totalMs);
  } catch {
    // Ignore audio context errors when autoplay policy blocks playback
  }
}

export function playTaskCompleteChime(): void {
  playToneSequence([
    { freq: 587.33, delay: 0, duration: 0.14 },
    { freq: 880, delay: 0.11, duration: 0.24 },
  ]);
}

export function playPomodoroChime(): void {
  playToneSequence([
    { freq: 523.25, delay: 0, duration: 0.15 },
    { freq: 659.25, delay: 0.14, duration: 0.15 },
    { freq: 783.99, delay: 0.28, duration: 0.28 },
  ]);
}

export function playStretchChime(): void {
  playToneSequence([
    { freq: 440, delay: 0, duration: 0.18 },
    { freq: 554.37, delay: 0.18, duration: 0.18 },
    { freq: 659.25, delay: 0.36, duration: 0.3 },
  ]);
}

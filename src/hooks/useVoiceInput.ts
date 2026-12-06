import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceLang } from '@/types/models';

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<SpeechRecognitionResultLike> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;
type VoiceStatus = 'idle' | 'starting' | 'listening' | 'stopped' | 'error';

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed':
    'Trình duyệt chưa có quyền Micro. Hãy cấp quyền Micro cho trang web trong Cài đặt trình duyệt / Android rồi thử lại.',
  'service-not-allowed':
    'Trình duyệt không cho phép dịch vụ nhận giọng nói. Thử mở trang trực tiếp trong Chrome và bật Speech Services by Google.',
  'audio-capture':
    'Không thu được âm thanh từ micro (micro đang bị ứng dụng khác chiếm hoặc bị tắt). Đóng app khác rồi thử lại.',
  network:
    'Không kết nối được dịch vụ nhận giọng nói. Kiểm tra mạng, VPN hoặc DNS chặn rồi thử lại.',
  'no-speech':
    'Chưa nhận được lời nói. Bấm micro và nói ngay sau khi hiện Đang nghe.',
  'language-not-supported':
    'Dịch vụ trên máy chưa hỗ trợ ngôn ngữ đã chọn. Thử đổi VI/EN.',
  'service-aborted':
    'Micro vẫn hoạt động nhưng dịch vụ giọng nói Google trên máy đang chặn/lỗi. Bạn có thể bấm nút micro ngay trên bàn phím điện thoại để đọc nhanh, hoặc bật Speech Services by Google trong Cài đặt Android.',
  aborted:
    'Phiên nhận giọng nói bị ngắt trước khi bắt đầu. Bạn có thể dùng nút micro trên bàn phím điện thoại để nhập giọng nói.',
  'start-failed':
    'Chrome kết thúc phiên trước khi bật nhận giọng nói. Bạn có thể dùng nút micro trên bàn phím điện thoại hoặc mở trực tiếp trong Chrome.',
};

export interface UseVoiceInputOptions {
  lang: VoiceLang;
  isOnline: boolean;
  onTranscript: (text: string, isFinal: boolean) => void;
}

export function useVoiceInput({ lang, isOnline, onTranscript }: UseVoiceInputOptions) {
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const generationRef = useRef(0);
  const isStoppingRef = useRef(false);
  const stopTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const lastStartAtRef = useRef(0);
  const statusRef = useRef<VoiceStatus>('idle');
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const isSupported = getSpeechRecognitionCtor() !== null;
  const disabledReason = !isSupported
    ? 'Trình duyệt không hỗ trợ Voice'
    : !isOnline
      ? 'Voice cần kết nối mạng'
      : null;

  const setVoiceStatus = useCallback((next: VoiceStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const clearStopTimer = useCallback(() => {
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const stopListening = useCallback(
    (discardResult = false) => {
      clearRetryTimer();
      const recognition = recognitionRef.current;
      if (!recognition) {
        if (statusRef.current === 'starting') {
          generationRef.current += 1;
          setVoiceStatus('stopped');
        }
        return;
      }
      // Detach before stopping: old end/error events must not clear a new session.
      // Keep onresult alive until end so stop() can deliver its final transcript.
      recognitionRef.current = null;
      isStoppingRef.current = true;
      clearStopTimer();
      stopTimerRef.current = window.setTimeout(() => {
        isStoppingRef.current = false;
        stopTimerRef.current = null;
      }, 800);

      if (discardResult) {
        generationRef.current += 1;
        recognition.onresult = null;
      }
      recognition.onstart = null;
      recognition.onerror = null;
      recognition.onend = () => {
        clearStopTimer();
        isStoppingRef.current = false;
        recognition.onresult = null;
      };
      setVoiceStatus('stopped');
      try {
        if (discardResult && recognition.abort) {
          recognition.abort();
        } else {
          recognition.stop();
        }
      } catch {
        clearStopTimer();
        isStoppingRef.current = false;
        recognition.onresult = null;
      }
    },
    [clearRetryTimer, clearStopTimer, setVoiceStatus],
  );

  useEffect(() => {
    if (!isOnline) stopListening(true);
  }, [isOnline, stopListening]);

  useEffect(
    () => () => {
      generationRef.current += 1;
      clearStopTimer();
      clearRetryTimer();
      isStoppingRef.current = false;
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (!recognition) return;
      recognition.onstart =
        recognition.onresult =
        recognition.onerror =
        recognition.onend =
          null;
      try {
        if (recognition.abort) recognition.abort();
        else recognition.stop();
      } catch {
        /* already ended */
      }
    },
    [clearRetryTimer, clearStopTimer],
  );

  const startAttempt = useCallback(
    (generation: number, allowRecovery: boolean, useInterim: boolean) => {
      if (!isOnlineRef.current || recognitionRef.current || isStoppingRef.current) return;
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) return;

      let recognition: SpeechRecognitionLike;
      try {
        recognition = new Ctor();
      } catch {
        setErrorCode('start-failed');
        setVoiceStatus('error');
        return;
      }

      recognitionRef.current = recognition;
      let started = false;
      let receivedText = false;
      let handedOffToRecovery = false;
      recognition.lang = lang;
      recognition.interimResults = useInterim;
      recognition.continuous = false;

      const fail = (code: string) => {
        if (generationRef.current !== generation) return;
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
        recognition.onresult = null;
        setErrorCode(code);
        setVoiceStatus('error');
      };

      const primeMicAndRetry = async (fallbackCode: string) => {
        handedOffToRecovery = true;
        recognitionRef.current = null;
        recognition.onstart = null;
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;

        const mediaDevices =
          typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
        if (!mediaDevices?.getUserMedia) {
          setErrorCode(fallbackCode);
          setVoiceStatus('error');
          return;
        }

        try {
          // Prime Android Chrome / PWA audio permission & routing once, then release immediately.
          const stream = await mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((track) => track.stop());
        } catch (err) {
          if (generationRef.current !== generation) return;
          const name = err instanceof DOMException ? err.name : '';
          if (
            name === 'NotAllowedError' ||
            name === 'PermissionDeniedError' ||
            name === 'SecurityError'
          ) {
            setErrorCode('not-allowed');
          } else if (
            name === 'NotReadableError' ||
            name === 'TrackStartError' ||
            name === 'NotFoundError' ||
            name === 'DevicesNotFoundError' ||
            name === 'AbortError'
          ) {
            setErrorCode('audio-capture');
          } else {
            setErrorCode(fallbackCode);
          }
          setVoiceStatus('error');
          return;
        }

        if (generationRef.current !== generation || !isOnlineRef.current) return;

        clearRetryTimer();
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          if (generationRef.current !== generation || !isOnlineRef.current) return;
          // Retry once without interimResults to avoid Android SpeechService buffer abort quirks.
          startAttempt(generation, false, false);
        }, 180);
      };

      recognition.onstart = () => {
        if (recognitionRef.current !== recognition) return;
        started = true;
        setVoiceStatus('listening');
      };

      recognition.onresult = (event) => {
        // A manually stopped session may still deliver a final result, but it
        // must not overwrite a newer recording.
        if (generationRef.current !== generation) return;
        const finalParts: string[] = [];
        const interimParts: string[] = [];
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const part = result[0]?.transcript?.trim();
          if (!part) continue;
          if (result.isFinal) {
            if (finalParts[finalParts.length - 1] !== part) {
              finalParts.push(part);
            }
          } else if (interimParts[interimParts.length - 1] !== part) {
            interimParts.push(part);
          }
        }
        const finalText = finalParts.join(' ');
        const interimText = interimParts.join(' ');
        const combined =
          finalText && interimText
            ? interimText.startsWith(finalText)
              ? interimText
              : `${finalText} ${interimText}`
            : finalText || interimText;
        const trimmed = combined.trim();
        if (trimmed) {
          receivedText = true;
          onTranscriptRef.current(
            trimmed,
            interimParts.length === 0 && finalParts.length > 0,
          );
        }
      };

      recognition.onerror = (event) => {
        const code = event?.error ?? 'unknown';
        if (code === 'aborted' && receivedText) {
          if (recognitionRef.current !== recognition) return;
          recognitionRef.current = null;
          recognition.onresult = null;
          setVoiceStatus('stopped');
          return;
        }
        if (
          allowRecovery &&
          !started &&
          (code === 'aborted' || code === 'start-failed')
        ) {
          void primeMicAndRetry(code);
          return;
        }
        if (!allowRecovery && !started && code === 'aborted') {
          fail('service-aborted');
          return;
        }
        fail(code);
      };

      recognition.onend = () => {
        clearStopTimer();
        isStoppingRef.current = false;
        if (handedOffToRecovery || recognitionRef.current !== recognition) return;
        recognition.onresult = null;
        if (!receivedText) {
          if (allowRecovery && !started) {
            void primeMicAndRetry('start-failed');
            return;
          }
          fail(started ? 'no-speech' : allowRecovery ? 'start-failed' : 'service-aborted');
          return;
        }
        recognitionRef.current = null;
        setVoiceStatus('stopped');
      };

      try {
        recognition.start();
      } catch (error) {
        fail(
          error instanceof DOMException && error.name === 'NotAllowedError'
            ? 'not-allowed'
            : 'start-failed',
        );
      }
    },
    [clearRetryTimer, clearStopTimer, lang, setVoiceStatus],
  );

  const startListening = useCallback(() => {
    if (!isOnline || recognitionRef.current || isStoppingRef.current) return;
    clearRetryTimer();
    const generation = ++generationRef.current;
    lastStartAtRef.current = Date.now();
    setErrorCode(null);
    setVoiceStatus('starting');
    startAttempt(generation, true, true);
  }, [clearRetryTimer, isOnline, setVoiceStatus, startAttempt]);

  const toggleListening = useCallback(() => {
    if (isStoppingRef.current) return;
    if (recognitionRef.current || statusRef.current === 'starting') {
      if (statusRef.current === 'starting' && Date.now() - lastStartAtRef.current < 350) {
        return;
      }
      stopListening(false);
    } else {
      startListening();
    }
  }, [startListening, stopListening]);

  return {
    isSupported,
    isListening: status === 'listening',
    isStarting: status === 'starting',
    status,
    errorCode,
    errorMessage: errorCode
      ? ERROR_MESSAGES[errorCode] ??
        'Không thể nhận giọng nói. Bạn có thể dùng nút micro trên bàn phím điện thoại để nhập.'
      : null,
    disabledReason,
    startListening,
    stopListening,
    toggleListening,
  };
}

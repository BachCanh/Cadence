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
  'not-allowed': 'Chrome đã chặn nhận giọng nói. Kiểm tra quyền micro của trang và quyền Micro của Chrome trong Cài đặt Android.',
  'service-not-allowed': 'Chrome không cho phép dịch vụ nhận giọng nói. Thử mở trang trực tiếp trong Chrome và kiểm tra dịch vụ nhận giọng nói của thiết bị.',
  'audio-capture': 'Không thu được âm thanh từ micro. Đóng ứng dụng đang dùng micro rồi thử lại.',
  network: 'Không kết nối được dịch vụ nhận giọng nói. Kiểm tra mạng, VPN hoặc DNS chặn rồi thử lại.',
  'no-speech': 'Chưa nhận được lời nói. Bấm micro và nói ngay sau khi hiện Đang nghe.',
  'language-not-supported': 'Dịch vụ không hỗ trợ ngôn ngữ đã chọn. Thử đổi VI/EN.',
  aborted: 'Phiên nhận giọng nói đã bị hủy. Bấm micro để thử lại.',
  'start-failed': 'Chrome kết thúc phiên trước khi bật nhận giọng nói. Thử mở trang trực tiếp trong Chrome rồi bấm micro.',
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
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const isSupported = getSpeechRecognitionCtor() !== null;
  const disabledReason = !isSupported ? 'Trình duyệt không hỗ trợ Voice'
    : !isOnline ? 'Voice cần kết nối mạng' : null;

  const stopListening = useCallback((discardResult = false) => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    // Detach before stopping: old end/error events must not clear a new session.
    // Keep onresult alive until end so stop() can deliver its final transcript.
    recognitionRef.current = null;
    if (discardResult) {
      generationRef.current += 1;
      recognition.onresult = null;
    }
    recognition.onstart = null;
    recognition.onerror = null;
    recognition.onend = () => { recognition.onresult = null; };
    setStatus('stopped');
    try { recognition.stop(); } catch { recognition.onresult = null; }
  }, []);

  useEffect(() => { if (!isOnline) stopListening(true); }, [isOnline, stopListening]);
  useEffect(() => () => {
    generationRef.current += 1;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (!recognition) return;
    recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
    try { if (recognition.abort) recognition.abort(); else recognition.stop(); } catch { /* already ended */ }
  }, []);

  const startListening = useCallback(() => {
    if (!isOnline || recognitionRef.current) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    const generation = ++generationRef.current;
    setErrorCode(null);
    setStatus('starting');
    let recognition: SpeechRecognitionLike;
    try { recognition = new Ctor(); } catch {
      setErrorCode('start-failed'); setStatus('error'); return;
    }
    recognitionRef.current = recognition;
    let started = false;
    let receivedText = false;
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.continuous = false;
    const fail = (code: string) => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      recognition.onresult = null;
      setErrorCode(code);
      setStatus('error');
    };
    recognition.onstart = () => {
      if (recognitionRef.current !== recognition) return;
      started = true;
      setStatus('listening');
    };
    recognition.onresult = event => {
      // A manually stopped session may still deliver a final result, but it
      // must not overwrite a newer recording.
      if (generationRef.current !== generation) return;
      let combined = '';
      let isFinal = false;
      for (let i = 0; i < event.results.length; i++) {
        combined += event.results[i][0].transcript;
        if (event.results[i].isFinal) isFinal = true;
      }
      if (combined.trim()) {
        receivedText = true;
        onTranscriptRef.current(combined.trim(), isFinal);
      }
    };
    recognition.onerror = event => fail(event?.error ?? 'unknown');
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognition.onresult = null;
      if (!receivedText) { fail(started ? 'no-speech' : 'start-failed'); return; }
      recognitionRef.current = null;
      setStatus('stopped');
    };
    try { recognition.start(); } catch (error) {
      fail(error instanceof DOMException && error.name === 'NotAllowedError' ? 'not-allowed' : 'start-failed');
    }
  }, [isOnline, lang]);

  const toggleListening = useCallback(() => {
    if (recognitionRef.current) stopListening(); else startListening();
  }, [startListening, stopListening]);

  return {
    isSupported, isListening: status === 'listening', isStarting: status === 'starting',
    status, errorCode,
    errorMessage: errorCode ? ERROR_MESSAGES[errorCode] ?? 'Không thể nhận giọng nói. Thử mở trang trực tiếp trong Chrome rồi thử lại.' : null,
    disabledReason, startListening, stopListening, toggleListening,
  };
}

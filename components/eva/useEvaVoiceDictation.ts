"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

export type EvaVoiceState =
  | "idle"
  | "requesting_permission"
  | "recording"
  | "transcribing"
  | "error";

export const MAX_VOICE_SECONDS = 45;
const MIN_SPEECH_DURATION_MS = 600;
const SILENCE_PEAK_RMS_THRESHOLD = 0.012;
const SPEECH_ACTIVE_RMS_THRESHOLD = 0.018;
const INITIAL_SILENCE_CUTOFF_MS = 9_000;
const TRAILING_SILENCE_CUTOFF_MS = 5_500;
const TARGET_SAMPLE_RATE = 16_000;

function writeWavString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function encodeMonoPcm16Wav(
  samples: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE
): Blob {
  const numSamples = samples.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  writeWavString(view, 0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeWavString(view, 8, "WAVE");
  writeWavString(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeWavString(view, 36, "data");
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(
      offset,
      clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
      true
    );
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

async function decodeAndResampleTo16kMono(blob: Blob): Promise<{
  wavBlob: Blob;
  peakRms: number;
}> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const tempCtx = new AudioCtx();

  try {
    const decoded = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
    const targetLength = Math.max(
      1,
      Math.ceil(decoded.duration * TARGET_SAMPLE_RATE)
    );
    const offlineCtx = new OfflineAudioContext(
      1,
      targetLength,
      TARGET_SAMPLE_RATE
    );
    const source = offlineCtx.createBufferSource();
    source.buffer = decoded;
    source.connect(offlineCtx.destination);
    source.start(0);

    const rendered = await offlineCtx.startRendering();
    const channelData = rendered.getChannelData(0);

    // Compute peak RMS across 50ms windows to detect silence reliably
    const windowSize = Math.max(1, Math.floor(TARGET_SAMPLE_RATE * 0.05));
    let peakRms = 0;
    for (let i = 0; i < channelData.length; i += windowSize) {
      let sumSq = 0;
      const end = Math.min(channelData.length, i + windowSize);
      for (let j = i; j < end; j++) {
        const s = channelData[j];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, end - i));
      if (rms > peakRms) peakRms = rms;
    }

    return {
      wavBlob: encodeMonoPcm16Wav(channelData, TARGET_SAMPLE_RATE),
      peakRms,
    };
  } finally {
    await tempCtx.close().catch(() => {});
  }
}

export type EvaMicPermissionState = "unknown" | "prompt" | "granted" | "denied";

export interface UseEvaVoiceDictationOptions {
  onTranscript: (text: string, forceSend: boolean) => void;
  languageHint?: "auto" | "en" | "hi";
}

export function useEvaVoiceDictation({
  onTranscript,
  languageHint = "auto",
}: UseEvaVoiceDictationOptions) {
  const isSupported = useSyncExternalStore(
    () => () => {},
    () =>
      typeof window !== "undefined" &&
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== "undefined",
    () => false
  );

  const [voiceState, setVoiceState] = useState<EvaVoiceState>("idle");
  const [micPermission, setMicPermission] =
    useState<EvaMicPermissionState>("unknown");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const frequencyDataRef = useRef<Uint8Array>(new Uint8Array(64));
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const livePeakRmsRef = useRef<number>(0);
  const hasSpokenRef = useRef<boolean>(false);
  const lastSpeechAtRef = useRef<number>(0);
  const forceSendRef = useRef<boolean>(true);
  const lastLevelUpdateRef = useRef<number>(0);
  const cancelledRef = useRef<boolean>(false);
  const transcribeAbortRef = useRef<AbortController | null>(null);

  const cleanupHardware = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors during cleanup
      }
    }
    recorderRef.current = null;

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    frequencyDataRef.current.fill(0);
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    if (!isSupported || !navigator.permissions?.query) return;
    let mounted = true;
    let permStatus: PermissionStatus | null = null;

    navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (!mounted) return;
        permStatus = status;
        setMicPermission(status.state as EvaMicPermissionState);
        status.onchange = () => {
          if (!mounted) return;
          const next = status.state as EvaMicPermissionState;
          setMicPermission(next);
          if (next === "granted") {
            setVoiceNotice(null);
            setVoiceState((prev) => (prev === "error" ? "idle" : prev));
          }
        };
      })
      .catch(() => {
        // Safari/unsupported Permissions API falls back gracefully to getUserMedia
      });

    return () => {
      mounted = false;
      if (permStatus) permStatus.onchange = null;
      cancelledRef.current = true;
      transcribeAbortRef.current?.abort();
      cleanupHardware();
    };
  }, [cleanupHardware, isSupported]);

  const stopAndTranscribe = useCallback((forceSend = true) => {
    if (recorderRef.current && recorderRef.current.state === "recording") {
      cancelledRef.current = false;
      forceSendRef.current = forceSend;
      recorderRef.current.stop();
    }
  }, []);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    cleanupHardware();
    setElapsedSeconds(0);
    setVoiceState("idle");
  }, [cleanupHardware]);

  const clearNotice = useCallback(() => {
    setVoiceNotice(null);
  }, []);

  const startRecording = useCallback(async () => {
    if (!isSupported) {
      setVoiceNotice("Voice dictation is not supported in this browser.");
      return;
    }

    if (typeof window !== "undefined" && !window.isSecureContext) {
      setVoiceNotice("Microphone access requires HTTPS or localhost.");
      setVoiceState("error");
      return;
    }

    setVoiceNotice(null);
    setElapsedSeconds(0);
    cancelledRef.current = false;
    livePeakRmsRef.current = 0;
    hasSpokenRef.current = false;
    lastSpeechAtRef.current = 0;
    forceSendRef.current = true;
    chunksRef.current = [];

    // Pre-check Permissions API when available so denied state gives clear recovery instructions
    let queriedState: EvaMicPermissionState = micPermission;
    if (navigator.permissions?.query) {
      try {
        const status = await navigator.permissions.query({
          name: "microphone" as PermissionName,
        });
        queriedState = status.state as EvaMicPermissionState;
        setMicPermission(queriedState);
      } catch {
        // Ignore browsers that do not support microphone permission query
      }
    }

    if (queriedState === "denied") {
      setVoiceNotice(
        "Microphone access is blocked in your browser. Click the site settings icon in the address bar → Allow Microphone, then click Retry."
      );
      setVoiceState("error");
      return;
    }

    setVoiceState("requesting_permission");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      if (cancelledRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      setMicPermission("granted");
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);

      const freqBuffer = new Uint8Array(analyser.frequencyBinCount);
      frequencyDataRef.current = freqBuffer;
      const timeDomainBuffer = new Float32Array(analyser.fftSize);

      const preferredMimeTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      const supportedMime = preferredMimeTypes.find((m) =>
        MediaRecorder.isTypeSupported(m)
      );

      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        const durationMs = Date.now() - startedAtRef.current;
        const recordedChunks = chunksRef.current;
        const mime = recorder.mimeType || "audio/webm";
        const peakLiveRms = livePeakRmsRef.current;

        cleanupHardware();
        setElapsedSeconds(0);

        if (cancelledRef.current) {
          setVoiceState("idle");
          return;
        }

        if (
          durationMs < MIN_SPEECH_DURATION_MS ||
          recordedChunks.length === 0 ||
          peakLiveRms < SILENCE_PEAK_RMS_THRESHOLD * 0.5
        ) {
          setVoiceNotice("No speech detected");
          setVoiceState("idle");
          return;
        }

        setVoiceState("transcribing");
        try {
          const rawBlob = new Blob(recordedChunks, { type: mime });
          let uploadBlob: Blob = rawBlob;
          let uploadName = "voice-note.webm";

          try {
            const { wavBlob, peakRms } =
              await decodeAndResampleTo16kMono(rawBlob);
            if (peakRms < SILENCE_PEAK_RMS_THRESHOLD) {
              setVoiceNotice("No speech detected");
              setVoiceState("idle");
              return;
            }
            uploadBlob = wavBlob;
            uploadName = "voice-note.wav";
          } catch {
            // Fallback to raw recorded blob if browser decodeAudioData fails
          }

          const formData = new FormData();
          formData.append("audio", uploadBlob, uploadName);
          formData.append("languageHint", languageHint);

          const abortController = new AbortController();
          transcribeAbortRef.current = abortController;

          const res = await fetch("/api/eva/transcribe", {
            method: "POST",
            body: formData,
            signal: abortController.signal,
          });

          const data = (await res.json().catch(() => ({}))) as {
            transcript?: string;
            error?: string;
          };

          if (!res.ok) {
            throw new Error(
              data.error || "Unable to transcribe audio. Please try again."
            );
          }

          const clean = (data.transcript || "").trim();
          if (!clean) {
            setVoiceNotice("No speech detected");
            setVoiceState("idle");
            return;
          }

          setVoiceState("idle");
          onTranscript(clean, forceSendRef.current);
        } catch (err: unknown) {
          if (err instanceof DOMException && err.name === "AbortError") {
            setVoiceState("idle");
            return;
          }
          setVoiceNotice(
            err instanceof Error
              ? err.message
              : "Voice transcription failed. Please try again."
          );
          setVoiceState("error");
        } finally {
          transcribeAbortRef.current = null;
        }
      };

      startedAtRef.current = Date.now();
      lastSpeechAtRef.current = startedAtRef.current;
      setVoiceState("recording");
      recorder.start(250);

      // 60fps analyser loop
      const updateAnalyser = () => {
        if (cancelledRef.current || !analyser) return;
        analyser.getByteFrequencyData(
          freqBuffer as unknown as Uint8Array<ArrayBuffer>
        );
        analyser.getFloatTimeDomainData(
          timeDomainBuffer as unknown as Float32Array<ArrayBuffer>
        );

        let sumSq = 0;
        for (let i = 0; i < timeDomainBuffer.length; i++) {
          const s = timeDomainBuffer[i];
          sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / timeDomainBuffer.length);
        if (rms > livePeakRmsRef.current) {
          livePeakRmsRef.current = rms;
        }
        if (rms >= SPEECH_ACTIVE_RMS_THRESHOLD) {
          hasSpokenRef.current = true;
          lastSpeechAtRef.current = Date.now();
        }

        const now = performance.now();
        if (now - lastLevelUpdateRef.current >= 66) {
          lastLevelUpdateRef.current = now;
          const normalized = Math.min(1, rms * 6.5);
          setAudioLevel(normalized);
        }

        rafRef.current = requestAnimationFrame(updateAnalyser);
      };
      rafRef.current = requestAnimationFrame(updateAnalyser);

      // Timer + silent production token-saving auto-cutoff guards
      timerRef.current = window.setInterval(() => {
        const nowMs = Date.now();
        const elapsedMs = nowMs - startedAtRef.current;
        const secs = Math.floor(elapsedMs / 1000);
        setElapsedSeconds(Math.min(MAX_VOICE_SECONDS, secs));

        if (!hasSpokenRef.current && elapsedMs >= INITIAL_SILENCE_CUTOFF_MS) {
          cancelRecording();
          setVoiceNotice("No speech detected");
          return;
        }

        if (
          hasSpokenRef.current &&
          nowMs - lastSpeechAtRef.current >= TRAILING_SILENCE_CUTOFF_MS
        ) {
          stopAndTranscribe(true);
          return;
        }

        if (secs >= MAX_VOICE_SECONDS) {
          stopAndTranscribe(true);
        }
      }, 250);
    } catch (err: unknown) {
      cleanupHardware();
      if (err instanceof DOMException) {
        if (
          err.name === "NotAllowedError" ||
          err.name === "PermissionDeniedError"
        ) {
          setMicPermission("denied");
          setVoiceNotice(
            "Microphone access was not granted. Click Allow in the browser prompt (or enable Microphone in site settings) and click Retry."
          );
        } else if (
          err.name === "NotFoundError" ||
          err.name === "DevicesNotFoundError"
        ) {
          setVoiceNotice(
            "No microphone detected. Please connect a microphone or headset and try again."
          );
        } else if (
          err.name === "NotReadableError" ||
          err.name === "TrackStartError"
        ) {
          setVoiceNotice(
            "Your microphone is currently in use by another application or tab."
          );
        } else {
          setVoiceNotice(err.message || "Could not access microphone.");
        }
      } else {
        setVoiceNotice("Could not start voice recording.");
      }
      setVoiceState("error");
    }
  }, [
    cancelRecording,
    cleanupHardware,
    isSupported,
    languageHint,
    micPermission,
    onTranscript,
    stopAndTranscribe,
  ]);

  return {
    isSupported,
    voiceState,
    micPermission,
    elapsedSeconds,
    audioLevel,
    frequencyDataRef,
    voiceNotice,
    clearNotice,
    startRecording,
    stopAndTranscribe,
    cancelRecording,
  };
}

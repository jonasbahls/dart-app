import type { Settings } from './storage';

const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
export const speechAvailable = (): boolean => !!synth;

export const germanVoices = (): SpeechSynthesisVoice[] =>
  synth?.getVoices().filter((v) => v.lang.toLowerCase().startsWith('de')) ?? [];

export function onVoices(cb: () => void): () => void {
  synth?.addEventListener?.('voiceschanged', cb);
  return () => synth?.removeEventListener?.('voiceschanged', cb);
}

/** iOS erlaubt Sprache erst nach einer Berührung: beim ersten Tippen stumm anstoßen. */
export function unlockSpeech() {
  if (!synth) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  synth.speak(u);
}

export function speak(text: string, s: Settings) {
  if (!synth || !s.speech) return;
  if (synth.speaking || synth.pending) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  u.rate = s.rate;
  const voice = germanVoices().find((v) => v.voiceURI === s.voice);
  if (voice) u.voice = voice;
  synth.speak(u);
}
export const stopSpeech = () => synth?.cancel();

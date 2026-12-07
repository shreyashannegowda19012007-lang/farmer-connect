import { Volume2 } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';

const VOICE_LANG_MAP = {
  en: 'en-IN',
  hi: 'hi-IN',
  kn: 'kn-IN',
} as const;

export function VoiceHintButton({ text, label }: { text: string; label?: string }) {
  const { lang, t } = useI18n();

  const handleSpeak = () => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = VOICE_LANG_MAP[lang] || 'en-IN';
        utterance.rate = 0.95;
        window.speechSynthesis.speak(utterance);
      }
    } catch {
      // Safe no-op in headless environments without speech synthesis voices
    }
  };

  return (
    <button
      type="button"
      className="btn light"
      onClick={handleSpeak}
      title={text}
      aria-label={label || t('common.voiceHint')}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        fontSize: 12,
      }}
    >
      <Volume2 size={14} />
      <span>{label || t('common.voiceHint')}</span>
    </button>
  );
}

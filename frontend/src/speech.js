export function isSpeechSynthesisSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function isSpeechRecognitionSupported() {
  return (
    typeof window !== "undefined" &&
    ("SpeechRecognition" in window || "webkitSpeechRecognition" in window)
  );
}

export function createSpeechRecognition(langCode) {
  const Recognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return null;
  const recognition = new Recognition();
  recognition.lang = langCode || "en-IN";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  return recognition;
}

export function findBestVoice(voices, langCode) {
  if (!voices || voices.length === 0 || !langCode) return null;
  const target = langCode.toLowerCase();
  const base = target.split("-")[0];

  const exact = voices.find((v) => v.lang.toLowerCase() === target);
  if (exact) return exact;

  const sameLang = voices.find((v) => {
    const vLang = v.lang.toLowerCase();
    return vLang === base || vLang.startsWith(`${base}-`);
  });
  return sameLang || null;
}

export function stopSpeaking() {
  if (isSpeechSynthesisSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function speakText({
  text,
  langCode,
  languageName = langCode,
  fallbackEnglishText = "",
  rate = 1,
  voices = [],
  onEnd,
  onError,
}) {
  if (!isSpeechSynthesisSupported()) {
    return {
      ok: false,
      message: "Text-to-speech is not supported in this browser. Use a screen reader on the text below.",
    };
  }

  stopSpeaking();

  const availableVoices =
    voices.length > 0 ? voices : window.speechSynthesis.getVoices();
  const base = (langCode || "en-IN").toLowerCase().split("-")[0];
  const isEnglish = base === "en";

  const matchedVoice = findBestVoice(availableVoices, langCode);
  let spokenText = text;
  let spokenLang = langCode || "en-IN";
  let voiceToUse = matchedVoice;
  let notice = "";

  if (!isEnglish && !matchedVoice) {
    const englishVoice =
      findBestVoice(availableVoices, "en-IN") ||
      findBestVoice(availableVoices, "en-US") ||
      findBestVoice(availableVoices, "en");

    if (fallbackEnglishText) {
      spokenText = fallbackEnglishText;
      spokenLang = englishVoice?.lang || "en-IN";
      voiceToUse = englishVoice;
      notice = `No native ${languageName} (${langCode}) voice is installed in this browser, so reading the English version instead. Screen readers can still read the ${languageName} text directly.`;
    } else {
      return {
        ok: false,
        message: `No native ${languageName} (${langCode}) voice is installed in this browser. Try Chrome/Edge with the language pack installed, or use English audio.`,
      };
    }
  } else if (isEnglish && !matchedVoice) {
    voiceToUse =
      findBestVoice(availableVoices, "en-IN") ||
      findBestVoice(availableVoices, "en");
    spokenLang = voiceToUse?.lang || "en-IN";
  }

  const utterance = new SpeechSynthesisUtterance(spokenText);
  utterance.lang = spokenLang;
  utterance.rate = rate;
  if (voiceToUse) {
    utterance.voice = voiceToUse;
  }

  utterance.onend = () => onEnd?.();
  utterance.onerror = () => onError?.();

  window.speechSynthesis.speak(utterance);

  return {
    ok: true,
    usedFallback: Boolean(notice),
    message:
      notice ||
      `Speaking in ${voiceToUse ? `${voiceToUse.name} (${voiceToUse.lang})` : spokenLang}.`,
  };
}
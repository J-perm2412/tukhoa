let activeAudio: HTMLAudioElement | null = null;
let activePlayToken = 0;

export async function playVocabAudio(
  vocabId: number,
  textFallback: string,
  language = "en"
): Promise<void> {
  const token = ++activePlayToken;

  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }

  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }

  const audio = new Audio(`/api/audio/${vocabId}`);
  activeAudio = audio;
  audio.addEventListener(
    "ended",
    () => {
      if (activeAudio === audio) {
        activeAudio = null;
      }
    },
    { once: true }
  );

  try {
    await audio.play();
    if (token !== activePlayToken) {
      audio.pause();
      audio.currentTime = 0;
    }
    return;
  } catch {
    if (activeAudio === audio) {
      activeAudio = null;
    }
    // Fallback to browser Web Speech API when offline or Edge-TTS fails
  }

  if (token !== activePlayToken) {
    return;
  }

  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(textFallback);
    utter.lang = language === "ru" ? "ru-RU" : "en-US";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  }
}

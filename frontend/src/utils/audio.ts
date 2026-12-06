export async function playVocabAudio(
  vocabId: number,
  textFallback: string,
  language = "en"
): Promise<void> {
  try {
    const audio = new Audio(`/api/audio/${vocabId}`);
    await audio.play();
    return;
  } catch {
    // Fallback to browser Web Speech API when offline or Edge-TTS fails
  }

  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(textFallback);
    utter.lang = language === "ru" ? "ru-RU" : "en-US";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  }
}

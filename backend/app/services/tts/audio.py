import hashlib
from pathlib import Path
import edge_tts

from app.config import get_settings
from app.services.nlp.registry import get_adapter


async def ensure_vocab_audio(lemma: str, language: str) -> Path:
    """Generate and cache MP3 pronunciation using Edge-TTS."""
    settings = get_settings()
    adapter = get_adapter(language, allow_disabled=True)

    digest = hashlib.sha1(f"{language}:{lemma.lower()}".encode("utf-8")).hexdigest()
    lang_dir = settings.audio_dir / language
    lang_dir.mkdir(parents=True, exist_ok=True)
    target_path = lang_dir / f"{digest}.mp3"

    if target_path.exists() and target_path.stat().st_size > 0:
        return target_path

    communicate = edge_tts.Communicate(lemma, adapter.tts_voice)
    await communicate.save(str(target_path))
    return target_path

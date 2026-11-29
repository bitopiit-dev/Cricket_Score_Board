import soundUrl from '../assets/launch-sound.mp3';
import { usePrefs } from '../store/prefsStore';

const PLAYED = 'bpl-launch-sound-played';
/** How long after opening a first tap may still start the sound (iPhone). */
const TAP_WINDOW_MS = 4000;

/** Opened as the installed app (from the home-screen icon), not in a browser tab. */
function isInstalledApp(): boolean {
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

/** Once per opening: a reload inside the same app session stays quiet. */
function firstTimeThisSession(): boolean {
  try {
    if (sessionStorage.getItem(PLAYED)) return false;
    sessionStorage.setItem(PLAYED, '1');
  } catch {
    /* storage blocked: play anyway */
  }
  return true;
}

function makeAudio(): HTMLAudioElement {
  const audio = new Audio(soundUrl);
  audio.volume = 0.7;
  return audio;
}

/**
 * The bat-and-crowd sound while the app opens from its icon. Android plays it
 * straight away; iPhones only allow sound after a touch, so there it plays on
 * the first tap within a few seconds, or not at all.
 */
export function playLaunchSound(): void {
  if (!usePrefs.getState().launchSound || !isInstalledApp() || !firstTimeThisSession()) return;
  const audio = makeAudio();
  audio.play().catch(() => {
    const started = Date.now();
    const onTap = () => {
      stop();
      if (Date.now() - started < TAP_WINDOW_MS) void audio.play().catch(() => undefined);
    };
    const stop = () => window.removeEventListener('pointerdown', onTap, true);
    window.addEventListener('pointerdown', onTap, true);
    window.setTimeout(stop, TAP_WINDOW_MS);
  });
}

/** Lets the viewer hear it when switching the sound on. */
export function previewLaunchSound(): void {
  void makeAudio()
    .play()
    .catch(() => undefined);
}

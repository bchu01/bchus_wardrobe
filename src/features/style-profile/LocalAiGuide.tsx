import { useState } from 'react';
import { DEFAULT_LOCAL_MODEL } from '../../core/styleAnalysis/ollamaClient';
import styles from './StyleProfile.module.css';

const APP_ORIGIN = 'https://bchu01.github.io';

const SETUP_COMMANDS = {
  pull: `ollama pull ${DEFAULT_LOCAL_MODEL}`,
  serve: '/Applications/Tailscale.app/Contents/MacOS/Tailscale serve --bg 11434',
  origins: `launchctl setenv OLLAMA_ORIGINS "${APP_ORIGIN}"`,
  host: 'launchctl setenv OLLAMA_HOST "0.0.0.0:11434"',
} as const;

/** A Terminal command with a Copy button (Universal Clipboard lets you paste it on the Mac). */
function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('copied');
    } catch (cause) {
      console.error('Copying the command failed', cause);
      setCopied('failed');
    }
  };
  return (
    <div className={styles.command}>
      <code className={styles.commandText}>{text}</code>
      <button type="button" className={styles.commandCopy} onClick={() => void copy()} aria-label={`Copy: ${text}`}>
        {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Select it' : 'Copy'}
      </button>
    </div>
  );
}

/**
 * In-app guide for the free local AI option: one-time setup on the computer, then everyday use. The setup part is
 * open until the user has saved their computer's address; after that the "how to use" part is open instead.
 */
export function LocalAiGuide({ configured }: { configured: boolean }) {
  return (
    <div className={styles.guide}>
      <details className={styles.guideSection} open={!configured}>
        <summary className={styles.guideSummary}>Set up (one time, on your Mac)</summary>
        <ol className={styles.guideSteps}>
          <li>
            <strong>Free about 10 GB</strong> of disk space on your Mac (System Settings → General → Storage).
          </li>
          <li>
            <strong>Install Ollama</strong> (ollama.com) if you haven’t, then download the vision model in Terminal:
            <Command text={SETUP_COMMANDS.pull} />
          </li>
          <li>
            <strong>Install Tailscale</strong> on the Mac (Mac App Store) and on this iPhone (App Store). Sign in to
            both with the same free account and switch it on. At login.tailscale.com → DNS, turn on MagicDNS and HTTPS
            Certificates.
          </li>
          <li>
            <strong>Give Ollama a secure address.</strong> On the Mac, run this and copy the https:// address it prints:
            <Command text={SETUP_COMMANDS.serve} />
          </li>
          <li>
            <strong>Let this app through.</strong> Run both, then quit Ollama from the menu bar and open it again:
            <Command text={SETUP_COMMANDS.origins} />
            <Command text={SETUP_COMMANDS.host} />
            <p className={styles.muted}>
              The second one also lets devices on your Wi-Fi reach Ollama, so use it on trusted networks. Both reset
              when the Mac restarts; run them again after a restart.
            </p>
          </li>
          <li>
            <strong>Connect.</strong> Paste the address above, keep the model {DEFAULT_LOCAL_MODEL}, and tap Save &amp;
            test. You should see “Connected… is ready on your computer.”
          </li>
        </ol>
      </details>

      <details className={styles.guideSection} open={configured}>
        <summary className={styles.guideSummary}>How to use it</summary>
        <ol className={styles.guideSteps}>
          <li>
            <strong>Before you start:</strong> Mac on and awake, Ollama open, Tailscale on (on the Mac and this iPhone).
          </li>
          <li>
            <strong>Fill your album:</strong> add pins or screenshots under Inspiration photos above.
          </li>
          <li>
            <strong>Analyse:</strong> tap Analyse my album (or Re-analyse) and confirm. Keep this app open; the Mac
            works through about 4 photos at a time, so a full album takes several minutes.
          </li>
          <li>
            <strong>Review:</strong> tap away anything that doesn’t feel like you, then Apply to my style.
          </li>
          <li>
            <strong>Use it anywhere, offline:</strong> Style me → “Style me in my style”, Insights → Pieces to buy next,
            and Plan my week all follow your style now. The Mac is only needed when you re-analyse.
          </li>
        </ol>
        <p className={styles.muted}>
          Something wrong? “Couldn’t reach your computer” usually means the Mac is asleep or Tailscale is off on one
          device. “Refused the request” means step 5 of the setup needs running again.
        </p>
      </details>
    </div>
  );
}

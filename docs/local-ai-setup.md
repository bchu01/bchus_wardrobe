# Free style album analysis with a local AI on your Mac

The My style → AI analysis card can use a vision model running in **Ollama on your own Mac** instead of Claude.
It's free, and your photos never leave your own devices. Your iPhone reaches the Mac through **Tailscale**, a free
private network between your own devices, which also provides the secure `https://` address the app needs.

You only need the Mac on, awake and running Ollama while an analysis runs. Everything else in the app works without it.

## 1. Free disk space (about 10 GB)

The vision model is about 6 GB. Check System Settings → General → Storage. If you don't use the old text-only
model, `ollama rm qwen3:8b` frees 5 GB.

## 2. Download a vision model

In Terminal:

```bash
ollama pull qwen2.5vl:7b
```

Smaller alternative (about 3 GB, lower quality): `ollama pull gemma3:4b`.

## 3. Install Tailscale on both devices

1. Mac: install Tailscale (Mac App Store or tailscale.com/download) and sign in. The Personal plan is free.
2. iPhone: install Tailscale from the App Store and sign in with the **same** account. Turn it on.
3. In the Tailscale admin console (login.tailscale.com) → **DNS**: make sure **MagicDNS** is on and turn on
   **HTTPS Certificates**.

## 4. Give the Mac a secure address for Ollama

In Terminal on the Mac (App Store version of Tailscale: use the full path shown):

```bash
/Applications/Tailscale.app/Contents/MacOS/Tailscale serve --bg 11434
```

It prints an address like `https://your-mac.tail1234.ts.net`. That address only works on your own Tailscale devices.

## 5. Let the app talk to Ollama

Ollama blocks requests from websites and from non-local addresses by default. Allow the app and the Tailscale address:

```bash
launchctl setenv OLLAMA_ORIGINS "https://bchu01.github.io"
```

```bash
launchctl setenv OLLAMA_HOST "0.0.0.0:11434"
```

Then quit Ollama (menu bar icon → Quit) and open it again.

`OLLAMA_HOST=0.0.0.0` lets Ollama accept requests addressed to the Tailscale name. It also makes Ollama reachable
from other devices on the same Wi-Fi, so only use it on networks you trust, or turn on the macOS firewall.
These `launchctl` settings last until the Mac restarts; run both commands again after a restart.

## 6. Connect the app

1. Open the app on your iPhone → Insights → My style → AI analysis.
2. Choose **Local AI on my computer (free)**.
3. Paste the address from step 4 and keep the model `qwen2.5vl:7b` (or the one you downloaded).
4. Tap **Save & test**. You should see "Connected. qwen2.5vl:7b is ready on your computer."
5. Tap **Analyse my album**, confirm, and keep the app open. Ten photos take a few minutes.

## Troubleshooting

| The app says | Fix |
| --- | --- |
| Couldn't reach your computer | Mac awake? Ollama running? Tailscale on for **both** devices? Address correct? |
| Your computer refused the request | Step 5: set both settings, then quit and reopen Ollama. |
| Model isn't downloaded | Step 2, or correct the model name. |
| That model can't look at photos | Use a vision model such as `qwen2.5vl:7b`. |

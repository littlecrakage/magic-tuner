# 🎵 Tuner — Trumpet & Guitar

A free, mobile-friendly chromatic tuner that runs entirely in the browser. Tune your trumpet, bugle, guitar, violin, or any instrument using your device's microphone — no app store download required.

---

## How It Works

### 1. Microphone Input & Audio Pipeline

When the user taps **Start Tuning**, the app requests access to the device microphone via the **Web Audio API** (`navigator.mediaDevices.getUserMedia`). The raw audio stream is routed through an `AnalyserNode` (FFT size of 4096 samples) that provides real-time time-domain data for pitch analysis.

Audio processing options (`echoCancellation`, `noiseSuppression`, `autoGainControl`) are all disabled to preserve the natural signal and avoid artifacts that would interfere with pitch detection.

### 2. Pitch Detection — Autocorrelation Algorithm

The core of the tuner is an **autocorrelation-based pitch detection** algorithm implemented in pure JavaScript:

1. **Signal check** — Computes the RMS (root-mean-square) energy of the audio buffer. If it's below a threshold, no note is detected (avoids noise triggers).
2. **Edge trimming** — Silence at the beginning and end of the buffer is trimmed to improve accuracy.
3. **Autocorrelation** — The trimmed buffer is correlated with itself at various lag offsets. The lag corresponding to the highest correlation peak (after the first dip) gives the fundamental period of the sound.
4. **Parabolic interpolation** — Sub-sample accuracy is achieved by fitting a parabola around the correlation peak, yielding a more precise frequency estimate.

The detected frequency (in Hz) is then converted into a **musical note name**, **octave**, and **cents deviation** from the nearest equal-temperament pitch (A4 = 440 Hz).

### 3. Visual Feedback — Gauge & Color Coding

The app provides multiple forms of real-time feedback:

- **SVG Gauge** — A semicircular needle gauge (rendered with inline SVG) shows how far the detected pitch is from the target note. The needle sweeps from −50 cents to +50 cents, with a smooth animation (exponential moving average).
- **Color coding**:
  - 🟢 **Green** (≤ 5 cents) — In tune
  - 🟠 **Orange** (6–15 cents) — Slightly sharp/flat
  - 🔴 **Red** (> 15 cents) — Needs adjustment
- **Note name & frequency** — Displayed prominently, with the current octave and frequency in Hz.
- **Beginner tips** — Contextual advice (e.g., "pull your tuning slide out") appears below the gauge, tailored to the selected instrument.

### 4. Instrument Profiles

The tuner supports multiple instruments, each defined in its own JSON file under `instruments/`:

| Instrument | File | Description |
|---|---|---|
| Trumpet | `trumpet.json` | Bb trumpet — 9 target notes from Bb3 to C5 |
| Bugle | `bugle.json` | C bugle — natural harmonic series |
| Guitar | `guitar.json` | Standard tuning (E A D G B E) |
| Violin | `violin.json` | Standard tuning (G D A E) |
| Chromatic | `chromatic.json` | Detects any note (no fixed target list) |

Each instrument file specifies the note name, frequency, display label, and an i18n key for contextual details. The instrument registry (`instruments.json`) controls the order and availability of instruments in the UI.

**Target note cards** are rendered dynamically. Tapping a card plays a **reference tone** (sine wave oscillator) at the target frequency for 1.2 seconds, so the player can hear the correct pitch.

### 5. Internationalization (i18n)

The UI supports **English** and **French**, with all translatable strings stored in `lang/en.json` and `lang/fr.json`. This includes:

- Button labels, status messages, tips
- Instrument-specific beginner advice (sharp/flat corrections)
- Contextual note descriptions

When French is selected, the app automatically switches to **Latin notation** (Do Ré Mi Fa Sol La Si) instead of standard letter notation (C D E F G A B).

### 6. Notation Toggle

Users can switch between two notation systems at any time:

- **Standard** — A B C D E F G (with sharps/flats: C#, Bb, etc.)
- **Latin** — Do Ré Mi Fa Sol La Si (with sharps/flats: Do#, Sib, etc.)

---

## Technology Stack

| Technology | Purpose |
|---|---|
| **HTML5** | Semantic page structure |
| **CSS3** (Custom Properties, Flexbox, Grid) | Responsive dark-themed UI with CSS variables for theming |
| **Vanilla JavaScript (ES6+)** | All application logic — no frameworks or libraries |
| **Web Audio API** | Microphone capture, real-time audio analysis, reference tone playback |
| **SVG** | Vector-based tuning gauge with animated needle |
| **Progressive Web App (PWA)** | Installable on mobile/desktop via `manifest.json` + Service Worker |
| **Service Worker** | Offline caching (cache-first strategy) for all assets |
| **JSON** | Data-driven instrument definitions and i18n translations |

### Key Design Decisions

- **Zero dependencies** — The entire app is built with vanilla web technologies. No build step, no npm, no bundler. Just open `index.html` in a browser.
- **Data-driven architecture** — Instruments and translations are loaded from JSON files at runtime, making it easy to add new instruments or languages without modifying any JavaScript.
- **Offline-first PWA** — The Service Worker pre-caches all assets on install, so the tuner works without an internet connection after the first visit.
- **Mobile-first responsive design** — The CSS is optimized for portrait-mode mobile use, with a max-width container that also looks good on desktop.

---

## Project Structure

```
├── index.html                 # Main HTML page
├── style.css                  # All styles (dark theme, responsive)
├── tuner.js                   # Application logic (audio, pitch detection, UI)
├── sw.js                      # Service Worker for offline caching
├── manifest.json              # PWA manifest (name, icons, theme)
├── icons/                     # App icons (SVG)
├── instruments/               # Instrument definitions (JSON)
│   ├── instruments.json       # Registry: list & order of instruments
│   ├── trumpet.json
│   ├── bugle.json
│   ├── guitar.json
│   ├── violin.json
│   └── chromatic.json
└── lang/                      # Translations (JSON)
    ├── en.json
    └── fr.json
```

---

## How to Use

1. Open `index.html` in a modern browser (Chrome, Edge, Firefox, Safari).
2. Select your instrument.
3. Tap **Start Tuning** and allow microphone access.
4. Play a note — the gauge, note name, and tips update in real time.
5. Tap a target note card to hear a reference tone.
6. Install as a PWA from your browser's menu for offline access.

---

## Browser Compatibility

Requires a browser that supports:

- Web Audio API (`AudioContext`, `AnalyserNode`)
- `getUserMedia` (microphone access)
- Service Workers (for offline/PWA features)

All modern browsers (Chrome, Edge, Firefox, Safari 14.5+) are supported.

# Audio changes and reuse notes

This note documents the audio behavior currently used by the game and how to
reuse the approach in another web app.

## What changes randomly

The app does not choose a different audio file at random. It plays the same
sound asset, but chooses a slightly different playback rate each time. This
changes both playback speed and pitch:

- A rate below `1` plays more slowly and sounds lower.
- A rate above `1` plays faster and sounds higher.
- A rate of `1` is the original speed and pitch.

The shared helper is in `src/audioVariation.js`.

| Audio | Playback-rate range | When a new rate is chosen |
| --- | --- | --- |
| Shot MP3 | `0.85`–`1.15` | Every shot |
| Elimination, cycle, winner and soldier voice MP3s | `0.9`–`1.1` | At the start of playback; also when an elimination voice resumes after being paused |
| Procedural tones and elimination alert noise | `0.85`–`1.15` | For each generated tone or alert tap |
| Background music | `0.9`–`1.1` | When playback starts/resumes and when the track loops |

Soldier announcements also have a randomized wait of 20–40 seconds before
being scheduled. That changes *when* the voice announcement happens, not its
pitch.

## How rate selection works

`getRandomPlaybackRate(minimum, maximum)` chooses a value uniformly between
the requested bounds. It remembers the previous chosen rate. If the next
value is within `0.02` of that previous rate, it adjusts the new value so two
consecutive choices are not almost identical. This is a small variation rule,
not a guarantee that every rate is unique.

`randomizeAudioPitch(audio, minimum, maximum)` uses that helper to set an
HTML audio element's `playbackRate`. It also disables the browser's
`preservesPitch` setting (including prefixed variants where available), so
changing the rate changes the pitch as intended instead of keeping the pitch
constant.

The same rate helper is used for generated Web Audio sounds: the selected
factor multiplies oscillator frequency, or the buffer source's playback rate
and related filter frequencies.

## Randoming setting

The Settings panel now has a saved `RANDOMING` switch. `OFF` preserves the
game's existing behavior. `ON` adds further variation while retaining the
user's configured shot interval as its baseline:

- The regular shot interval varies by up to 20%, staying within 1–10 seconds.
- Opening-shot intervals vary from 0.12–0.24 seconds, and aim duration varies
  by up to 20%.
- Between winning cycles, the countdown varies from 3–7 seconds in 0.5-second
  steps.
- Shot counts, flag movement speeds, soldier uniform palettes, bullet colors,
  particle colors, and non-voice audio playback rates use shuffled pools. A
  choice is not repeated until its pool is used; when the pool reshuffles, its
  first choice also avoids repeating the previous pool's last choice where
  possible.
- Each flag starts with a randomized speed and, while moving, gets a new
  randomized speed every 2–6 seconds. Its direction is preserved when the
  speed changes; collisions and movement impulses can still affect its motion.
- Voice announcements retain their existing pitch behavior when Randoming is
  enabled.
- The arena border continuously cycles through the full hue range and moves
  slightly at occasional intervals, without moving the arena physics. Both
  the shot reload timer and next-cycle countdown get a new color when their
  displayed value changes.
- The shared audio-rate pool has 41 values from `0.80` to `1.20` in `0.01`
  increments. Rates do not repeat across audio types until those values have
  been used, then the pool is shuffled again.
- Soldier announcement delays use unique whole-second choices from 20–40
  seconds until those choices have been used.

The pool logic is in `src/randoming.js`. Randoming is opt-in and saved in the
same browser settings as the other game options.

## Save Mode

Save Mode is an independent, saved ON/OFF setting and defaults to OFF. While
enabled during a live battle, it selects a random surviving flag every 15–30
seconds and protects it from elimination for a random 5–10 seconds. A small notice
shows the protected flag and remaining time; sound effects play on activation,
once per countdown second, and when protection ends. Turning Save Mode off or
ending a cycle removes any active shield.

## Reusing it in another web app

Copy `src/audioVariation.js` into the other app, then import the helper where
audio starts:

```js
import { randomizeAudioPitch } from './audioVariation.js';

const audio = new Audio('/audio/effect.mp3');
audio.addEventListener('play', () => {
  randomizeAudioPitch(audio, 0.9, 1.1);
});
```

In an existing playback function, it is usually clearer to set the rate
immediately before calling `play()`:

```js
randomizeAudioPitch(audio, 0.9, 1.1);
audio.currentTime = 0;
await audio.play();
```

For generated Web Audio tones, multiply the intended frequency by a random
factor:

```js
const pitchFactor = getRandomPlaybackRate(0.9, 1.1);
oscillator.frequency.setValueAtTime(baseFrequency * pitchFactor, startTime);
```

Call the helper once per new playback (or once per loop), not on every
animation frame or continuously while the audio is playing. Pick a narrower
range for speech or music if intelligibility and musical pitch are important;
a wider range is more noticeable but also changes playback duration more.

## Music ducking during important sounds

While a shot or winner announcement is playing, the game's background music
uses a `0.7` scale on the configured music setting, then passes that value
through the existing squared-volume curve. For example, a configured setting
of `50%` is scaled to `35%` before that curve is applied. The music level
returns to the normal setting when the shot or winner announcement ends.

When the Web Audio gain node is available, the change is smoothed: ducking
uses a short time constant (`0.015` seconds) and restoring music uses
`0.22` seconds. The MP3 shot itself continues to use the shot-volume setting;
ducking only adjusts background music.

For another app, implement ducking by multiplying the music's current
configured level while a priority sound is active, and restore it when that
sound ends. Keep the multiplier separate from the user's saved volume setting
so ducking does not overwrite their preference.

## Other audio behavior retained

- Shot audio uses the MP3 asset and a pool of four audio players, allowing
  overlapping shots without restarting a sound that is already playing.
- The selected background track is randomized in pitch on start and on each
  detected loop; its volume setting is not randomized.
- The random pitch variation does not alter the user's effect or music
  volume settings.

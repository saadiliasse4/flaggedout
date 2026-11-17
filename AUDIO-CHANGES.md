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

# Audio behavior and reuse notes

This note documents the game's audio behavior and the extra per-live sound
generation enabled by the `RANDOMING` setting.

## Advanced Dynamic Audio

The Advanced Audio Settings panel adds saved controls for Dynamic Audio,
processed sound variations, randomized volume and pitch, deep dips,
anti-repetition, master output, and six category buses. Dynamic Audio and its
variation features default to ON. Reset Advanced Audio restores those defaults
and the advanced master/category levels.

The variation counts are processing presets, not separate source recordings.
Shots are synthesized at playback from layered filtered noise and a short
low-frequency oscillator body; the in-game shot no longer uses the old shot
MP3. Collision audio uses its existing recording, while timer tones are
procedural. Soldier-arrival and country-specific elimination and winner
recordings remain unchanged. The presets combine bounded rate and gain changes
with subtle filtering and stereo position changes rather than copying
recordings under new names.

| Category | Processing presets | Random gain relative to category base | Playback-rate range |
| --- | ---: | ---: | ---: |
| Shot | 25 | 65%–100% | 0.90–1.10 |
| Collision | 20 | 15%–55% | 0.85–1.15 |
| Timer | 10 | 30%–50% | 0.95–1.05 |
| Soldier | 10 | 40%–75% | 0.90–1.10 |
| Elimination | 15 | 50%–80% | 0.95–1.05 |
| Winner | 10 | 70%–100% | 0.95–1.05 |

When anti-repetition is enabled, each category uses a session-long shuffle bag
and avoids its three most recently used presets where possible. Shot and
collision audio use a shared Web Audio context; voice MP3s continue through
reusable HTML audio elements. The `BALL COLLISION SOUND` setting independently
turns collision playback on or off and is saved locally. Collision mixing uses
Rapier's contact-force events only to estimate sound intensity; it does not
change physics parameters or collision outcomes. Collision playback has a
cooldown and voice limit. The starting volume defaults are 65% for
announcements, timer, and effects; 50% for generated shots; and 35% for
background music. The six category buses and master start at 100%; the
collision recording remains naturally soft through its intensity response and
bounded random gain.

Deep dips affect only the collision bus, never shots, at randomized intervals
of 18–60 seconds. Each dip independently chooses a 6–12 dB reduction, a 2–8
second hold, a 0.2–1.2 second attack, and a 0.5–2.5 second recovery. The
collision bus ramps smoothly into and out of the reduction; the master output
is never dipped. A shared output compressor provides peak protection. Turning
Dynamic Audio off bypasses the dynamic category mix while keeping legacy media
routed to the final output monitor at its legacy level. Audio settings,
including the independent ball-collision sound switch, are saved in the
browser's local storage.

The final-output loudness monitor uses a lightweight AudioWorklet after the
compressor, outside the rendering and physics loops. It measures the complete
Web Audio output—including media routed through the legacy path—with a
continuous rolling one-second RMS window, updated ten times per second. It
retains current RMS, active minimum/maximum, energy-based session-average RMS,
active dynamic range, sample peak, samples at or above 0 dBFS, session time,
silence time, compressor gain reduction, and a short live RMS history. Windows
at or below `-60 dBFS` count as silence and do not lower the active minimum.
Statistics can be reset independently of game progress.

No loudness target values are configured and the monitor never changes
master/category volume or normalizes playback. True-peak and integrated-LUFS
analysis are not implemented and are clearly marked unavailable in the
interface; only sample peak is measured. Audio randomness uses a fresh
cryptographic seed per browser audio-engine session, with independent category
streams and shuffle history retained across game rounds.

## Randoming OFF

OFF leaves recorded announcement and background music assets unchanged. The
generated shot uses a subtle bounded pitch variation; recorded voices and the
default soundtrack also use small playback-rate variation:

- A rate below `1` plays more slowly and sounds lower.
- A rate above `1` plays faster and sounds higher.
- A rate of `1` is the original speed and pitch.

| Audio | Playback-rate range | When a new rate is chosen |
| --- | --- | --- |
| Synthesized shot | `0.9`–`1.1` | Every shot |
| Elimination voice MP3s | `0.9`–`0.96` | At the start of playback; also when an elimination voice resumes after being paused |
| Winner and soldier voice MP3s | `0.9`–`1.1` | At the start of playback |
| Procedural tones and elimination alert noise | `0.85`–`1.15` | For each generated tone or alert tap |
| Default background music | `0.9`–`1.1` | When playback starts/resumes and when the track loops |
| Uploaded background music | Original pitch (`1.0`) | Never changed |

## Randoming ON sound profiles

Each browser load gets a cryptographically random audio profile. The profile ID
is saved in local storage, and the most recent 512 IDs are kept to avoid
reusing a profile across recent live sessions. The profile seeds procedural
sound sequences, music scale, and tone character.

- Gunshots are synthesized for every shot from filtered-noise and oscillator
  layers; the old shot MP3 is not played. Each shot gets a fresh texture,
  bounded pitch, and volume variation while respecting `SHOT VOLUME`.
- Default background music is generated as a changing sequence of notes and
  harmonies instead of reusing the same music file. Consecutive notes do not
  repeat the same pitch, and their tone color changes as the game runs.
- Procedural effects select among oscillator, layered-harmonic, frequency-
  modulated, and filtered-noise synthesis methods. The method avoids repeating
  on consecutive effects, while each playback also receives fresh pitch,
  duration, filter, and bounded amplitude values.
- Timer beeps and other effects get fresh randomized waveform, pitch, glide,
  duration, attack, and amplitude parameters on every playback. Short effects
  use a subtle `0.90`–`1.10` pitch range; longer effects use `0.92`–`1.08`.
- Speech stays within `0.90`–`1.10` to preserve intelligibility. Uploaded music
  keeps its original pitch and playback rate.
- Recorded announcements keep their original spoken content, but their
  playback rate and volume vary per playback. The country-specific voice files
  remain tied to their country names.
- When a multi-shot burst eliminates several countries, the voice announcement
  speaks only the last eliminated country from that burst.
- The saved `ELIMINATION ANNOUNCEMENT GAP` setting defaults to `ON` and adds
  at least one second between elimination voice clips. Turning it `OFF` plays
  queued clips back-to-back; announcements are still queued as before.
- The winner voice announcement remains enabled, while the spoken next-cycle
  announcement is disabled. Countdown tones remain enabled.
- A user-uploaded music file remains the selected source and keeps its original
  pitch and playback rate; only bounded volume variation changes when Randoming
  is enabled.
- Random volume variation is multiplied by the matching volume control and
  stays within 82%–118% of that setting for other audio (never above full
  element volume); gunshots use a wider 70%–130% range for audible variation.
- Settings have separate saved controls for announcement voices, timer beeps,
  sound effects, shots, and background music. Older saved settings migrate the
  former shared effects/voice level to the new announcement, timer, and effects
  controls.
- Randoming OFF keeps the synthesized shot and default soundtrack.

This makes recent generated sound profiles and event sequences different in
the app. It cannot guarantee that YouTube will classify or recommend a live
as unique; that decision belongs to YouTube.

## How rate selection works

`getRandomPlaybackRate(minimum, maximum)` stays within the requested bounds.
With Randoming ON, it draws from a shuffled pool of rates for those bounds;
with Randoming OFF, it remembers the previous rate and avoids an almost
identical consecutive choice when possible.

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
- Between winning cycles, the winner screen stays visible for 1.5 seconds.
- Shot counts, flag movement speeds, soldier uniform palettes, bullet colors,
  particle colors, announcement/effect playback rates, and sound volume
  variation use
  shuffled or profile-seeded choices. A
  choice is not repeated until its pool is used; when the pool reshuffles, its
  first choice also avoids repeating the previous pool's last choice where
  possible.
- Shooting stars use randomly generated hues and saturation/lightness rather
  than a fixed color list; each new star avoids the immediately preceding hue.
- Random Shot Mode defaults to ON. Random Shot Mode and Randoming fire 1–6
  bullets simultaneously per volley when enough targets remain; each bullet
  gets its own recorded gunshot sound, and the count is capped to available
  targets.
- The `AMBIENT EFFECTS` setting defaults to `ON` and controls shooting stars,
  snow, rain, falling leaves, and rising embers. Turning it `OFF` stops and
  clears the active effect; turning it back `ON` starts an effect immediately.
- The independent Random Arena Theme setting composes a fresh visual mix at
  the start of every cycle: floor palette and lighting, center mark, floor
  markings, and single/double/triple/segmented border details. Its decorative
  ring shape is randomly selected from 15 geometries (circle, oval, polygons,
  stars, waves, gear, and clover); any random choice may repeat on a later
  cycle. The six rotating shadow blades also select from 15 silhouettes.
  Shadow and border rotation speeds, pause timing, and pause duration are
  randomized per cycle. Exactly one ambient effect is selected per cycle:
  shooting stars, snow, rain, falling leaves, or rising embers. These are
  visual effects only; arena physics and bounds remain unchanged. The soldier
  also randomly selects one of five body proportions per cycle (standard,
  heavy, scout, tall, or compact) in both rendering modes.
- Each flag starts with a randomized speed and, while moving, gets a new
  randomized speed every 2–6 seconds. Its direction is preserved when the
  speed changes; collisions and movement impulses can still affect its motion.
- Voice announcements retain the same recorded words when Randoming is
  enabled, but their playback rate and volume vary.
- The arena border cycles through the full hue range and moves slightly at
  occasional intervals, without moving the arena physics. With Randoming ON,
  each full color cycle has a 50% chance of pausing at a random hue for 1–45
  seconds. Both the shot reload timer and next-cycle countdown get a new color
  when their displayed value changes.
- Playback rates stay within the bounds for their sound type: short effects
  use `0.90`–`1.10`, longer effects use `0.92`–`1.08`, and speech and selected
  music use `0.90`–`1.10`.
  With Randoming ON, each range has its own shuffled pool in `0.01` increments,
  so a rate is not reused for that range until its pool is exhausted.
- Soldier announcement delays use unique whole-second choices from 20–40
  seconds until those choices have been used.

The pool logic is in `src/randoming.js`. Randoming is opt-in and saved in the
same browser settings as the other game options.

## Winner presentation

The winner screen remains visible for 1.5 seconds before the next cycle starts.
The winner screen and recurring last-winner alert each choose from fifteen visual
themes and avoid repeating their previous theme. `SHOW LAST WINNER`
independently enables or disables the recurring alert and is saved with the
other browser settings.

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
factor and keep a per-session seed/history when separate sessions need
different tone sequences:

```js
const pitchFactor = getRandomPlaybackRate(0.9, 1.1);
oscillator.frequency.setValueAtTime(baseFrequency * pitchFactor, startTime);
```

Call the helper once per new playback (or once per loop), not on every
animation frame or continuously while the audio is playing. Speech and selected
music use a narrower range to preserve intelligibility and musical pitch.

## Music ducking during important sounds

While a shot or winner announcement is playing, the game's background music
uses a `0.7` scale on the configured music setting, then passes that value
through the existing squared-volume curve. For example, a configured setting
of `50%` is scaled to `35%` before that curve is applied. The music level
returns to the normal setting when the shot or winner announcement ends.

When the Web Audio gain node is available, the change is smoothed: ducking
uses a short time constant (`0.015` seconds) and restoring music uses
`0.22` seconds. The generated shot continues to use the shot-volume setting;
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

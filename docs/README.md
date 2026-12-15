# Developer guide / 開発者ガイド

2026-12-15 JST · Codex (GPT-6)

## Run and test

Use the [README](../README.md) server command. Run `node --test tests/*.mjs` with Node.js 24. No dependencies or build step are required.

| Module | Responsibility |
| --- | --- |
| [chords.js](../web/chords.js) | Low-to-high chord shapes, power chord voicings and movable barre shapes |
| [picking.js](../web/picking.js) | Inverse projection and drag crossings for the 3D guitar |
| [studio.js](../web/studio.js) | Keyboard gestures, fretboard input and live camera state |
| [engine.js](../web/engine.js) | Gestures, score conversion, contact cache and instrument configuration |
| [physics.js](../web/physics.js) · [solver.js](../web/solver.js) | String modes, electrical load and background eigensolver |
| [synth.js](../web/synth.js) | AudioWorklet, pick and fret contacts, modal integration and pickup output |
| [showcase/audio.js](../web/showcase/audio.js) | Shared input trim, amp head, cabinet EQ and output protection |
| [showcase/render.js](../web/showcase/render.js) · [displacement.js](../web/showcase/displacement.js) | Per-take synthesis and string motion at the mesh stations |
| [showcase/buffer.js](../web/showcase/buffer.js) | Stereo sample clock, buffering and interpolation in an AudioWorklet |
| [showcase/player.js](../web/showcase/player.js) | Stereo routing, transport and WebGL synchronization |

## Fretboard input

Both fretboards use the same shape generator. Each shape has six entries from string 6 to 1. Zero is an open string. A null entry stops an earlier note on that string and excludes it from strums. A direct numeric key on a muted string still excites the left-hand contact model. The barre base is limited to fret 20 so every shape fits within 22 frets.

The 3D view maps pointer coordinates through the last rendered orthographic projection. The hit surface follows the held strings, ignoring their transient vibrations. The first body contact chooses the pick position. Pointer capture keeps a stroke separate from camera rotation. Test a fast sweep in both directions after rotating and zooming.

## Score and audio contract

Load [instrument.json](../web/instrument.json) with configure(), pass the result as processorOptions, then call attach() before score(). The profile holds a playable example. Calibrate the loss, neck, action and gesture parameters for the target instrument and player.

[Demo Song](../web/showcase/media/song.json) uses seconds and millimeters. Showcase uses a dedicated worker for each take. Keyboard mode uses a separate low-latency AudioWorklet. Both paths feed the same live amp and cabinet. Switching modes clears sounding voices while preserving the amp settings and song position.

- Each stroke specifies time t, pick position x, down and palm flags, and frets ordered from string 6 to 1. A negative fret represents a muted string. Picks are ordered by contact and carry string, touch, push, slip, release and depth. The live engine schedules touch, derives rubbing time from push and simulates the release.
- Pulls specify t, string, from and fret. Lifts signal a hand stop. The animation also uses per-string lift lists and palm intervals.
- Events start at audio block boundaries. Pick delays within a stroke are measured in samples. In keyboard mode a worker solves contact modes asynchronously. The worklet uses a previous solution or diagonal damping while waiting. Each Showcase worker solves and caches contacts on demand.
- Showcase sends pickup samples and matching string displacements in chunks. The stereo worklet waits for both channels to have two seconds available or the rest of the song. If either side falls behind, the clock stops until both are ready. The 3D view follows that sample clock. Slower playback interpolates samples and lowers pitch.
- The workers finish the short score even when paused and then terminate. Audio and motion stay in memory for seeking and looping until the page closes. This cache grows with song duration. No recordings or motion tables are downloaded.

## Review a change

Test a chord and legato on the keyboard, switch to Showcase, then return during playback. Check for silence at both transitions and verify that the amp settings persist. Check both languages on a narrow screen, camera switching, slow motion and the attribution links.

## Static hosting

Serve **the contents of web/** at the site root, preserving relative paths and serving JavaScript as a module-compatible MIME type. For GitHub Pages, use `web/` as the Pages artifact directory in the deployment workflow. HTTPS is required outside local development. Test under a project subpath. The player loads the 3D meshes and score. Playback should request no WAV, video or stored displacement data.

The [Pages workflow](../.github/workflows/pages.yml) is manual. Select GitHub Actions as the Pages source, then run **Publish web demo** on the intended branch. It runs the tests before uploading the static site.

## UI translations

Edit the [English](../web/locales/en.js) and [Japanese](../web/locales/ja.js) catalogs together. The player chooses a supported `?lang=` value first, then the browser language, with English as fallback. Use `data-i18n` on a text-only element, or `data-i18n-aria-label`, `data-i18n-title` and `data-i18n-content` for attributes. Keep links, icons and markup outside translated strings. Format dynamic text with `t(key, values)` from [i18n.js](../web/i18n.js). Keep named placeholders consistent across languages. The articles remain separate HTML documents in each language.

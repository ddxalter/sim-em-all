# SIM ’EM ALL

**English** · [日本語](README_ja.md)

Play an electric guitar in your browser. Pluck the same note near the bridge and near the middle of the string, then listen for the change in tone. Keyboard mode runs the string model in real time. Showcase runs the same model ahead of playback in your browser.

## Play

Serve the `web/` directory from the repository root with Python 3.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

Open [the instrument](http://localhost:8000/?lang=en) in a browser with AudioWorklet support. No build or package installation is required.

- Click the 3D neck or the fret grid to play. Select **Single**, **Power 2** or **Power 3**. A power chord can start on any string. Near the edge of the neck, the voicing keeps the selected note and moves the other notes to available strings.
- Choose an open chord with its own button. For a barre chord, select an E, Em, A or Am shape and set the base fret by number or on the neck.
- Drag across the strings over the body to strum at the point of contact. Drag outside the strings to rotate the camera. **Space / U / J** play down, up and alternate strokes. Strokes include the open strings of the chord and skip muted strings (×). **1–6** pick individual strings from low to high.
- Hold **Shift** or toggle **M** for palm muting. **L** changes the attack of palm-muted strokes. **S D F G** hammer on while pressed and pull off on release. **X** stops the strings with both hands. **Esc** cuts the sound.
- Select **Showcase** and press play to hear two live takes of an original riff. The hand animation follows the score. In **Keyboard** mode, the view shows just the instrument and vibrating strings. Both modes share one amp and cabinet. The 3D display requires WebGL 2.

## How it works

The browser calculates string vibration, contact forces and pickup output locally. Showcase briefly buffers both takes on first play. The amp stays responsive while you listen. The 3D view uses the resulting string displacements. The hand and pick animation follows the score.

Read the [overview](web/en/index.html) and [numerical methods](web/en/theory.html) through the running site. See the [developer guide](docs/README.md) for the score format, tests and static hosting.

## Acknowledgments

This project draws inspiration from the late Ikujiro Fukuda of JIRAUD and his insights into how playing technique and string motion shape tone.

## License

- [Apache License 2.0](LICENSE) covers our code, documentation and any rights we hold in the instrument profile and lookup tables.
- [CC BY 4.0](LICENSES/CC-BY-4.0.txt) covers our original composition, performance data, rig, pick and hand adaptations. See the [file list and credit example](web/showcase/media/LICENSE.md).
- Third-party material retains its original terms. See [credits](CREDITS.md) for the hand model and numerical routines.

You can release your own music and recordings commercially without crediting SIM ’EM ALL just for using the instrument. If you reuse the included music or assets, follow the terms for those materials.

<!-- 2026-12-15 JST · Codex (GPT-6) -->

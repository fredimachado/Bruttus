# Bruttus

Bruttus is a two-channel, high-gain valve amplifier with its own 4×12 and microphone, which you can swap for your own impulse responses. It runs as a VST3 plugin, as a Windows app and in the browser.

![Bruttus editor](docs/editor.png)

The preamp starts from the published circuits of the Soldano SLO-100 and Decatone, followed by an EL34 output stage. How its valves distort, the travel of its knobs and its cabinet are tuned to measurements. Most of the valves are therefore fitted formulas and no longer solved as valves. The [circuit notes](docs/circuit.md) say where each value comes from. Brand names only say where a value was read, and none of those makers endorses this project. The look is Bruttus's own: a set of four green rack units.

## Three ways to play it

| Where | What it is for | How to get it |
| --- | --- | --- |
| **VST3 plugin** | Recording and playing in a DAW | [Download the **vst3** ZIP](https://github.com/fredimachado/Bruttus/releases/latest) for Windows x64, copy the whole `Bruttus.vst3` folder into your DAW's VST3 folder and rescan |
| **Bruttus Live** | Playing through your audio interface without a DAW | [Download the **standalone** ZIP](https://github.com/fredimachado/Bruttus/releases/latest) for Windows x64, extract it and open `Bruttus Live.exe` |
| **Browser** | Trying the amplifier, with a dry guitar loop, a recording or your own guitar | [fredimachado.github.io/Bruttus](https://fredimachado.github.io/Bruttus/) |

### Bruttus Live

Live opens your interface directly through ASIO and plays your guitar through the plugin beside it. Keep `Bruttus Live.exe` and the `Bruttus.vst3` folder together. The bar at the bottom picks the interface, Input 1 or 2, the buffer and the window size, and shows the levels and the latency the driver reports. Start with 128 samples. If you hear clicks, try 256.

Closing Live saves every control, both A and B, the impulse responses you loaded and the audio settings to `%APPDATA%\Bruttus\Live.xml`, and the next start restores them. Its [quick start](standalone/Quick%20start.txt) comes with the app.

### In the browser

The page runs the same faceplate and the same amplifier, compiled to WebAssembly. Nothing is recorded or uploaded. Press Play for the dry guitar loop. For your own guitar, open the host settings and choose **Guitar · low latency**, and wear headphones.

**Devices**, bottom right, picks the input and output and remembers them in that browser. It shows a level for each channel of the interface, so you can pick the one with the guitar. Its latency meter sends short clicks and times them coming back. A browser plays through the system's shared audio path, so expect more delay than in Live or a DAW.

## Play

Start with a mono input, a stereo output and every trim at 0 dB.

- **Channel** picks Drive or Overdrive. Its lamp lights up, and the other channel's knobs go dark.
- **Drive** and **Volume 1** belong to the Drive channel, **Overdrive** and **Volume 2** to the other. The volumes push the output valves. Use **Output** for listening level.
- The gain and volume knobs do most of their work above 5, with a clear step between 5 and 6.
- **Bright**, **Boost** and **Extra Boost** work on the Drive channel only. Extra Boost works with or without Boost, and both together give the most gain.
- **Thick** adds gain, low mids and bass to the Overdrive channel, and gives Depth and Presence more reach on both. Turn it off for a leaner sound.
- **Feedback** is looser and rougher at −5, tighter and smoother at +5.
- **Depth** sets the low-end weight and **Presence** the attack. Both work through the feedback, so they do less with Feedback at −5.
- **Sag** sets how far the power supply gives way when you play hard. The attack comes through, then the held note loses level and comes back as you ease off. At 0 the supply is stiff and the amplifier tight. Higher settings are softer and spongier, and also slower. It does most with the volumes up.
- **V30** and **G12M** change the sound and also the load on the valves.
- **Position** moves the microphone from the cone's centre (0) to its edge (10). **Distance** goes from 1 to 30 cm, and closer means more bass.
- **Load IR** puts your own cabinet in place of this one: a WAV impulse response, mono or stereo, set to about the same level. **IR level** then takes the place of Position and Distance, and **Built-in** goes back. **Link L/R** gives each of Double's two takes a cabinet of its own. The response is saved in the session, and presets and A/B leave it alone. [Cabinet impulse responses](docs/impulse-responses.md) has the details.
- Turn **Cabinet** off to use another IR loader after the plugin. Lower your monitors first. With Double on, the plugin after it must treat left and right separately.
- **Double** plays the guitar a second time through a second amplifier, a little later. The first stays on the left and the second goes to the right, so it needs a stereo output. A mono output gets both, mixed. A stereo input is mixed to mono first.
- **Spread** sets how late the second take is, from 3 to 20 ms. It drifts by about 30% either way. Short settings sound tight, long ones wide and loose. The knob is dark while Double is off.
- **Input Boost** is a clean boost ahead of the first valve, up to 24 dB. Neutral is flat. **T808**, **Super OD**, **AC Boost** and **Treble Boost** have the tone of a pedal with its drive down, and all four take out lows, which tightens the distortion. It works on both channels.
- **Input EQ** shapes the guitar ahead of the first valve: one band (Peaking, Low Shelf or High Shelf) with Frequency, Q and Gain, then **Low Cut** and **High Cut**. Each cut is off at the end of its travel. Drag the dot on the graph for frequency and gain, and turn the mouse wheel over it for Q.
- **Input Side** picks which settings of these two you see. **L** is the amplifier. **R** is the second take, heard only with Double on, and then the graph shows the other side as a faint line. **L → R** and **R → L** copy one side to the other. With Double off, a stereo input has the L settings on both sides.
- **Gate** is off at the far left. It listens to the guitar before Input Boost. Its lamp is green when open and red when closed.
- The needle shows how many volts the supply gives way. It moves further with more Sag and with a harder working output stage, and stays still with Sag at 0. The meter's lamp goes out in bypass.

Drag a knob up or down, or use the arrow keys. **Home** restores its default. **Ctrl+Z** undoes a change.

**A** and **B** keep two setups to switch between. B starts as a copy of A, and the button beside them copies the one showing over the other. Each has its own preset and both input sides, and both are saved with the session. They share Input, Gate, Double, Spread, Output and Bypass. **Reset** puts every control back to its default, those included, and the built-in cabinet with them. It leaves the other setup alone.

| Preset | Sound |
| --- | --- |
| Default | Overdrive at 5, Thick on |
| Singing Lead | Leads with strong mids, a full low end and a near-flat tone stack |
| Low Tuned | Tight rhythm for drop tunings, Thick off |
| Open Loop | Almost no feedback, G12M |
| British Crunch | Drive channel with Bright and Boost |
| Extra Boost | The Drive channel's highest gain |
| Edge of Clean | Drive channel, breaks up when you dig in and cleans up with the guitar's volume |

Presets keep Input, Gate, Double, Spread and Output as you set them. The factory ones have Input Boost and Input EQ off.

## Build

You need Node.js and Rust.

```powershell
npm install
npm run build
```

This builds the plugin in `.soundor/dist/vst3` and the website in `.soundor/dist/web`. The website is a folder of static files that works on any host with HTTPS, also below a folder as on GitHub Pages. `gh workflow run pages.yml` deploys `main` to [fredimachado.github.io/Bruttus](https://fredimachado.github.io/Bruttus/).

Bruttus Live also needs Visual Studio's C++ tools with CMake, and Git. The first build fetches JUCE into `work/`. The build ends with Live's own check, which plays the plugin in memory and saves and restores a session, without opening an audio device.

| Command | What it does |
| --- | --- |
| `npm run build` | Builds the plugin and the website, without this computer's paths in them |
| `npm run dev` | Opens the plugin with live reload |
| `npm run dev:web` | The same in the browser, with a dry guitar loop |
| `npm run check` | Types, UI tests, Rust tests, formatting and Clippy |
| `npm run package:win` | Builds the plugin and Bruttus Live, and lays them out in `staging/Bruttus` |
| `npm start` | Opens Bruttus Live from there |
| `npm run serve:web` | Serves the built website at `http://localhost:4174/Bruttus/` |
| `npm run test:vst3` | Tests the built VST3 in a host |
| `npm run test:web` | Tests the website in Chromium, and the impulse responses in Firefox and WebKit too |
| `npm run art` | Redraws the faceplate and the icon in `assets/` |

Bruttus solves the whole circuit about 384,000 times a second, so it is heavy: about 14% of one core per channel on the development computer. A stereo input needs two channels, and so does Double. In the browser it used about 22% of the audio thread there, and 47% with Double, Input Boost and Input EQ on.

## Release

Set the new version in `package.json` (`npm version --no-git-tag-version`), `lib/Cargo.toml`, `soundor.config.ts`, `standalone/asio/CMakeLists.txt` and `standalone/asio/main.cpp`, write `docs/releases/v<version>.md`, and push to `main`. Then run:

```powershell
gh workflow run release.yml -f version=0.1.0
```

It runs every check, builds the plugin and Bruttus Live for Windows x64, publishes the release with checksums and deploys the browser version. Add `-f dry_run=true` to check and build without publishing anything.

## Licence

Bruttus is licensed under the [MIT License](LICENSE), except for Bruttus Live in `standalone/asio`.

Bruttus Live is built with [JUCE](https://juce.com) under its AGPLv3 option, so the app in `standalone/asio` is licensed under the [AGPL-3.0](standalone/asio/LICENSE). See its [notice](standalone/asio/NOTICE.txt). The plugin has no JUCE in it and is a separate work.

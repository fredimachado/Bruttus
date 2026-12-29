# Cabinet impulse responses

Bruttus has its own 4×12 and microphone. You can put yours in its place by loading an impulse response (IR), a short WAV file that holds the sound of a speaker cabinet and a microphone. The VST3, Bruttus Live and the browser version all do it.

![The speaker rack with a loaded response: its name on the screen, Load IR, Built-in and the link beside it, and one knob for its level](impulse-responses.png)

## Load a response

1. In the speaker rack at the bottom, click **Load IR** and pick a WAV.
2. The screen shows the file's name instead of the microphone, and **IR level** takes the place of **Position** and **Distance**.

**Cabinet** has to be on for you to hear it. Cancel leaves everything as it was. You can load while you play: the cabinets crossfade. There is no drag and drop.

**Built-in** goes back to Bruttus's own cabinet and microphone, where you left them.

**V30** and **G12M** still do something with a response loaded. They no longer pick the speaker you hear, but they do set the load on the output valves.

## Which files work

- WAV, mono or stereo.
- PCM of 8, 16, 24 or 32 bits, or float of 32 or 64 bits.
- Sample rates from 8 kHz to 192 kHz.
- Up to 16 MiB.

AIFF, FLAC, MP3, compressed WAV and files with more than two channels do not load.

Bruttus keeps the first 200 ms of a file. A longer one gets a 5 ms fade at the end of that, and the screen says **Cut to its first 200 ms.**

When the session runs at the file's sample rate, Bruttus plays it sample for sample. At any other rate it resamples it, and the response then starts 4 of the file's samples later, under 0.1 ms for files at 44.1 kHz and up. Either way your DAW gets no extra latency to make up for.

## Level

When you load a file, Bruttus sets its level so that it sounds about as loud as the built-in cabinet. In our tests that held to within 1 dB on every factory preset. Set the rest by ear with **IR level**.

- The range is −36 to +12 dB, in steps of 0.5 dB with the arrow keys and the mouse wheel.
- **0.0 dB** is the file as it was recorded. Double-click the knob to go there, or press Delete while it has the focus.

The level is not a host parameter, so a DAW cannot automate it.

## Left, right and stereo files

The two sides are the two takes of **Double**. They are linked to begin with, so both play the same response.

- Click **Link L/R** to give each side its own. Both start with what you had. The **L** and **R** switch that appears beside it picks the side that **Load IR**, **Built-in** and **IR level** work on. It is not the one in the input rack, which picks input settings.
- Click **Link** to link them again. Both sides then play what the left one had. **Undo** brings the right one back.

A stereo file depends on the link:

- **Linked.** The left channel goes to the left side and the right channel to the right. Bruttus unlinks the sides, they share one level, and the screen says **Stereo, one level.** Load something else into one side and each has its own level again.
- **Unlinked.** Only the left channel goes to the side shown, and the screen says **Left channel only: sides not linked.** To load both channels, link the sides first.

With **Double** off you hear the left side only, on both outputs, also when the input is stereo.

## Undo, Reset, presets and A/B

Loading, a level change, **Built-in**, linking and unlinking are one **Undo** step each.

Presets and A/B leave the responses alone: A and B play the same ones. **Reset** puts both sides back on the built-in cabinet, as part of its one undo step.

## What is saved

Bruttus saves the response itself, not where the file was. Once it is loaded you can move or delete the WAV. It plays with the editor closed.

| Where you play | Where the response is kept |
| --- | --- |
| DAW | In the project, with the rest of the plugin's settings |
| Bruttus Live | In Live's session, written when you close it normally: under `%LOCALAPPDATA%\Soundor` on Windows, `~/Library/Application Support/Soundor` on macOS and `~/.config/soundor` on Linux |
| Browser | In that browser's storage. It is still there after a reload |

Your presets do not hold responses. A version of Bruttus from before this feature opens such a session with the built-in cabinet, and drops the responses when it saves.

## Messages

The screen writes these under the name. With the sides unlinked, a message about one side starts with **L:** or **R:**.

| Message | What it means |
| --- | --- |
| Waiting for audio. | No sound has run through Bruttus with this response yet. Start your DAW's audio or press Play. In Live, choose an audio interface. |
| Waiting for the file… | Bruttus is reading the file, or its file window is open. |
| The built-in still plays. / The last one still plays. | The new response is not ready yet. |
| Fading in. | The crossfade to the new cabinet is running. |
| Level at its limit, may sound quiet. / loud. | Matching the built-in cabinet would have taken more than the knob has. |
| Not heard: Cabinet is off. | Turn **Cabinet** on. |
| R not heard: Double is off. | Turn **Double** on to hear the right side. |
| Damaged, the built-in plays. | The response saved in this session is damaged. Load the file again. |

When a file does not load, your cabinet stays as it was.

| Message | What to do |
| --- | --- |
| This is not a readable WAV file. | Pick a WAV. The file may also be broken or cut short. |
| This WAV format is not supported. | Save it again as PCM or float WAV. |
| Only mono and stereo impulse responses are supported. | Export one or two channels. |
| This file's sample rate is not supported. | Use 8 kHz to 192 kHz. |
| This file is too large for an impulse response. | It is over 16 MiB. |
| This impulse response is silent. | There is no sound in its first 200 ms. |
| This file holds invalid samples. | It holds values that are not audio. Export it again. |
| This impulse response has no level that can be matched. | Bruttus could not work out a level for it. Try another file. |
| The file could not be read: … | The system's reason follows. |
| The file was not loaded: the cabinets changed meanwhile. | You changed a cabinet, for example with **Undo**, before the file was ready. Load it again. |
| The earlier file was not loaded: you asked for another one. | Only your last request counts. |
| The browser did not open its file window. | Click **Load IR** again. |
| The file took too long to load. | Browser version. Reading it took more than 30 seconds. |

## In the browser

**Load IR** opens the browser's own file window. The file stays on your computer. The page stands still while it takes in a big file, about a second for each MiB.

## Processor time

A response added less than 1% of a core at 48 kHz on the development computer. The amplifier always runs at its own high rate, and the response at the session's.

## When you need more

Bruttus plays one file per side, up to 200 ms, and the level is all you can change about it. To blend microphones, filter the response or keep a longer one, turn **Cabinet** off and put an IR loader after Bruttus in the DAW. Lower your monitors first. With **Double** on, that loader must treat left and right separately.

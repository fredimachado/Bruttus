# Circuit notes

Bruttus is a two-channel, high-gain valve amplifier with four EL34s. It is not a part-for-part copy of any one amplifier. Some part values come from published drawings, some are fitted to measurements, and some are my own choices. This page says which is which.

- **Known**: published by Celestion or Shure.
- **Borrowed**: read from the published drawing of another amplifier.
- **Fitted**: set so that the output matches the measurements.
- **Formula**: no longer a valve at all. A curve with a few limits, fitted in the same way, because no valve I tried clips the way the measurements show.
- **Chosen**: no source. Picked by calculation or by judgement.

## Signal path

```
Input ─ 68k ─ V1A ─┬─ Overdrive ─ V2A ─ V2B (cold) ─┬─ V3A ─ V3B follower ─ tone stack ─ volume
                   └─ Drive ───── V1B ──────────────┘                                     │
 speaker terminals ─ transformer ─ 4 × EL34 ─ phase inverter ─────────────────────────────┘
        │                                         │
        ├─ Feedback, Depth, Presence ─────────────┘
        └─ 4×12 ─ SM57 ─ Output
```

### Preamp

| Part | Value | Origin |
| --- | --- | --- |
| V1A | 220k plate, 1.8k with 1 µF, 359 V | Borrowed: SLO-100, Decatone |
| Into the Overdrive pot | 20 nF, then 470k with 2 nF across it | Borrowed: SLO-100. The measurements agree |
| Overdrive pot | 500k, 1 nF from top to wiper | Borrowed: SLO-100. The measurements agree |
| V2A | Formula: gain 64 | Formula |
| After V2A | 6.9 nF, then 20.7k over 1M. The SLO has 20 nF and 470k | Fitted |
| V2B, the cold clipper | Formula: gain 4.8 | Formula |
| After V2B | 2.56 nF across the plate, then 32 nF and 65k to ground | Fitted |
| Into the Drive pot | 470k and 470k over 39k, then 500k | Borrowed: Decatone |
| V1B, Drive channel | Formula: gain 64 | Formula |
| After V1B | 5.8M with 46 pF, 2.3M with 97 pF to ground, 0.66 nF, 2.7M | Fitted |
| V3A | Formula: gain 77 | Formula |
| V3B | Follower that adds nothing of its own. Its bends are part of V3A's formula | Formula |
| Tone stack | 47k, 470 pF, 22 nF, 22 nF, Treble 250k, Bass 1M, Middle 25k | Borrowed: SLO-100. It fits 38 measured settings within 0.03 dB on average. A Marshall's 33k is up to 3 dB off |
| Volume 1 and 2 | 1M, after the tone stack | Position inferred from the valve layout |
| Effects loop | Gain of 1.11 | Fitted |

### The stages that are formulas

Only V1A is still solved as a valve. The other four each do this to the signal, in this order:

1. **Grid.** It follows the signal up to a limit and stays there. When the note turns back, the grid leaves at once and drifts towards where it would have been.
2. **Gain**, less what the cathode takes back below the shelf.
3. **Plate.** It stops at a ceiling on each side, each with its own softness.

A quiet note meets only the gain and the shelf. That is why how a stage clips could be fitted without touching the tone of quiet notes.

| | V1B | V2A | V2B | V3A |
| --- | --- | --- | --- | --- |
| Gain | 64 | 64 | 4.8 | 77 |
| Grid held above | +4.3 V | | +47 V | +1.5 V |
| Grid held below | | −2.3 V | | −2.1 V |
| It lets go at | 3.2 kHz | 1.25 kHz | 2.7 kHz | 1.3 kHz |
| Plate stops at | +74, −142 V | +95, −201 V | +26, −43 V | +95, −85 V |
| Softness | 16, 39 V | 6.6, 52 V | 7, 11 V | 17, 6 V |
| Cathode shelf | 425 Hz to 1.08 kHz | 88 to 191 Hz | 4.7 to 55 Hz | 106 to 163 Hz |

Three details were needed to match distorted notes:

- On the Overdrive channel, all of V3A's limits are 17% lower and its grid lets go at 2.8 kHz.
- With Extra Boost, V1B's cathode follows its plate only as far as +17 and −35 V.
- After V3A a gentle bass cut (2.3 to 40 Hz) makes flat tops tilt. The opposite boost ahead of V3A keeps the bass of quiet notes.

### How the knobs travel

Real audio pots are made of straight sections, and the measured ones bend at 2, 5 and 8 on the knob. The table gives the share of the track behind the wiper at those three points, all fitted. Middle, Treble and Presence are linear.

| Knob | at 2 | at 5 | at 8 |
| --- | --- | --- | --- |
| Drive | 3.0% | 9.4% | 48.4% |
| Overdrive | 1.9% | 7.5% | 39.9% |
| Volume 1 and 2 | 4% | 10% | 64% |
| Bass | 4.4% | 11.4% | 51.4% |
| Depth | 6.7% | 20% | 52.8% |
| Feedback, from its +5 end | 3.7% | 11.3% | 66% |

So most of the gain and volume sits above 5, with a clear step between 5 and 6.

### Thick

The **Thick** switch gives the amplifier more gain, low mids and bass, and Depth and Presence more reach. It is on by default, and every value is chosen. Off is the fitted amplifier.

| Part | Off | On |
| --- | --- | --- |
| Into the Overdrive pot | 470k | 300k |
| V2A cathode shelf | 88 to 191 Hz | 68 to 147 Hz |
| V2B gain | 4.8 | 7.3 |
| Depth | 329k, 4.9 nF | 500k, 4 nF |
| Presence | 100 nF | 220 nF |

For quiet notes at noon it adds 6 to 8 dB below 250 Hz and 3.5 to 5 dB above. Once the channel distorts, most of that turns into 2 to 3 dB more at 80 Hz and a little more saturation. On the Drive channel only the Depth and Presence parts change.

### Bright, Boost and Extra Boost

**Bright** and **Boost** follow the Decatone's bright switch and its clean/crunch relay.

| Switch | What changes |
| --- | --- |
| Bright | 470 pF across the resistor ahead of the Drive pot. Adds about 5 dB above 2 kHz |
| Boost | Shorts one 470k and lifts the 39k shunt. Adds about 23 dB to every note |
| Extra Boost | Puts 7.7k across the 5.8M after V1B. Adds 15 dB at 1 kHz, with or without Boost |

### Power stage

| Part | Value | Origin |
| --- | --- | --- |
| Phase inverter | 82k and 100k, 470 Ω, 10k, 4.7k | Borrowed: the SLO-100, Decatone and Marshall 2203 agree |
| Coupling capacitors | 208 nF in, 480 nF to the other grid, 234 nF out. A Marshall has 22, 100 and 22 nF | Fitted |
| Output valves | A formula in place of the 4 × EL34: 9 mA for each volt between the grids, never more than 0.3 A | Formula |
| Transformer | 1.9k plate to plate | Borrowed: Marshall 100 W replacement |
| Presence | 27k, 100 nF. 220 nF with Thick | Fitted. The SLO-100 has 25k and 100 nF. Thick's is chosen |
| Depth | 329k, 4.9 nF. 500k, 4 nF with Thick | Fitted. The SLO-100 option has 1M and 4.7 nF. Thick's are chosen |
| Feedback, −5 to +5 | 116k, 25k at the centre, 13k, from the 4 Ω tap | Fitted |
| Supply | 470 V behind 0 to 800 Ω, the Sag knob. 90 Ω at 2 and 310 Ω at 5. Reservoir 100 µF | Chosen |

Four things need a word:

- **The limit is outside the feedback loop.** In an amplifier the output valves are part of the loop, so when they run out of current the feedback pulls a loud note up to 17 degrees early. The measurements do not show that: a limited note stays about where a quiet one is. So the loop here is worked out without a limit, and the limit comes after it. It is the current that is limited, at about a third of what four EL34s give, which leaves low notes near the speaker's resonance some 13 dB louder than 1 kHz when the stage is flat out.
- **Speaker load.** The valves see a peak at 87 Hz and 10% of the published G12H inductance, which is what the measurements ask for. The cabinet you hear keeps its own values.
- **Transformer.** Leakage (17 mH), inductance (381 H) and winding capacitance (10 pF) are fitted. A 3 nF + 2 kΩ branch across the primary stands for its losses.
- **Sag.** The output valves' current makes the supply give way through its resistance, and the current they can pass falls with the power of 3/2 of what is left. The gain falls too, but less. Resistance times reservoir sets the speed: 9 ms at 2, 80 ms at 10. With Volume 2 at 8, a loud 110 Hz note loses 0.7 dB at 2, 2.1 dB at 5 and 4.5 dB at 10 while it is held, and 0.2 dB of its first 9 ms. Only the output stage sags here. In an amplifier the preamp's supply follows a little.

### Cabinet

| Part | Basis |
| --- | --- |
| V30 and G12M curves | Fitted to Celestion's on-axis charts plus Shure's SM57 chart. The average error is 0.10 and 0.16 dB below 6.5 kHz |
| Correction on top, G12M | Five bands and a steeper cut below 77 Hz, fitted to measurements with the cabinet on: −3.6 dB at 650 Hz, +5.5 at 1.5 kHz, −4.9 at 1.9 kHz, −6 at 5.7 kHz, +12 at 7.1 kHz. The last one fills a notch in Celestion's chart |
| Correction on top, V30 | Only the cut below 77 Hz and the 650 Hz band, which may belong to the box. A guess: no V30 was measured |
| Speaker choice | Two common guitar speakers. Chosen |
| Impedance rise | Fitted to a published G12H measurement |
| Box resonance | 110 Hz and 115 Hz, near measured sealed 4×12s. The height of the peak is an estimate |
| Mic Distance | The proximity effect of a cardioid, calculated |
| Treble up close | Celestion measures at one metre. Near the cloth, sound from the cone's edge arrives late, which costs up to 6.5 dB around 2.5 kHz and fades with distance. The effect is physics, its size is fitted |
| The other three speakers | Add 3 dB below about 300 Hz. The effect is physics, its size is fitted |
| Mic Position | Up to 11 dB less treble at the cone's edge. Chosen |

The speaker loads the output valves whether or not **Cabinet** is on. With it off you hear the speaker terminals.

A loaded [impulse response](impulse-responses.md) takes the place of everything in this table except the speaker's load. It works on the signal at the speaker terminals, at the session's own sample rate, with no added latency. Its starting level is the one at which it is as loud as the built-in cabinet, measured by K-weighted loudness on a dry guitar through the default sound.

### Input boost and equaliser

Not part of any amplifier. The curves and ranges are Centish's, where the pedals' circuits are worked out from their schematics. Everything here is linear, so the valves do the distorting. It sits after the gate, one for each amplifier, and runs at the circuit's own rate.

| Part | Value |
| --- | --- |
| T808 | High-pass at 15.6 and 15.9 Hz, a shelf from 60.8 up to 720.5 Hz, low-pass at 868 Hz |
| Super OD | High-pass at 7, 10.8 and 88.4 Hz, shelves at 89.8 to 720.5, 469 to 402 and 3655 to 2368 Hz, low-pass at 1592 Hz |
| AC Boost | High-pass at 8 and 339 Hz, low-pass at 1634 and 22575 Hz |
| Treble Boost | High-pass at 2650 Hz |
| Level | Each curve peaks at 0 dB, then Boost Level adds 0 to 24 dB |
| Band | Second-order bell or shelf, 20 Hz to 20 kHz, Q 0.1 to 4, ±12 dB |
| Cuts | First-order, 6 dB per octave |
| Changes | Every setting slides over about 5 ms. The band goes flat before it changes type |

The tests hold the boosts to 0.3 dB of the schematics' curves (1 dB for AC Boost, which is a fit) from 50 Hz to 10 kHz, and the equaliser to 0.1 dB of the curve on its graph. With both off the output is sample for sample what it was without them. Both on take about 0.6% of one core more.

### Double

Not part of any amplifier. It works as in Centish.

| Part | Value |
| --- | --- |
| Second take | The gated guitar, 3 to 20 ms late, ahead of the distortion |
| Drift | A new delay every 0.4 to 0.6 seconds, between 69% and 131% of Spread, with eased steps |
| Level | Drifts between 89% and 111% |
| Phase | Two all-pass filters, at 193 and 1360 Hz |
| Second amplifier | The same controls, except its own input boost and equaliser. Its treble capacitor is 5% larger and its middle capacitor 5% smaller |
| Mono output | Both takes at −3 dB, which keeps the loudness. With every knob at 10 the sum can go 1 dB over full scale, where it clips |

With Double off the second amplifier sleeps, unless the input is stereo. The left output is the same with Double on or off when the input is mono. With Double off, both sides of a stereo input have the left input settings.

## How it is solved

- The parts between the stages are small nodal circuits. V1A's valve equations are solved inside the sample, together with the current V2A's grid draws from it.
- The feedback loop is solved in the same sample too, with no delay in it.
- The circuit runs at about 384 kHz: 8× at 44.1 and 48 kHz, 4× at 88.2 and 96 kHz, 2× above.

## Measured

These are measurements of the model, not of a real amplifier. The power figures are with Sag at 0.

| Check | Result |
| --- | --- |
| V1A idle voltages against Koren's full model | Within 3% |
| Quiet notes through each formula against its gain and shelf | Within 0.8 dB, 40 Hz to 5 kHz |
| Output stage against a separate calculation of the same circuit | Within 0.35 dB, six settings, 60 Hz to 8 kHz |
| Power into a 16 Ω resistor, 1 kHz | 8 W at 1.6% distortion, 22 W at 11%, 40 W fully clipped. Four real EL34s give about 100 W. The measurements show a limit this early too |
| Feedback loop | Settles at every corner of Depth, Feedback and Presence, with three loads |
| Aliasing below 12 kHz, 1357 Hz sine | −77 dB at Overdrive 5, −56 dB at 10, −74 dB with both boosts, −58 dB with both boosts and Drive at 10 |
| Double on a dry guitar recording, three settings | The right is 0.3 to 0.6 dB louder than the left. Their correlation is below 0.1 |
| Processor load at 48 kHz | About 14% of one core per channel, on the development computer. Double takes two |

## Compared with the measurements

Measured on 28 December 2026 with the same signals and knob positions, and with gate, pedals, EQ and effects off (`tools/compare.py`). "Before" is Bruttus before it was tuned to these measurements. Thick is off, because the measurements have nothing like it, and Sag is at 0, because the fit was made without it. At its default of 2, Sag makes Bruttus about 0.5 dB quieter than these figures. "Distorts from" is the input peak where the output falls 3 dB short of straight-line growth.

Bruttus plays about 4.5 dB quieter at the same settings, so that nothing clips at an Output of 0 dB. The comparisons below leave that constant out.

**Every knob.** I measured more than 250 settings covering the full travel of each knob, and fitted to those. As a check I then drew 40 random settings of all knobs and switches after the values were fixed, with the volumes between 1 and 8. "Last version" is Bruttus with valve equations in every stage, at the same 40 settings.

| 40 random settings | Last version | Bruttus |
| --- | --- | --- |
| Tone of a quiet signal, average error | 0.4 dB | 0.3 dB |
| Loudness of a guitar recording, average error | 1.2 dB | 0.2 dB |
| The same, worst setting | 3.1 dB | 0.7 dB |
| Balance of a guitar recording, band by band up to 5 kHz | 1.2 dB | 0.3 dB |

**The wave itself.** The hardest test: take the same guitar recording from both, line the two up in level and time, and subtract. What is left over, as a share of the signal, at the middle one of the settings:

| Left over, same 40 settings | Last version | Bruttus |
| --- | --- | --- |
| Drive, no boost | 33% | 8% |
| Drive with Bright, Boost or Extra Boost | 73% | 24% |
| Overdrive | 55% | 32% |

On distorted notes most of what is left comes from the steep edges of the wave. The typical edge is 4 millionths of a second early or late on Drive and 9 on Overdrive, where one in ten is off by about 70 or more.

| | Measured | Before tuning | Bruttus |
|---|---|---|---|
| Boost adds, 1 kHz | 23 dB | 35 dB | 23 dB |
| Extra Boost adds on top, 1 kHz | 15.5 dB | 6 dB | 15.5 dB |
| Drive from 5 to 10 adds | 20.5 dB | 6 dB | 20.5 dB |
| Overdrive from 5 to 10 adds, 200 Hz | 22.5 dB | | 22.5 dB |
| Clean Drive channel distorts from, 1 kHz | −4.5 dBFS | −18 dBFS | −5 dBFS |
| Boosted Drive channel distorts from, 1 kHz | −28 dBFS | −53 dBFS | −28 dBFS |
| Overdrive channel distorts from, 110 Hz | −41 dBFS | −58 dBFS | −41 dBFS |
| Overdrive channel distorts from, 1 kHz | −59 dBFS | −64 dBFS | −59 dBFS |
| 4×12 G12M and microphone, 60 Hz to 8 kHz in third-octaves | | about 3 dB off | 1.2 dB off |

What still differs:

- Guitar has 1 dB less at 8 kHz and 2.5 dB less at 12.5 kHz. A guitar speaker removes most of that.
- With Overdrive at 0, the measurements have a faint clean sound. Bruttus is silent there.
- With a volume knob at 10, a loud held note at 110 Hz sits up to 18 degrees away from the measurements. At 5 it stays within 7.
- The G12M cabinet has 4 dB less in a narrow band at 7 kHz.
- Right after a very loud low note stops, a quiet one is about 4 dB softer than in the measurements for some 20 milliseconds.

## Not checked

- Nothing was compared with a real amplifier or a recording of one.
- The V30 has no measured counterpart.
- Nobody has judged the sound by ear yet.

## Sources

- Soldano drawings: [SLO-100](https://el34world.com/charts/Schematics/files/Soldano/Soldano_slo100.pdf), [Decatone](https://el34world.com/charts/Schematics/files/Soldano/Soldano_decatone.pdf), and Rob Robinette's [How the SLO-100 works](https://robrobinette.com/How_the_Saldano_SLO-100_Works.htm)
- Marshall: [2203 factory drawing](https://el34world.com/charts/Schematics/files/Marshall/Marshall_jcm800_lead_mstvol_100w_2203.pdf), and a [100 W replacement transformer](https://www.tubeampdoctor.com/en/output-transformer-for-marshall-100w-amps-used-since-1966-for-all-100w-models)
- Valves: Norman Koren's [SPICE models](https://www.normankoren.com/Audio/Tubemodspice_article.html)
- Speakers: Celestion [Vintage 30](https://celestion.com/product/vintage-30/) and [G12M Heritage](https://celestion.com/product/heritage-series-g12m/), and audioXpress's [G12H measurement](https://audioxpress.com/article/Test-Bench-Celestion-G12H-GreenBack-12-Guitar-Speaker-Reissue)
- Sealed 4×12 resonance: [Marshall 1960AV](https://forum.fractalaudio.com/threads/marshall-1960av-ir-and-speaker-curve.216416/) and [1982](https://forum.fractalaudio.com/threads/measured-lf-resonant-frequency-of-a-marshall-4x12.31787/)
- Microphone: [Shure SM57 specification](https://im.static-thomann.de/pics//atg/atgdata/document/specs/105768.pdf)

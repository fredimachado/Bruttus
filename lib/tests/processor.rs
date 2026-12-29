use plugin::PluginProcessor;
use soundor::testing::TestProcessor;
use std::f64::consts::TAU;

type Plugin = TestProcessor<PluginProcessor>;

fn make(layout: &str, rate: f64, block: usize, args: &[(&str, f64)]) -> Plugin {
    let mut builder = Plugin::new()
        .named_layout(layout)
        .sample_rate(rate)
        .block_size(block);
    for &(id, value) in args {
        builder = builder.parameter(id, value);
    }
    builder.build()
}
fn render(x: &[f32], args: &[(&str, f64)]) -> Vec<f32> {
    make("mono", 48_000., 512, args).process(&[x]).remove(0)
}
fn riff(n: usize) -> Vec<f32> {
    (0..n)
        .map(|i| {
            let t = TAU * i as f64 / 48_000.;
            (0.13 * (t * 110.).sin() + 0.08 * (t * 164.81).sin() + 0.04 * (t * 880.).sin()) as f32
        })
        .collect()
}
fn tone(rate: f64, hz: f64, peak: f64, n: usize) -> Vec<f32> {
    (0..n)
        .map(|i| (peak * (TAU * hz * i as f64 / rate).sin()) as f32)
        .collect()
}
fn rms(x: &[f32]) -> f64 {
    (x.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / x.len() as f64).sqrt()
}
/// Amplitude of one frequency in a stretch that holds whole cycles of it.
fn level(x: &[f32], rate: f64, hz: f64) -> f64 {
    let (mut re, mut im) = (0., 0.);
    for (i, v) in x.iter().enumerate() {
        let (s, c) = (TAU * hz * i as f64 / rate).sin_cos();
        re += f64::from(*v) * c;
        im += f64::from(*v) * s;
    }
    2. * re.hypot(im) / x.len() as f64
}
fn differs(a: &[f32], b: &[f32]) -> f64 {
    let d: Vec<_> = a.iter().zip(b).map(|(a, b)| a - b).collect();
    rms(&d) / rms(a).max(rms(b))
}

#[test]
fn bypass_is_dry_and_output_trim_comes_after_the_amplifier() {
    let x = riff(4096);
    assert_eq!(
        render(&x, &[("bypass", 1.), ("input", 20.), ("output", -36.)]),
        x
    );
    let (a, b) = (render(&x, &[]), render(&x, &[("output", -20.)]));
    assert!((rms(&b) / rms(&a) - 0.1).abs() < 1e-5);
}

#[test]
fn every_control_is_heard_on_its_own_channel_and_only_there() {
    let x = riff(24_000);
    let shared = [
        ("bass", 0.),
        ("middle", 0.),
        ("treble", 0.),
        ("depth", 0.),
        ("feedback", 5.),
        // Most of Presence is in its upper half.
        ("presence", 10.),
        ("sag", 10.),
        ("cab", 0.),
        ("speaker", 1.),
        ("micPosition", 10.),
        ("micDistance", 30.),
        ("thick", 0.),
    ];
    let own = [
        [
            ("drive", 1.),
            ("volume1", 1.),
            ("bright", 1.),
            ("boost", 1.),
            ("extraBoost", 1.),
        ]
        .as_slice(),
        [("overdrive", 0.5), ("volume2", 1.)].as_slice(),
    ];
    for channel in 0..2 {
        let select = ("channel", channel as f64);
        let base = render(&x, &[select]);
        for &knob in shared.iter().chain(own[channel]) {
            let moved = differs(&base, &render(&x, &[select, knob]));
            assert!(moved > 0.03, "{knob:?} on {channel}: {moved}");
        }
        for &knob in own[1 - channel] {
            assert_eq!(base, render(&x, &[select, knob]), "{knob:?} on {channel}");
        }
    }
}

#[test]
fn a_volume_at_zero_is_silent_and_the_gate_closes_before_the_amplifier() {
    let x = riff(12_000);
    let loud = rms(&render(&x, &[]));
    assert!(rms(&render(&x, &[("volume2", 0.)])) < 1e-4 * loud);
    let quiet: Vec<_> = x.iter().map(|v| v * 0.01).collect();
    let open = rms(&render(&quiet, &[]));
    let shut = rms(&render(&quiet, &[("gate", -40.)]));
    assert!(shut < 1e-4 * open, "{shut} {open}");
    // The threshold is on the trimmed signal.
    assert!(rms(&render(&quiet, &[("gate", -40.), ("input", 18.)])) > 0.3 * open);
}

#[test]
fn layouts_share_one_sound_and_stereo_keeps_its_sides_apart() {
    let x = riff(6000);
    let mono = render(&x, &[]);
    let guitar = make("guitar", 48_000., 512, &[]).process(&[&x]);
    assert_eq!(guitar[0], mono);
    assert_eq!(guitar[1], mono);
    let silence = vec![0.; x.len()];
    let stereo = make("stereo", 48_000., 512, &[]).process(&[&silence, &x]);
    assert_eq!(stereo[0], silence);
    assert_eq!(stereo[1], mono);
}

/// Both outputs for a mono guitar with Double on.
fn doubled(x: &[f32], args: &[(&str, f64)]) -> [Vec<f32>; 2] {
    let args = [&[("double", 1.)], args].concat();
    let y = make("guitar", 48_000., 512, &args).process(&[x]);
    y.try_into().unwrap()
}

#[test]
fn double_plays_a_later_take_on_the_right_and_leaves_the_left_alone() {
    // Clean enough for the two takes to be compared as waves.
    let clean = [("channel", 0.), ("drive", 2.), ("input", -24.), ("cab", 0.)];
    // Noise has one best match, and its lows are not turned in phase.
    let mut seed = 1u32;
    let x: Vec<f32> = (0..96_000)
        .map(|_| {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            0.1 * ((seed >> 8) as f32 / 8388608. - 1.)
        })
        .collect();
    for spread in [3., 6., 20.] {
        let args = [&clean[..], &[("spread", spread)]].concat();
        let [left, right] = doubled(&x, &args);
        assert_eq!(left, render(&x, &clean));
        // 20 ms of sound a second in, against every delay up to 30 ms.
        let match_at = |lag: usize| -> f64 {
            (48_000..48_960)
                .map(|i| f64::from(right[i]) * f64::from(left[i - lag]))
                .sum()
        };
        let best = (0..1440).max_by(|a, b| match_at(*a).total_cmp(&match_at(*b)));
        let share = best.unwrap() as f64 / 48. / spread;
        assert!((0.65..1.35).contains(&share), "{spread} ms: {share}");
    }
}

#[test]
fn double_is_wide_and_as_loud_on_every_output() {
    let x = riff(48_000);
    let single = render(&x, &[]);
    let [left, right] = doubled(&x, &[]);
    assert_eq!(left, single);
    assert!(differs(&left, &right) > 0.5);
    let gain = |y: &[f32]| 20. * (rms(&y[4800..]) / rms(&single[4800..])).log10();
    assert!(gain(&right).abs() < 1., "{}", gain(&right));
    // Spread is for the second take alone, and does nothing without it.
    assert_eq!(single, render(&x, &[("spread", 20.)]));
    // Both sides of a stereo guitar go into both takes.
    let (half, none) = (
        x.iter().map(|v| 2. * v).collect::<Vec<_>>(),
        vec![0.; 48_000],
    );
    let y = make("stereo", 48_000., 512, &[("double", 1.)]).process(&[&half, &none]);
    assert_eq!(y, [left, right]);
}

/// Every input control, away from its default and with its own switch on.
const FRONT: [&[(&str, f64)]; 8] = [
    &[("InputBoost", 1.)],
    &[("InputBoost", 1.), ("BoostType", 1.)],
    &[("InputBoost", 1.), ("BoostLevel", 20.)],
    &[("InputEq", 1.), ("EqGain", 9.)],
    &[("InputEq", 1.), ("EqGain", 9.), ("EqType", 1.), ("EqQ", 3.)],
    &[("InputEq", 1.), ("EqGain", 9.), ("EqFreq", 200.)],
    &[("InputEq", 1.), ("LowCut", 400.)],
    &[("InputEq", 1.), ("HighCut", 1000.)],
];
/// Those of one side, by the names they have there.
fn side(right: bool, front: &[(&str, f64)]) -> Vec<(String, f64)> {
    let name = |id: &str| match right {
        true => format!("right{id}"),
        false => id[..1].to_lowercase() + &id[1..],
    };
    front.iter().map(|&(id, v)| (name(id), v)).collect()
}
fn args<'a>(front: &'a [(String, f64)], more: &[(&'a str, f64)]) -> Vec<(&'a str, f64)> {
    let front = front.iter().map(|(id, v)| (id.as_str(), *v));
    front.chain(more.iter().copied()).collect()
}

#[test]
fn left_and_right_inputs_shape_their_own_take() {
    let x = riff(12_000);
    let plain = render(&x, &[]);
    let [one, two] = doubled(&x, &[]);
    for front in FRONT {
        let (left, right) = (side(false, front), side(true, front));
        let heard = render(&x, &args(&left, &[]));
        assert!(differs(&plain, &heard) > 0.03, "{front:?}");
        // Without Double there is only Left, on both sides of a stereo guitar.
        assert_eq!(plain, render(&x, &args(&right, &[])), "{front:?}");
        let stereo = make("stereo", 48_000., 512, &args(&left, &[])).process(&[&x, &x]);
        assert_eq!(stereo, [heard.clone(), heard.clone()], "{front:?}");
        let [a, b] = doubled(&x, &args(&left, &[]));
        assert_eq!([&a, &b], [&heard, &two], "{front:?}");
        let [a, b] = doubled(&x, &args(&right, &[]));
        assert_eq!(a, one, "{front:?}");
        assert!(differs(&b, &two) > 0.03, "{front:?}");
    }
}

#[test]
fn input_settings_wait_behind_their_switches_and_after_the_gate() {
    let x = riff(12_000);
    let waiting = [
        ("boostType", 2.),
        ("boostLevel", 24.),
        ("eqType", 2.),
        ("eqFreq", 300.),
        ("eqGain", -12.),
        ("eqQ", 4.),
        ("lowCut", 1000.),
        ("highCut", 1000.),
    ];
    assert_eq!(render(&x, &[]), render(&x, &waiting));
    // A neutral boost is the same as more Input, except to the gate.
    let quiet: Vec<_> = x.iter().map(|v| v * 0.01).collect();
    let on = ("inputBoost", 1.);
    let boosted = render(&quiet, &[on, ("boostLevel", 18.)]);
    assert!(differs(&boosted, &render(&quiet, &[("input", 18.)])) < 1e-3);
    let shut = render(&quiet, &[on, ("boostLevel", 18.), ("gate", -40.)]);
    assert!(rms(&shut) < 1e-3 * rms(&boosted));
}

#[test]
fn double_turned_on_later_ends_up_as_if_it_had_been_on() {
    let x = riff(48_000);
    for layout in ["mono", "guitar", "stereo"] {
        let input = vec![&x[..]; 1 + usize::from(layout == "stereo")];
        let later = [("double", 1.), ("treble", 8.), ("rightInputBoost", 1.)];
        let mut p = make(layout, 48_000., 64, &[]);
        // Everything moves while the second amplifier sleeps, then it wakes.
        for change in [None, Some(later[1]), Some(later[2]), Some(later[0])] {
            if let Some((id, to)) = change {
                p.set_parameter(id, to);
            }
            p.process(&input);
        }
        let mut q = make(layout, 48_000., 64, &later);
        for _ in 0..4 {
            q.process(&input);
        }
        let (a, b) = (p.process(&input), q.process(&input));
        for (a, b) in a.iter().zip(&b) {
            let gap = differs(&a[24_000..], &b[24_000..]);
            assert!(gap < 0.01, "{layout}: {gap}");
        }
        // And off again, both outputs are the one amplifier's.
        p.set_parameter("double", 0.);
        p.process(&input);
        let y = p.process(&input);
        let gap = differs(&y[0], &y[y.len() - 1]);
        assert!(gap < 1e-4, "{layout}: {gap}");
    }
}

#[test]
fn blocks_resets_and_rates_do_not_change_the_result() {
    let x = riff(3003);
    for rate in [44_100., 48_000., 96_000., 192_000.] {
        let args = [("double", 1.)];
        let mut p = make("guitar", rate, 127, &args);
        p.process_silence(0);
        let y = p.process(&[&x]);
        assert_eq!(y, make("guitar", rate, 1, &args).process(&[&x]));
        p.reset();
        assert_eq!(y, p.process(&[&x]));
    }
}

#[test]
fn the_sound_is_the_same_at_every_sample_rate() {
    for args in [
        [("channel", 1.), ("overdrive", 6.)],
        [("channel", 0.), ("drive", 6.)],
    ] {
        let spectrum = |rate: f64| {
            let n = (rate * 0.6) as usize;
            let y = make("mono", rate, 512, &args)
                .process(&[tone(rate, 200., 0.1, n)])
                .remove(0);
            [1., 2., 3., 5., 8., 13., 20.]
                .map(|k| 20. * level(&y[n - (rate * 0.2) as usize..], rate, 200. * k).log10())
                // What nobody can hear need not agree.
                .map(|db| db.max(-120.))
        };
        let base = spectrum(48_000.);
        for rate in [44_100., 88_200., 96_000., 192_000.] {
            for (k, (a, b)) in base.into_iter().zip(spectrum(rate)).enumerate() {
                assert!((a - b).abs() < 0.5, "{args:?} {rate} partial {k}: {a} {b}");
            }
        }
    }
}

#[test]
fn aliases_stay_far_below_the_notes_own_overtones() {
    // 757 is prime and shares no factor with the rate, so a folded partial
    // never lands on a real one. A second of whole hertz separates them all.
    let (rate, n, hz) = (48_000., 48_000, 757.);
    for args in [
        [("channel", 1.), ("overdrive", 10.)],
        [("channel", 0.), ("extraBoost", 1.)],
    ] {
        let y = make("mono", rate, 512, &args)
            .process(&[tone(rate, hz, 0.3, 2 * n)])
            .remove(0);
        let y = &y[n..];
        let (mut own, mut between) = (0., 0f64);
        for k in 1..=31 {
            own += level(y, rate, hz * f64::from(k)).powi(2);
        }
        // Everything up to twice the circuit's 384 kHz, where it would fold to.
        for k in 32..1040 {
            let f = hz * f64::from(k);
            let folded = (f - rate * (f / rate).round()).abs();
            if folded < 12_000. {
                between += level(y, rate, folded).powi(2);
            }
        }
        let db = 10. * (between / own).log10();
        assert!(db < -50., "{args:?}: {db} dB");
    }
}

#[test]
fn silence_in_is_exact_silence_out_and_notes_die_away() {
    for args in [
        vec![],
        vec![
            ("overdrive", 10.),
            ("volume2", 10.),
            ("feedback", 5.),
            ("depth", 0.),
            ("presence", 10.),
            ("sag", 10.),
        ],
        vec![
            ("channel", 0.),
            ("bright", 1.),
            ("extraBoost", 1.),
            ("drive", 10.),
            ("feedback", -5.),
        ],
    ] {
        assert_eq!(render(&vec![0.; 4800], &args), vec![0.; 4800]);
        let mut burst = tone(48_000., 110., 0.8, 4800);
        burst.resize(96_000, 0.);
        let y = render(&burst, &args);
        assert!(rms(&y[..4800]) > 0.05);
        let tail = rms(&y[86_400..]);
        assert!(tail < 1e-5, "{args:?} {tail}");
    }
}

#[test]
fn extremes_and_broken_input_stay_finite_and_inside_full_scale() {
    let knobs = [
        "drive",
        "overdrive",
        "bass",
        "middle",
        "treble",
        "volume1",
        "volume2",
        "depth",
        "presence",
        "sag",
    ];
    let mut hard: Vec<f32> = (0..12_000)
        .map(|i| if i % 300 < 150 { 1. } else { -1. })
        .collect();
    hard[2000] = f32::NAN;
    hard[2001] = f32::INFINITY;
    hard[4000] = 1e30;
    for rate in [44_100., 192_000.] {
        let mut p = make("mono", rate, 256, &[]);
        for corner in 0..16 {
            let max = corner & 1 == 1;
            for id in knobs {
                p.set_parameter(id, if max { 10. } else { 0. });
            }
            p.set_parameter("feedback", if corner & 2 == 2 { 5. } else { -5. });
            p.set_parameter("channel", f64::from(corner >> 2 & 1));
            p.set_parameter("extraBoost", f64::from(corner >> 3 & 1));
            // On top of Input's own 24 dB.
            p.set_parameter("inputBoost", f64::from(corner >> 1 & 1));
            p.set_parameter("boostLevel", 24.);
            p.set_parameter("boostType", f64::from(corner % 5));
            p.set_parameter("inputEq", f64::from(corner >> 2 & 1));
            p.set_parameter("eqGain", if max { 12. } else { -12. });
            p.set_parameter("eqType", f64::from(corner % 3));
            p.set_parameter("eqQ", 4.);
            p.set_parameter("input", if max { 24. } else { -24. });
            let y = p.process(&[&hard]).remove(0);
            assert!(y.iter().all(|v| v.is_finite() && v.abs() <= 1.));
            if max {
                assert!(rms(&y) > 0.05, "{corner}");
            }
        }
    }
}

#[test]
fn the_loudest_settings_fit_under_full_scale() {
    // Nothing should reach the safety clamp at an Output of 0 dB.
    let x = tone(48_000., 110., 0.8, 24_000);
    for speaker in [0., 1.] {
        for feedback in [-5., 0., 5.] {
            let args = [
                ("overdrive", 10.),
                ("volume2", 10.),
                ("depth", 10.),
                ("presence", 10.),
                ("feedback", feedback),
                ("sag", 0.),
                ("speaker", speaker),
                ("micPosition", 0.),
                ("micDistance", 1.),
            ];
            let y = render(&x, &args);
            let peak = y.iter().fold(0f32, |a, b| a.max(b.abs()));
            assert!((0.2..0.99).contains(&peak), "{speaker} {feedback}: {peak}");
        }
    }
}

#[test]
fn switches_and_knobs_move_without_a_click() {
    // A click is a jump that a held note does not make on its own.
    let jump = |y: &[f32]| y.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0., f32::max);
    for (id, to) in [
        ("channel", 0.),
        ("speaker", 1.),
        ("cab", 0.),
        ("bypass", 1.),
        ("feedback", -5.),
        ("depth", 10.),
        ("sag", 10.),
        ("volume2", 9.),
        ("overdrive", 1.),
        ("thick", 0.),
        ("micDistance", 30.),
    ] {
        let x = tone(48_000., 110., 0.2, 24_000);
        let mut p = make("mono", 48_000., 64, &[]);
        let before = p.process(&[&x]).remove(0);
        p.set_parameter(id, to);
        let during = p.process(&[&x]).remove(0);
        let held = jump(&before[12_000..]).max(jump(&during[12_000..]));
        // The note starts again at zero phase, as it ended.
        assert!(jump(&during) < 1.6 * held, "{id}: {} {held}", jump(&during));
    }
    for (layout, on) in [("mono", 0.), ("guitar", 0.), ("stereo", 0.), ("guitar", 1.)] {
        let x = tone(48_000., 110., 0.2, 24_000);
        let input = vec![&x[..]; 1 + usize::from(layout == "stereo")];
        let mut p = make(layout, 48_000., 64, &[("double", on)]);
        let before = p.process(&input);
        let id = if on == 1. { "spread" } else { "double" };
        p.set_parameter(id, if on == 1. { 20. } else { 1. });
        let during = p.process(&input);
        p.set_parameter("double", 0.);
        let after = p.process(&input);
        for (n, before) in before.iter().enumerate() {
            let held = jump(&before[12_000..]).max(jump(&during[n][12_000..]));
            let most = jump(&during[n]).max(jump(&after[n]));
            assert!(most < 1.6 * held, "{id} {layout} {n}: {most} {held}");
        }
    }
}

#[test]
fn the_input_boost_and_equaliser_move_without_a_click() {
    let jump = |y: &[f32]| y.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0., f32::max);
    // Clean enough for the valves to hide nothing.
    let clean = [("channel", 0.), ("drive", 2.), ("input", -18.), ("cab", 0.)];
    let on = [("inputBoost", 1.), ("inputEq", 1.), ("eqGain", 6.)];
    let x = tone(48_000., 110., 0.2, 24_000);
    for (on, id, to) in [
        (0, "inputBoost", 1.),
        (0, "inputEq", 1.),
        (1, "boostType", 1.),
        (1, "boostType", 4.),
        (1, "boostLevel", 0.),
        (3, "inputEq", 0.),
        (3, "eqType", 1.),
        (3, "eqGain", -12.),
        (3, "eqFreq", 110.),
        (3, "lowCut", 300.),
        (3, "highCut", 1000.),
    ]
    .map(|(n, id, to)| (&on[..n], id, to))
    {
        let mut p = make("mono", 48_000., 64, &[&clean[..], on].concat());
        // There, and back again.
        let from = match id {
            "highCut" => 20_000.,
            "lowCut" => 20.,
            "eqFreq" => 1000.,
            "boostLevel" => 12.,
            "eqGain" => 6.,
            _ => 1. - f64::from(id != "inputEq" || on.is_empty()),
        };
        let mut held = jump(&p.process(&[&x]).remove(0)[12_000..]);
        for to in [to, from] {
            p.set_parameter(id, to);
            let y = p.process(&[&x]).remove(0);
            held = held.max(jump(&y[12_000..]));
            assert!(jump(&y) < 1.6 * held, "{id} {to}: {} {held}", jump(&y));
        }
    }
}

#[test]
fn a_moved_knob_ends_where_it_would_have_started() {
    let x = tone(48_000., 110., 0.2, 48_000);
    for (id, to) in [
        ("treble", 9.),
        ("feedback", 4.),
        ("sag", 9.),
        ("channel", 0.),
        ("speaker", 1.),
        ("thick", 0.),
        ("boostType", 3.),
        ("eqType", 2.),
        ("eqFreq", 300.),
        ("lowCut", 200.),
    ] {
        let on = [("inputBoost", 1.), ("inputEq", 1.), ("eqGain", 6.)];
        let mut p = make("mono", 48_000., 64, &on);
        p.process(&[&x]);
        p.set_parameter(id, to);
        p.process(&[&x]);
        let moved = p.process(&[&x]).remove(0);
        let mut q = make("mono", 48_000., 64, &[&on[..], &[(id, to)]].concat());
        q.process(&[&x]);
        let fresh = q.process(&[&x]).remove(0);
        let gap = differs(&moved[24_000..], &fresh[24_000..]);
        assert!(gap < 0.01, "{id}: {gap}");
    }
}

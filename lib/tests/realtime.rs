//! The audio thread must never wait for an allocator.
use plugin::PluginProcessor;
use soundor::testing::{CountingAllocator, TestProcessor, count_allocations};

#[global_allocator]
static ALLOCATOR: CountingAllocator = CountingAllocator;

#[test]
fn allocation_free_during_processing_automation_and_reset() {
    for (frames, layout) in [
        (1, "stereo"),
        (127, "guitar"),
        (512, "stereo"),
        (4096, "guitar"),
    ] {
        let mut p = TestProcessor::<PluginProcessor>::new()
            .named_layout(layout)
            .block_size(frames)
            .build();
        let input: Vec<_> = (0..4096).map(|i| (i as f32 * 0.04).sin()).collect();
        let input = vec![&input[..]; 1 + usize::from(layout == "stereo")];
        p.process(&input);
        for changes in [
            [("channel", 0.), ("drive", 8.), ("volume1", 7.)],
            [("bright", 1.), ("boost", 1.), ("extraBoost", 1.)],
            [("speaker", 1.), ("micPosition", 9.), ("micDistance", 20.)],
            [("channel", 1.), ("overdrive", 10.), ("volume2", 9.)],
            [("bass", 9.), ("middle", 0.), ("treble", 10.)],
            [("double", 1.), ("spread", 20.), ("sag", 9.)],
            [("inputBoost", 1.), ("boostType", 2.), ("inputEq", 1.)],
            [("eqGain", 9.), ("eqType", 1.), ("lowCut", 90.)],
            [
                ("rightInputBoost", 1.),
                ("rightInputEq", 1.),
                ("rightHighCut", 4000.),
            ],
            [("depth", 10.), ("feedback", 5.), ("presence", 10.)],
            [("gate", -42.), ("input", 12.), ("output", -9.)],
            [("thick", 0.), ("bypass", 1.), ("feedback", -5.)],
            [("double", 0.), ("cab", 0.), ("channel", 0.)],
            [("double", 1.), ("thick", 1.), ("spread", 3.)],
        ] {
            for (id, value) in changes {
                p.set_parameter(id, value);
            }
            p.process(&input);
        }
        assert_eq!(p.allocations(), 0);
        assert_eq!(count_allocations(|| p.reset()).1, 0);
    }
}

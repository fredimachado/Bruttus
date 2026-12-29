//! The second take that Double plays, as in Centish: the same guitar a little
//! later, made before the distortion. Its delay drifts between random targets,
//! without a jump in delay or in pitch where one ends and the next begins.
//! https://www.dsprelated.com/freebooks/pasp/Delay_Line_Interpolation.html
use crate::filters::{Filter, Shape::All, cascade};
use std::ops::RangeInclusive;

/// The Spread the drift was voiced at, in seconds. Its window, its steps and
/// where it starts are fractions of Spread, so any setting sounds as loose.
const VOICED: f64 = 0.013;
const WINDOW: RangeInclusive<f64> = (0.009 / VOICED)..=(0.017 / VOICED);
const START: f64 = 0.0115 / VOICED;
/// The longest Spread, in seconds. The ring holds the far end of its window.
const LONGEST: f64 = 0.020;
/// How fast a new Spread is reached, in seconds of delay per second: moving
/// the knob bends the take's pitch by no more than two percent.
const SLEW: f64 = 0.02;

#[derive(Default)]
pub struct SecondTake {
    ring: Vec<f64>,
    pos: usize,
    rate: f64,
    seed: u32,
    phase: f64,
    step: f64,
    /// Delay as a fraction of Spread, and level.
    from: [f64; 2],
    to: [f64; 2],
    /// Spread in seconds, on its way to the knob's.
    spread: f64,
    /// Turns the phase only, as another pick stroke would.
    dispersion: [Filter; 2],
}

impl SecondTake {
    pub fn prepare(&mut self, rate: f64, spread: f64) {
        self.rate = rate;
        let longest = LONGEST * WINDOW.end() * rate;
        self.ring.resize(longest as usize + 8, 0.);
        self.dispersion =
            [(193., 0.66), (1360., 0.88)].map(|(hz, q)| Filter::new(rate, hz, q, All));
        self.reset(spread);
    }

    pub fn reset(&mut self, spread: f64) {
        self.ring.fill(0.);
        self.pos = 0;
        self.seed = 0xC3A516;
        self.phase = 1.;
        self.to = [START, 1.];
        self.spread = spread.min(LONGEST);
        for f in &mut self.dispersion {
            f.clear();
        }
    }

    /// From 0 to 1, and the same after every reset.
    fn random(&mut self) -> f64 {
        self.seed = self.seed.wrapping_mul(1664525).wrapping_add(1013904223);
        f64::from(self.seed >> 8) / 16777216.
    }

    /// Delay in seconds, and level, on an eased way between two targets.
    fn now(&self) -> [f64; 2] {
        let t = self.phase * self.phase * (3. - 2. * self.phase);
        let [delay, level] = [0, 1].map(|i| self.from[i] + t * (self.to[i] - self.from[i]));
        [delay * self.spread, level]
    }

    pub fn tick(&mut self, x: f64, spread: f64) -> f64 {
        let slew = SLEW / self.rate;
        self.spread += (spread.min(LONGEST) - self.spread).clamp(-slew, slew);
        if self.phase >= 1. {
            self.phase -= 1.;
            self.from = self.to;
            // Turn back at the limits rather than stick to one.
            let amount = (0.00065 + 0.0011 * self.random()) / VOICED;
            let step = if self.random() > 0.5 { amount } else { -amount };
            let next = self.from[0] + step;
            let next = if WINDOW.contains(&next) {
                next
            } else {
                self.from[0] - step
            };
            self.to = [next, 0.89 + 0.22 * self.random()];
            self.step = 1. / (self.rate * (0.38 + 0.21 * self.random()));
        }
        let [delay, level] = self.now();
        self.phase += self.step;
        let delay = delay * self.rate;
        let whole = delay as usize;
        let len = self.ring.len();
        self.ring[self.pos] = x;
        let i = (self.pos + len - whole) % len;
        let j = (i + len - 1) % len;
        self.pos = (self.pos + 1) % len;
        let y = self.ring[i] + (self.ring[j] - self.ring[i]) * delay.fract();
        cascade(&mut self.dispersion, level * y)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f64 = 44_100.;

    #[test]
    fn the_delay_drifts_through_a_window_around_spread() {
        for spread in [0.003, 0.006, 0.020] {
            let mut take = SecondTake::default();
            take.prepare(RATE, spread);
            let (mut low, mut high) = (f64::MAX, 0f64);
            let mut before = START * spread;
            for _ in 0..(12. * RATE) as usize {
                take.tick(0., spread);
                let [delay, _] = take.now();
                // Less than one percent of pitch, so it never sounds bent.
                assert!((delay - before).abs() < 0.01 / RATE);
                before = delay;
                (low, high) = (low.min(delay), high.max(delay));
            }
            let end = |share: &f64| share * spread;
            assert!(low > 0.999 * end(WINDOW.start()) && high < 1.001 * end(WINDOW.end()));
            assert!(high - low > 0.4 * spread, "{spread}: {low} to {high}");
        }
    }

    #[test]
    fn a_new_spread_is_reached_without_a_jump() {
        let mut take = SecondTake::default();
        take.prepare(RATE, 0.003);
        let mut frames = 0;
        while take.spread < 0.020 {
            let before = take.spread;
            take.tick(0., 0.020);
            assert!(take.spread - before <= 1.001 * SLEW / RATE);
            frames += 1;
        }
        assert!((f64::from(frames) / RATE - 0.017 / SLEW).abs() < 0.01);
    }
}

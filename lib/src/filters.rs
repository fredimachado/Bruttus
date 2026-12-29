//! Normalized direct form II transposed biquads. Coefficients from
//! https://www.w3.org/TR/audio-eq-cookbook/ . They keep their state when a
//! control redesigns them.

use std::f64::consts::TAU;

pub enum Shape {
    Low,
    High,
    /// Every frequency as loud as before, turned in phase around this one.
    All,
    Bell(f64),
    HighShelf(f64),
    LowShelf(f64),
}

#[derive(Clone, Copy, Default)]
pub struct Filter {
    b: [f64; 3],
    a: [f64; 2],
    z: [f64; 2],
}

impl Filter {
    pub fn new(rate: f64, hz: f64, q: f64, shape: Shape) -> Self {
        let mut filter = Self::default();
        filter.set(rate, hz, q, shape);
        filter
    }

    pub fn set(&mut self, rate: f64, hz: f64, q: f64, shape: Shape) {
        let (s, c) = (TAU * (hz / rate).min(0.46)).sin_cos();
        let k = s / (2. * q);
        let m = -2. * c;
        let (b, a) = match shape {
            Shape::Low => (
                [(1. - c) * 0.5, 1. - c, (1. - c) * 0.5],
                [1. + k, m, 1. - k],
            ),
            Shape::High => (
                [(1. + c) * 0.5, -1. - c, (1. + c) * 0.5],
                [1. + k, m, 1. - k],
            ),
            Shape::All => ([1. - k, m, 1. + k], [1. + k, m, 1. - k]),
            Shape::Bell(db) => {
                let g = 10f64.powf(db / 40.);
                ([1. + k * g, m, 1. - k * g], [1. + k / g, m, 1. - k / g])
            }
            Shape::HighShelf(db) => {
                let g = 10f64.powf(db / 40.);
                let (p, n, r) = (g + 1., g - 1., 2. * g.sqrt() * k);
                (
                    [
                        g * (p + n * c + r),
                        -2. * g * (n + p * c),
                        g * (p + n * c - r),
                    ],
                    [p - n * c + r, 2. * (n - p * c), p - n * c - r],
                )
            }
            Shape::LowShelf(db) => {
                let g = 10f64.powf(db / 40.);
                let (p, n, r) = (g + 1., g - 1., 2. * g.sqrt() * k);
                (
                    [
                        g * (p - n * c + r),
                        2. * g * (n - p * c),
                        g * (p - n * c - r),
                    ],
                    [p + n * c + r, -2. * (n + p * c), p + n * c - r],
                )
            }
        };
        self.b = b.map(|v| v / a[0]);
        self.a = [a[1] / a[0], a[2] / a[0]];
    }

    #[inline]
    pub fn tick(&mut self, x: f64) -> f64 {
        let y = self.b[0] * x + self.z[0];
        self.z[0] = self.b[1] * x - self.a[0] * y + self.z[1];
        self.z[1] = self.b[2] * x - self.a[1] * y;
        if y.abs() < 1e-20 && self.z[0].abs() < 1e-20 {
            self.clear();
        }
        y
    }
    pub fn clear(&mut self) {
        self.z = [0.; 2];
    }
}

/// `(s + zero) / (s + pole)`, both in radians per second, bilinear.
#[derive(Clone, Copy, Default)]
pub struct FirstOrder {
    b: [f64; 2],
    a: f64,
    z: f64,
}
impl FirstOrder {
    pub fn clear(&mut self) {
        self.z = 0.;
    }
    pub fn set(&mut self, rate: f64, zero: f64, pole: f64) {
        let k = 2. * rate;
        let scale = 1. / (k + pole);
        self.b = [(k + zero) * scale, (zero - k) * scale];
        self.a = (pole - k) * scale;
    }
    #[inline]
    pub fn tick(&mut self, x: f64) -> f64 {
        let y = self.b[0] * x + self.z;
        self.z = self.b[1] * x - self.a * y;
        if self.z.abs() < 1e-20 {
            self.z = 0.;
        }
        y
    }
}

#[inline]
pub fn cascade(filters: &mut [Filter], x: f64) -> f64 {
    filters.iter_mut().fold(x, |x, f| f.tick(x))
}

pub fn approach(rate: f32, seconds: f32) -> f32 {
    -(-1. / (rate * seconds)).exp_m1()
}

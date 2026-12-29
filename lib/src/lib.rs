//! The plugin's Rust entry point.
mod cabinet;
mod controller;
mod convolver;
#[cfg(not(target_arch = "wasm32"))]
mod dialog;
mod double;
mod filters;
mod front;
mod gate;
mod ir;
mod ir_level;
mod network;
mod power;
mod preamp;
mod processor;
mod response;
mod speaker;
mod triode;

pub use controller::PluginController;
// For tests/ir.rs.
#[doc(hidden)]
pub use ir::{Capture, Ir};
#[doc(hidden)]
pub use ir_level::{BUILT_IN, match_trim};
pub use processor::PluginProcessor;

soundor::export!(PluginProcessor, PluginController);

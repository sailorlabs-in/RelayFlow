//! Geometry for the RelayLoader (apps/chat-web/src/components/loaders/
//! RelayLoader.tsx). The web traces the chat-bubble outline with
//! `pathLength=100`, `stroke-dasharray="24 76"` and a dash offset that runs
//! 0 -> -100. Slint paths have no dash array, so this builds the visible 24%
//! of the outline as its own path, for any point of that cycle.

use std::f32::consts::PI;
use std::fmt::Write;
use std::sync::OnceLock;

use slint::ComponentHandle;

use crate::{AppWindow, LoaderPaths};

/// Share of the outline the streak covers (dasharray 24 of 100).
const DASH: f32 = 0.24;

enum Segment {
    /// A straight run to this point (from where the previous segment ended).
    LineTo((f32, f32)),
    /// Centre, radius, start and end angle in degrees (y down, clockwise).
    Arc((f32, f32), f32, f32, f32),
}

/// The bubble from RelayLoader.tsx, in its 48x48 viewBox:
/// M17 9h14a9 9 0 0 1 9 9v6a9 9 0 0 1-9 9H21l-7 6.5V32.6A9 9 0 0 1 8 24
/// v-6a9 9 0 0 1 9-9z
fn bubble() -> Vec<Segment> {
    // The tail arc (14,32.6) -> (8,24), r 9, sweep 1, resolves to this centre.
    let tail_centre = (17.0, 24.108);
    let tail_start = (32.6f32 - tail_centre.1).atan2(14.0 - tail_centre.0).to_degrees();
    // atan2 gives about -179.3 here; sweep 1 runs clockwise, so unwrap it.
    let mut tail_end = (24.0f32 - tail_centre.1).atan2(8.0 - tail_centre.0).to_degrees();
    if tail_end < tail_start {
        tail_end += 360.0;
    }
    vec![
        Segment::LineTo((31.0, 9.0)),
        Segment::Arc((31.0, 18.0), 9.0, -90.0, 0.0),
        Segment::LineTo((40.0, 24.0)),
        Segment::Arc((31.0, 24.0), 9.0, 0.0, 90.0),
        Segment::LineTo((21.0, 33.0)),
        Segment::LineTo((14.0, 39.5)),
        Segment::LineTo((14.0, 32.6)),
        Segment::Arc(tail_centre, 9.0, tail_start, tail_end),
        Segment::LineTo((8.0, 18.0)),
        Segment::Arc((17.0, 18.0), 9.0, 180.0, 270.0),
    ]
}

/// The outline as a closed polyline with cumulative lengths (0..=total).
struct Outline {
    points: Vec<(f32, f32)>,
    lengths: Vec<f32>,
}

fn outline() -> &'static Outline {
    static OUTLINE: OnceLock<Outline> = OnceLock::new();
    OUTLINE.get_or_init(|| {
        let mut points = vec![(17.0, 9.0)];
        for segment in bubble() {
            match segment {
                Segment::LineTo(to) => points.push(to),
                Segment::Arc((cx, cy), r, from, to) => {
                    let steps = ((to - from).abs() / 3.0).ceil() as usize;
                    for i in 1..=steps {
                        let a = (from + (to - from) * i as f32 / steps as f32) * PI / 180.0;
                        points.push((cx + r * a.cos(), cy + r * a.sin()));
                    }
                }
            }
        }
        let mut lengths = vec![0.0];
        for pair in points.windows(2) {
            let (a, b) = (pair[0], pair[1]);
            let last = *lengths.last().unwrap_or(&0.0);
            lengths.push(last + (b.0 - a.0).hypot(b.1 - a.1));
        }
        Outline { points, lengths }
    })
}

impl Outline {
    fn total(&self) -> f32 {
        *self.lengths.last().unwrap_or(&1.0)
    }

    /// The point at distance `d` along the outline (wraps around).
    fn point_at(&self, d: f32) -> (f32, f32) {
        let total = self.total();
        let d = d.rem_euclid(total);
        let i = self.lengths.partition_point(|&l| l <= d).clamp(1, self.points.len() - 1);
        let (l0, l1) = (self.lengths[i - 1], self.lengths[i]);
        let t = if l1 > l0 { (d - l0) / (l1 - l0) } else { 0.0 };
        let (a, b) = (self.points[i - 1], self.points[i]);
        (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
    }

    /// Path commands for the dash that starts at `progress` (0..1) of the outline.
    fn dash(&self, progress: f32) -> String {
        let total = self.total();
        let start = progress.rem_euclid(1.0) * total;
        let end = start + DASH * total;
        let mut out = String::with_capacity(512);
        let (x, y) = self.point_at(start);
        let _ = write!(out, "M {x:.2} {y:.2}");
        // Every polyline vertex inside the dash, across the wrap at the start.
        for lap in [0.0, total] {
            for (p, &l) in self.points.iter().zip(&self.lengths) {
                let l = l + lap;
                if l > start && l < end {
                    let _ = write!(out, " L {:.2} {:.2}", p.0, p.1);
                }
            }
        }
        let (x, y) = self.point_at(end);
        let _ = write!(out, " L {x:.2} {y:.2}");
        out
    }
}

pub fn bind(ui: &AppWindow) {
    ui.global::<LoaderPaths>()
        .on_trace(|progress| outline().dash(progress).into());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outline_closes_on_its_start() {
        let o = outline();
        let (first, last) = (o.points[0], *o.points.last().unwrap());
        assert!((first.0 - last.0).abs() < 0.01 && (first.1 - last.1).abs() < 0.01);
    }

    #[test]
    fn tail_arc_ends_where_the_path_says() {
        let o = outline();
        assert!(o.points.iter().any(|p| (p.0 - 8.0).abs() < 0.05 && (p.1 - 24.0).abs() < 0.05));
    }

    #[test]
    fn dash_covers_a_quarter_and_wraps() {
        let o = outline();
        let d = o.dash(0.9);
        assert!(d.starts_with("M "));
        assert!(d.matches(" L ").count() > 2);
    }
}

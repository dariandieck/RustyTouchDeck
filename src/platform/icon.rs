//! Tray icon generated at runtime (no resource file, no build tool needed):
//! blue rounded square with 2x2 tiles.

use windows::Win32::UI::WindowsAndMessaging::{CreateIconFromResourceEx, HICON, IMAGE_FLAGS};

const SIZE: i32 = 32;

/// Signed distance to a rounded rectangle (negative = inside).
fn rounded_rect(x: f32, y: f32, cx: f32, cy: f32, half: f32, radius: f32) -> f32 {
    let qx = (x - cx).abs() - (half - radius);
    let qy = (y - cy).abs() - (half - radius);
    let outside = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
    outside + qx.max(qy).min(0.0) - radius
}

fn coverage(d: f32) -> f32 {
    (0.5 - d).clamp(0.0, 1.0)
}

pub fn create() -> Option<HICON> {
    let n = SIZE as usize;
    // Icon resource format: BITMAPINFOHEADER, BGRA pixels (bottom-up), AND mask.
    let mask_row = n.div_ceil(32) * 4;
    let mut data = Vec::with_capacity(40 + n * n * 4 + mask_row * n);
    let header: [i32; 10] = [40, SIZE, SIZE * 2, 1 | (32 << 16), 0, (n * n * 4) as i32, 0, 0, 0, 0];
    for v in header {
        data.extend_from_slice(&v.to_le_bytes());
    }

    let c = SIZE as f32 / 2.0;
    let tile_centers = [(10.5, 10.5), (21.5, 10.5), (10.5, 21.5), (21.5, 21.5)];
    for row in (0..n).rev() {
        for col in 0..n {
            let (x, y) = (col as f32 + 0.5, row as f32 + 0.5);
            let bg = coverage(rounded_rect(x, y, c, c, 15.5, 7.0));
            let tile = tile_centers
                .iter()
                .map(|(tx, ty)| coverage(rounded_rect(x, y, *tx, *ty, 4.5, 1.8)))
                .fold(0.0f32, f32::max);
            // Gradient from top (light) to bottom (darker).
            let t = y / SIZE as f32;
            let (br, bgc, bb) = (26.0 - 10.0 * t, 159.0 - 40.0 * t, 255.0 - 30.0 * t);
            let mix = |base: f32| base + (255.0 - base) * tile;
            data.extend_from_slice(&[mix(bb) as u8, mix(bgc) as u8, mix(br) as u8, (bg * 255.0) as u8]);
        }
    }
    data.resize(data.len() + mask_row * n, 0);

    unsafe { CreateIconFromResourceEx(&data, true, 0x0003_0000, SIZE, SIZE, IMAGE_FLAGS(0)).ok() }
}

//! The built UI (`ui/dist`) is embedded into the .exe at compile time.

use include_dir::{Dir, include_dir};

use super::Reply;

static DIST: Dir = include_dir!("$CARGO_MANIFEST_DIR/ui/dist");

pub fn serve(path: &str) -> Reply {
    let rel = path.trim_start_matches('/');
    let rel = if rel.is_empty() { "index.html" } else { rel };
    let Some(file) = DIST.get_file(rel) else {
        return Reply::json(404, serde_json::json!({ "error": "Not found" }));
    };
    // Vite assets have hashes in their names and may be cached permanently.
    let cache = if rel.starts_with("assets/") { "public, max-age=31536000, immutable" } else { "no-cache" };
    Reply::bytes(file.contents().to_vec(), content_type(rel)).header("Cache-Control", cache)
}

fn content_type(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "ico" => "image/x-icon",
        "json" | "webmanifest" => "application/manifest+json",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

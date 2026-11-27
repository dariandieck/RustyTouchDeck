// The UI is embedded via include_dir!. If ui/dist is missing (UI not built yet),
// a placeholder is created so `cargo build` still works.
use std::path::Path;

fn main() {
    let dist = Path::new("ui/dist");
    if !dist.join("index.html").exists() {
        std::fs::create_dir_all(dist).unwrap();
        std::fs::write(
            dist.join("index.html"),
            "<!doctype html><meta charset=utf-8><title>RustyTouchDeck</title>\
             <p style=\"font-family:sans-serif\">UI not built. Run <code>npm run build</code> \
             in the <code>ui</code> folder and rebuild the server.</p>",
        )
        .unwrap();
    }
    println!("cargo:rerun-if-changed=ui/dist");
}

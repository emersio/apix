fn main() {
    // tauri.conf.json takes the version from package.json, which
    // tauri-build doesn't watch; without this a bump keeps the old one.
    println!("cargo:rerun-if-changed=../package.json");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        link_clang_runtime();
    }
    tauri_build::build()
}

fn link_clang_runtime() {
    let clang = std::process::Command::new("clang")
        .arg("--print-runtime-dir")
        .output()
        .expect("clang runs");
    let dir = String::from_utf8(clang.stdout).expect("clang names its runtime folder");
    println!("cargo:rustc-link-search=native={}", dir.trim());
    println!("cargo:rustc-link-lib=clang_rt.osx");
}

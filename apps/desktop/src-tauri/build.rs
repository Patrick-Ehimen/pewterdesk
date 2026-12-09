fn main() {
    // generate_context! embeds the icons at compile time, but tauri-build
    // doesn't tell cargo to watch them - without this, `make icons` has no
    // effect until something else forces a rebuild.
    println!("cargo:rerun-if-changed=icons");
    // The cloud project (`src/cloud.rs`) is fixed at build time.
    println!("cargo:rerun-if-env-changed=PEWTERDESK_CLOUD_URL");
    println!("cargo:rerun-if-env-changed=PEWTERDESK_CLOUD_KEY");
    // The lite edition (`src/lib/edition.ts` in the page) is built without
    // the features it locks: `#[cfg(not(lite))]` leaves their code out.
    println!("cargo:rerun-if-env-changed=VITE_PEWTERDESK_EDITION");
    println!("cargo::rustc-check-cfg=cfg(lite)");
    if std::env::var("VITE_PEWTERDESK_EDITION").as_deref() == Ok("lite") {
        println!("cargo:rustc-cfg=lite");
    }
    tauri_build::build()
}

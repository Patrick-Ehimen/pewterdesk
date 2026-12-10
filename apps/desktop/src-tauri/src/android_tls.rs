//! TLS on Android: where the venue and data clients find the certificates
//! they trust. Nothing here changes which hosts are reached or what is sent.
//!
//! - reqwest checks certificates with Android's own verifier
//!   (rustls-platform-verifier), which calls into the JVM and has to be handed
//!   the app's context once before the first request. Its Kotlin half is
//!   added to the APK by `gen/android/app/build.gradle.kts`.
//! - The websocket clients (tokio-tungstenite with native roots) read root
//!   certificates from files, and find none in Android's places by
//!   themselves: `SSL_CERT_DIR` points them at the system's store (the
//!   Conscrypt module's on Android 14 and later, and the older one), the
//!   same certificates the system trusts.

/// The system's root certificates: Android 14 and later, then before.
const CERT_DIRS: &str = "/apex/com.android.conscrypt/cacerts:/system/etc/security/cacerts";

/// Before anything connects: called first thing in `run`.
pub fn init() {
    // Before any other thread is started, so nothing reads the environment
    // while it changes. One the launch set already is kept.
    if std::env::var_os("SSL_CERT_DIR").is_none() {
        std::env::set_var("SSL_CERT_DIR", CERT_DIRS);
    }
    // Tauri has set up ndk-context with the process's JVM and the app's
    // context by the time `run` is called.
    let android = ndk_context::android_context();
    // SAFETY: the JVM pointer ndk-context holds is the process's own, valid
    // for its lifetime.
    let vm = unsafe { jni::JavaVM::from_raw(android.vm().cast()) };
    let result = vm.attach_current_thread(|env| -> Result<(), jni::errors::Error> {
        // SAFETY: ndk-context's context is a global reference to the app's
        // Context, valid for the process's lifetime; the verifier takes a
        // global reference of its own to it.
        let context = unsafe { jni::objects::JObject::from_raw(env, android.context().cast()) };
        rustls_platform_verifier::android::init_with_env(env, context)
    });
    // Without it every HTTPS request fails its certificate check, closed:
    // nothing is sent unverified.
    if result.is_err() {
        eprintln!("android: the certificate verifier couldn't be set up");
    }
}

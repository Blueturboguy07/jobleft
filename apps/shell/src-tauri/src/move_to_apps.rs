//! macOS: jobleft offers to move itself to the Applications folder when it runs from another folder (Downloads, the
//! dmg, the Desktop). Outside Applications the updater often cannot replace the app: macOS runs a downloaded app that
//! a person did not move with Finder from a random read-only copy (App Translocation), and an update then failed with
//! "Read-only file system (os error 30)" (blind test, Dec 12 2026). Owner decision of Dec 12 (same rule as cue).
//!
//! - Once per start, after the window opens: "Move to Applications" / "Not now".
//! - The update question (when the update cannot install from here) and a failed update say the same thing in plain
//!   words (updates.rs). The move button shows at most once per start: if the person said "Not now" already, they
//!   only say to drag jobleft to Applications in Finder.
//! - The move: the app (its original place, when macOS runs a translocated copy) is copied with ditto to
//!   /Applications (~/Applications when this user cannot write /Applications); a jobleft that is there already is
//!   replaced. The quarantine flag of the new copy is removed: the person opened this app already (Gatekeeper checked
//!   it then), and with the flag macOS runs the new copy from a read-only place again. Then the local service stops,
//!   jobleft quits, the old copy is deleted (not from a dmg or another read-only place), and jobleft opens from
//!   Applications. The sign-in and the data are in the data folder (~/Library/Application Support/jobleft and
//!   publik's folder), not in the app, so they stay.
//! - Not shown with JOBLEFT_NO_MOVE_PROMPT=1, in the update self-test or in the app self-test (they return before).

use tauri::AppHandle;

/// The app's own step before it quits for the move (jobleft: stop the local service).
pub type Stop = fn(&AppHandle);

const OFF_ENV: &str = "JOBLEFT_NO_MOVE_PROMPT";

/// Where the app runs, as the person sees it, and what the move does.
#[derive(Debug, Clone, PartialEq)]
pub struct Plan {
    /// The place the person put the app (for a translocated copy: its original place).
    pub original: std::path::PathBuf,
    /// The new place: <Applications>/<name>.app.
    pub dest: std::path::PathBuf,
    /// True when macOS runs a read-only copy (App Translocation).
    pub translocated: bool,
    /// True when another copy is at `dest` already (it is replaced).
    pub replaces: bool,
}

/// True when `path` is inside one of the Applications folders.
pub fn in_applications(path: &std::path::Path, home: Option<&std::path::Path>) -> bool {
    path.starts_with("/Applications") || home.is_some_and(|h| path.starts_with(h.join("Applications")))
}

/// The folder of the app in a person's words: "your Downloads folder", "the disk image (dmg)", or the path.
pub fn folder_words(original: &std::path::Path, home: Option<&std::path::Path>) -> String {
    let dir = original.parent().unwrap_or(original);
    if dir.starts_with("/Volumes") {
        return "the disk image (dmg) or another disk".into();
    }
    if let Some(h) = home {
        for (name, words) in [("Downloads", "your Downloads folder"), ("Desktop", "your Desktop"), ("Documents", "your Documents folder")] {
            if dir == h.join(name) {
                return words.into();
            }
        }
        if let Ok(rest) = dir.strip_prefix(h) {
            return format!("~/{}", rest.display());
        }
    }
    dir.display().to_string()
}

/// True when an update error comes from a read-only place (App Translocation, a dmg).
pub fn is_read_only_error(error: &str) -> bool {
    let e = error.to_ascii_lowercase();
    e.contains("read-only file system") || e.contains("os error 30")
}

/// The question at start.
pub fn start_message(plan: &Plan, home: Option<&std::path::Path>) -> String {
    let mut m = if in_applications(&plan.original, home) {
        // Translocated, though the person put it in Applications (a copy made without Finder).
        "macOS runs jobleft from a temporary read-only copy, so jobleft cannot update itself.\n\n\
         Start jobleft again from the Applications folder?"
            .to_string()
    } else {
        format!(
            "jobleft runs from {}, not from the Applications folder. From there it cannot always update itself.\n\n\
             Move jobleft to Applications?",
            folder_words(&plan.original, home)
        )
    };
    m.push_str(" jobleft starts again from there. Your sign-in and your data stay as they are.");
    if plan.replaces {
        m.push_str("\n\nThe jobleft that is in Applications now is replaced by this one.");
    }
    m
}

/// The update question when the update cannot be installed from where the app runs.
pub fn update_ready_message(version: &str) -> String {
    format!(
        "jobleft {version} is ready. jobleft can install it only from the Applications folder.\n\n\
         Move jobleft to Applications? jobleft starts again from there and then offers the update again. Your \
         sign-in and your data stay as they are."
    )
}

/// The update question when the move was offered already this start: plain words, no button.
pub fn update_ready_plain(version: &str) -> String {
    format!(
        "jobleft {version} is ready. jobleft can install it only from the Applications folder.\n\n\
         Drag jobleft to the Applications folder in Finder, then open it from there."
    )
}

/// After a failed update when the move was offered already this start.
pub fn update_failed_plain() -> String {
    "jobleft could not install the update, because it does not run from the Applications folder.\n\n\
     Drag jobleft to the Applications folder in Finder, then open it from there."
        .into()
}

/// After a failed update, in place of the raw error.
pub fn update_failed_message() -> String {
    "jobleft could not install the update, because it does not run from the Applications folder.\n\n\
     Move jobleft to Applications? jobleft starts again from there and then offers the update again. Your sign-in \
     and your data stay as they are."
        .into()
}

fn off() -> bool {
    std::env::var(OFF_ENV).is_ok_and(|v| !v.trim().is_empty() && v.trim() != "0")
}

#[cfg(target_os = "macos")]
mod mac {
    use super::Plan;
    use std::ffi::{c_void, CString};
    use std::os::raw::{c_char, c_int};
    use std::os::unix::ffi::OsStrExt;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};

    type CFURLRef = *const c_void;
    type CFErrorRef = *mut c_void;

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFURLCreateFromFileSystemRepresentation(alloc: *const c_void, buf: *const u8, len: isize, is_dir: u8) -> CFURLRef;
        fn CFURLGetFileSystemRepresentation(url: CFURLRef, resolve: u8, buf: *mut u8, max: isize) -> u8;
        fn CFRelease(cf: *const c_void);
    }

    extern "C" {
        fn access(path: *const c_char, mode: c_int) -> c_int;
    }

    pub fn writable(p: &Path) -> bool {
        const W_OK: c_int = 2;
        CString::new(p.as_os_str().as_bytes()).is_ok_and(|c| unsafe { access(c.as_ptr(), W_OK) } == 0)
    }

    pub fn home() -> Option<PathBuf> {
        std::env::var_os("HOME").map(PathBuf::from).filter(|h| h.is_absolute())
    }

    /// .../jobleft.app/Contents/MacOS/<binary> -> .../jobleft.app
    pub fn running_bundle() -> Option<PathBuf> {
        let exe = std::env::current_exe().ok()?;
        let b = exe.ancestors().nth(3)?;
        b.extension().is_some_and(|e| e == "app").then(|| b.to_path_buf())
    }

    /// Security.framework's SecTranslocate functions (macOS 10.12 and later), looked up at run time.
    fn translocate_fns() -> Option<(
        extern "C" fn(CFURLRef, *mut bool, *mut CFErrorRef) -> u8,
        extern "C" fn(CFURLRef, *mut CFErrorRef) -> CFURLRef,
    )> {
        unsafe {
            let lib = libc::dlopen(c"/System/Library/Frameworks/Security.framework/Security".as_ptr(), libc::RTLD_LAZY);
            if lib.is_null() {
                return None;
            }
            let is = libc::dlsym(lib, c"SecTranslocateIsTranslocatedURL".as_ptr());
            let orig = libc::dlsym(lib, c"SecTranslocateCreateOriginalPathForURL".as_ptr());
            if is.is_null() || orig.is_null() {
                return None;
            }
            Some((std::mem::transmute(is), std::mem::transmute(orig)))
        }
    }

    /// For a translocated bundle: the place the person put it. None when the bundle is not translocated.
    pub fn translocation_original(bundle: &Path) -> Option<PathBuf> {
        let (is_translocated, original_of) = translocate_fns()?;
        let bytes = bundle.as_os_str().as_bytes();
        unsafe {
            let url = CFURLCreateFromFileSystemRepresentation(std::ptr::null(), bytes.as_ptr(), bytes.len() as isize, 1);
            if url.is_null() {
                return None;
            }
            let mut translocated = false;
            let ok = is_translocated(url, &mut translocated, std::ptr::null_mut());
            let mut out = None;
            if ok != 0 && translocated {
                let orig = original_of(url, std::ptr::null_mut());
                if !orig.is_null() {
                    let mut buf = vec![0u8; 4096];
                    if CFURLGetFileSystemRepresentation(orig, 1, buf.as_mut_ptr(), buf.len() as isize) != 0 {
                        let end = buf.iter().position(|b| *b == 0).unwrap_or(buf.len());
                        out = Some(PathBuf::from(std::ffi::OsStr::from_bytes(&buf[..end])));
                    }
                    CFRelease(orig);
                }
            }
            CFRelease(url);
            out
        }
    }

    pub fn plan() -> Option<Plan> {
        let bundle = running_bundle()?;
        let home = home();
        let original = translocation_original(&bundle);
        let translocated = original.is_some();
        let original = original.unwrap_or(bundle);
        if !translocated && super::in_applications(&original, home.as_deref()) {
            return None;
        }
        let name = original.file_name()?.to_owned();
        let dest = if translocated && super::in_applications(&original, home.as_deref()) {
            original.clone()
        } else if writable(Path::new("/Applications")) {
            Path::new("/Applications").join(&name)
        } else {
            home?.join("Applications").join(&name)
        };
        let replaces = dest != original && dest.exists();
        Some(Plan { original, dest, translocated, replaces })
    }

    fn bundle_id(app: &Path) -> Option<String> {
        let out = Command::new("/usr/libexec/PlistBuddy")
            .arg("-c")
            .arg("Print :CFBundleIdentifier")
            .arg(app.join("Contents/Info.plist"))
            .stderr(Stdio::null())
            .output()
            .ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    fn has_quarantine(p: &Path) -> bool {
        Command::new("/usr/bin/xattr").arg("-p").arg("com.apple.quarantine").arg(p).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success())
    }

    /// Puts the app at plan.dest without quarantine. The running app is not touched; the old copy is deleted later
    /// (after jobleft quits). Returns the old copy to delete, if any.
    pub fn place(plan: &Plan, my_id: &str) -> Result<Option<PathBuf>, String> {
        if plan.dest != plan.original {
            let parent = plan.dest.parent().ok_or("no Applications folder")?;
            std::fs::create_dir_all(parent).map_err(|e| format!("{}: {e}", parent.display()))?;
            if plan.dest.exists() {
                match bundle_id(&plan.dest) {
                    Some(id) if id == my_id => {}
                    _ => return Err(format!("{} is another app", plan.dest.display())),
                }
            }
            // Copy next to the target first, then swap: a failed copy never leaves half an app in Applications.
            let tmp = parent.join(format!(".{}.moving", plan.dest.file_name().unwrap_or_default().to_string_lossy()));
            let _ = std::fs::remove_dir_all(&tmp);
            let st = Command::new("/usr/bin/ditto").arg(&plan.original).arg(&tmp).stdout(Stdio::null()).status().map_err(|e| e.to_string())?;
            if !st.success() || !tmp.join("Contents/Info.plist").exists() {
                let _ = std::fs::remove_dir_all(&tmp);
                return Err("the copy to Applications failed".into());
            }
            if plan.dest.exists() {
                std::fs::remove_dir_all(&plan.dest).map_err(|e| format!("{}: {e}", plan.dest.display()))?;
            }
            std::fs::rename(&tmp, &plan.dest).map_err(|e| format!("{}: {e}", plan.dest.display()))?;
        }
        let _ = Command::new("/usr/bin/xattr").arg("-dr").arg("com.apple.quarantine").arg(&plan.dest).stdout(Stdio::null()).stderr(Stdio::null()).status();
        if has_quarantine(&plan.dest) {
            return Err(format!("the quarantine flag of {} stayed", plan.dest.display()));
        }
        // The old copy goes only from a place this user can write (not from a dmg), and never the new copy.
        let removable = plan.dest != plan.original
            && !plan.original.starts_with("/Volumes")
            && plan.original.parent().is_some_and(writable)
            && bundle_id(&plan.original).as_deref() == Some(my_id);
        Ok(removable.then(|| plan.original.clone()))
    }

    /// After this process ends: delete the old copy (if any), then open the app from its new place.
    pub fn reopen_after_exit(dest: &Path, delete: Option<&Path>) -> Result<(), String> {
        let script = format!(
            "while kill -0 {} 2>/dev/null; do sleep 0.2; done; if [ -n \"$1\" ]; then rm -rf \"$1\"; fi; exec /usr/bin/open \"$0\"",
            std::process::id()
        );
        Command::new("/bin/sh")
            .arg("-c")
            .arg(script)
            .arg(dest)
            .arg(delete.map(|p| p.as_os_str().to_owned()).unwrap_or_default())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

/// What a move would do now; None when jobleft runs from Applications (or off macOS).
pub fn plan() -> Option<Plan> {
    #[cfg(target_os = "macos")]
    {
        mac::plan()
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// True when jobleft should move to Applications before an update can install.
pub fn needed() -> bool {
    plan().is_some()
}

/// Set when the move was offered in this start (by the start question or an update question).
static OFFERED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Set while the move question (or the message after a failed move) is on the screen.
static OPEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Runs `then` when no move question is on the screen: at once, or on another thread after "Not now" (or after the
/// message of a failed move). After the move jobleft quits, so `then` does not run. The update message uses this, so
/// that it comes after the move question and not on top of it.
pub fn after_question(then: impl FnOnce() + Send + 'static) {
    use std::sync::atomic::Ordering::SeqCst;
    if !OPEN.load(SeqCst) {
        then();
        return;
    }
    std::thread::spawn(move || {
        while OPEN.load(SeqCst) {
            std::thread::sleep(std::time::Duration::from_millis(300));
        }
        then();
    });
}

/// The question at start. Call after the window opens.
pub fn offer_at_start(app: &AppHandle, stop: Stop) {
    let Some(plan) = plan() else { return };
    #[cfg(target_os = "macos")]
    let home = mac::home();
    #[cfg(not(target_os = "macos"))]
    let home: Option<std::path::PathBuf> = None;
    eprintln!("move: jobleft runs from {} (translocated: {}); asking", plan.original.display(), plan.translocated);
    let yes = if in_applications(&plan.original, home.as_deref()) { "Start Again" } else { "Move to Applications" };
    offer(app, start_message(&plan, home.as_deref()), yes, stop);
}

/// Shows `message` with "<yes>" / "Not now"; the yes moves jobleft and starts it again from Applications. At most
/// once per start: returns false (and shows nothing) when the move was offered already, or with JOBLEFT_NO_MOVE_PROMPT.
pub fn offer(app: &AppHandle, message: String, yes: &str, stop: Stop) -> bool {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    if off() || OFFERED.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return false;
    }
    let handle = app.clone();
    OPEN.store(true, std::sync::atomic::Ordering::SeqCst);
    app.dialog()
        .message(message)
        .title("jobleft")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(yes.into(), "Not now".into()))
        .show(move |go| {
            if !go {
                eprintln!("move: not now");
                OPEN.store(false, std::sync::atomic::Ordering::SeqCst);
                return;
            }
            if let Err(e) = move_and_restart(&handle, stop) {
                eprintln!("move: {e}");
                handle
                    .dialog()
                    .message(format!(
                        "jobleft could not move itself to Applications ({e}).\n\nDrag jobleft to the Applications folder \
                         in Finder, then open it from there."
                    ))
                    .title("jobleft")
                    .kind(MessageDialogKind::Error)
                    .show(|_| OPEN.store(false, std::sync::atomic::Ordering::SeqCst));
            }
        });
    true
}

/// Copies jobleft to Applications, stops the local service, quits, and opens the new copy. Returns only on an error
/// (the running app is then unchanged and keeps running).
fn move_and_restart(app: &AppHandle, stop: Stop) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let plan = mac::plan().ok_or("jobleft is in Applications already")?;
        let delete = mac::place(&plan, &app.config().identifier)?;
        eprintln!("move: {} is in place; starting again from there", plan.dest.display());
        mac::reopen_after_exit(&plan.dest, delete.as_deref())?;
        stop(app);
        app.exit(0);
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, stop);
        Err("only on macOS".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::{Path, PathBuf};

    fn plan(original: &str, dest: &str, translocated: bool, replaces: bool) -> Plan {
        Plan { original: PathBuf::from(original), dest: PathBuf::from(dest), translocated, replaces }
    }

    #[test]
    fn applications_folders() {
        let home = Path::new("/Users/ana");
        assert!(in_applications(Path::new("/Applications/jobleft.app"), Some(home)));
        assert!(in_applications(Path::new("/Applications/Tools/jobleft.app"), Some(home)));
        assert!(in_applications(Path::new("/Users/ana/Applications/jobleft.app"), Some(home)));
        assert!(!in_applications(Path::new("/Users/ana/Downloads/jobleft.app"), Some(home)));
        assert!(!in_applications(Path::new("/Volumes/jobleft/jobleft.app"), Some(home)));
        // A folder whose name only starts with "Applications" is not one.
        assert!(!in_applications(Path::new("/Applications Old/jobleft.app"), Some(home)));
    }

    #[test]
    fn the_folder_in_a_persons_words() {
        let home = Path::new("/Users/ana");
        assert_eq!(folder_words(Path::new("/Users/ana/Downloads/jobleft.app"), Some(home)), "your Downloads folder");
        assert_eq!(folder_words(Path::new("/Users/ana/Desktop/jobleft.app"), Some(home)), "your Desktop");
        assert_eq!(folder_words(Path::new("/Volumes/jobleft/jobleft.app"), Some(home)), "the disk image (dmg) or another disk");
        assert_eq!(folder_words(Path::new("/Users/ana/Apps/x/jobleft.app"), Some(home)), "~/Apps/x");
        assert_eq!(folder_words(Path::new("/opt/jobleft.app"), Some(home)), "/opt");
    }

    #[test]
    fn a_read_only_error_is_recognised() {
        assert!(is_read_only_error(
            "Read-only file system (os error 30) at path \"/private/var/folders/jn/x/T/AppTranslocation/2824B570/d/tauri_current_appINzHtM\""
        ));
        assert!(is_read_only_error("os error 30"));
        assert!(!is_read_only_error("error sending request for url (https://publikhq.com/api/updates/jobleft/latest.json)"));
        assert!(!is_read_only_error("Permission denied (os error 13)"));
    }

    #[test]
    fn the_messages_are_plain_words() {
        let home = Path::new("/Users/ana");
        let m = start_message(&plan("/Users/ana/Downloads/jobleft.app", "/Applications/jobleft.app", true, false), Some(home));
        assert!(m.contains("jobleft runs from your Downloads folder, not from the Applications folder"), "{m}");
        assert!(m.contains("Move jobleft to Applications?"), "{m}");
        assert!(m.contains("Your sign-in and your data stay as they are."), "{m}");
        assert!(!m.contains("replaced"), "{m}");
        let m = start_message(&plan("/Users/ana/Downloads/jobleft.app", "/Applications/jobleft.app", false, true), Some(home));
        assert!(m.ends_with("The jobleft that is in Applications now is replaced by this one."), "{m}");
        let m = start_message(&plan("/Applications/jobleft.app", "/Applications/jobleft.app", true, false), Some(home));
        assert!(m.starts_with("macOS runs jobleft from a temporary read-only copy"), "{m}");
        for m in [update_ready_message("0.1.13"), update_failed_message()] {
            assert!(m.contains("Move jobleft to Applications?"), "{m}");
            assert!(!m.contains("os error") && !m.contains("Read-only"), "{m}");
        }
        for m in [update_ready_plain("0.1.13"), update_failed_plain()] {
            assert!(m.contains("Drag jobleft to the Applications folder in Finder"), "{m}");
            assert!(!m.contains("?") && !m.contains("os error") && !m.contains("Read-only"), "{m}");
        }
        assert!(update_ready_message("0.1.13").starts_with("jobleft 0.1.13 is ready."));
    }

    #[test]
    fn the_update_message_waits_for_the_move_question() {
        use std::sync::atomic::Ordering::SeqCst;
        let (tx, rx) = std::sync::mpsc::channel();
        let now = tx.clone();
        after_question(move || now.send("at once").unwrap());
        assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(1)), Ok("at once"));
        OPEN.store(true, SeqCst);
        after_question(move || tx.send("after").unwrap());
        assert!(rx.recv_timeout(std::time::Duration::from_millis(700)).is_err(), "it must wait while the question is open");
        OPEN.store(false, SeqCst);
        assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(2)), Ok("after"));
    }
}

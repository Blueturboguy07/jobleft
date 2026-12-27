// "Report a Bug" for the shell: the menu bar (tray) item, the Help and Dock menu (Mac) and the taskbar menu (Windows).
// The page itself and the sending are in the window (apps/ui/public/publik-report.js) and the local service
// (apps/server/src/http/report.ts); the menus only open the page. The window is a page of the local service, so the
// shell calls it with eval: it gets no new command and no new permission.
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use tauri::{webview::PageLoadEvent, AppHandle, Manager, WebviewWindow};

/// The id of the menu items, for the tray too.
pub const MENU_ID: &str = "publik-report";
/// The taskbar menu starts the app with this argument.
pub const ARGUMENT: &str = "--report-a-bug";
const OPEN: &str = "window.PublikReport && window.PublikReport.openReport()";

/// A call that came before the window's page was there.
static ASKED: AtomicBool = AtomicBool::new(false);
static LOADED: AtomicBool = AtomicBool::new(false);

/// Give it every page load of the main window.
pub fn page_load(window: &WebviewWindow, event: PageLoadEvent) {
    let done = matches!(event, PageLoadEvent::Finished);
    LOADED.store(done, SeqCst);
    if done && ASKED.swap(false, SeqCst) {
        let _ = window.eval(OPEN);
    }
}

/// Opens the page. Call it from any menu of the app.
pub fn open(app: &AppHandle) {
    ASKED.store(true, SeqCst);
    let Some(window) = app.get_webview_window("main") else { return };
    let _ = (window.unminimize(), window.show(), window.set_focus());
    if LOADED.load(SeqCst) && ASKED.swap(false, SeqCst) {
        let _ = window.eval(OPEN);
    }
}

/// Call it in .setup(), after the menu of the app. The tray item with the id MENU_ID works through the same handler.
pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    app.on_menu_event(|app, event| if event.id() == MENU_ID { open(app) });
    if std::env::args().any(|a| a == ARGUMENT) { open(app); }
    #[cfg(target_os = "macos")] // on Windows and Linux a menu would add a menu bar to the window
    {
        use tauri::menu::{Menu, MenuItem, Submenu, HELP_SUBMENU_ID};
        let menu = match app.menu() { Some(menu) => menu, None => Menu::default(app)? };
        let item = MenuItem::with_id(app, MENU_ID, "Report a Bug", true, None::<&str>)?;
        match menu.get(HELP_SUBMENU_ID).and_then(|help| help.as_submenu().cloned()) {
            Some(help) => help.append(&item)?,
            None => menu.append(&Submenu::with_items(app, "Help", true, &[&item])?)?,
        }
        app.set_menu(menu)?;
        static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();
        let _ = APP.set(app.clone());
        crate::publik_dock::install(|| { if let Some(app) = APP.get() { open(app) } });
    }
    // On its own thread: on the main thread COM fails here with 0x800401F0.
    #[cfg(target_os = "windows")]
    std::thread::spawn(|| { let _ = unsafe { taskbar_menu() }; });
    Ok(())
}

/// "Report a Bug" under a right click on the taskbar button. It starts the app with ARGUMENT, and the running app gets
/// that through the single-instance plugin.
#[cfg(target_os = "windows")]
unsafe fn taskbar_menu() -> windows::core::Result<()> {
    use windows::core::{w, Interface, GUID, HSTRING, PROPVARIANT};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
    use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, PROPERTYKEY};
    use windows::Win32::UI::Shell::{DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW, ShellLink};
    const TITLE: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0xf29f85e0_4ff9_1068_ab91_08002b27b3d9), pid: 2 };

    CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?; // the thread ends after this, so nothing has to undo it
    let exe = HSTRING::from(std::env::current_exe().unwrap_or_default().as_os_str());
    let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
    link.SetPath(&exe)?;
    link.SetArguments(&HSTRING::from(ARGUMENT))?;
    link.SetDescription(w!("Report a Bug"))?;
    link.SetIconLocation(&exe, 0)?;
    let title: IPropertyStore = link.cast()?;
    title.SetValue(&TITLE, &PROPVARIANT::from("Report a Bug"))?;
    title.Commit()?;

    let tasks: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
    tasks.AddObject(&link)?;
    let list: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
    let mut slots = 0;
    let _removed: IObjectArray = list.BeginList(&mut slots)?;
    list.AddUserTasks(&tasks)?;
    list.CommitList()
}

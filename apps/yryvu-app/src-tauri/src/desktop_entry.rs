// SPDX-License-Identifier: AGPL-3.0-or-later

//! Window icon on Linux.
//!
//! A Wayland window carries no icon of its own: the compositor looks for a
//! `.desktop` file named exactly like the window's app id and shows that
//! file's icon. KWin falls back to the generic "W" when there is none. GTK
//! uses the program name as app id, which defaults to the binary name
//! (`yryvu-app`), and no launcher is called that. So the app announces
//! [`APP_ID`] instead, and [`install`] supplies the matching entry when no
//! package or AppImage manager did.

use std::{
    env, fs, io,
    path::{Path, PathBuf},
};

/// Wayland app id and X11 instance name. Must match `DESKTOP_ID` in
/// `.github/workflows/release.yml` and `StartupWMClass` in the launchers.
pub const APP_ID: &str = "yryvu";

/// Marks an entry this module wrote. Without it the file is the user's or a
/// package's, and is never touched.
const GENERATED_MARK: &str = "X-Yryvu-Generated=true";

const ICON: &[u8] = include_bytes!("../icons/128x128@2x.png");

/// Must run before the first window opens: the compositor reads the entry
/// when the window announces its app id.
pub fn install() -> io::Result<()> {
    let data_home = env_dir("XDG_DATA_HOME")
        .or_else(|| env_dir("HOME").map(|home| home.join(".local/share")))
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no user data directory"))?;
    let data_dirs = env::var_os("XDG_DATA_DIRS")
        .filter(|dirs| !dirs.is_empty())
        .unwrap_or_else(|| "/usr/local/share:/usr/share".into());
    // Inside an AppImage the binary lives in a mount that is gone on exit.
    let exec = match env::var_os("APPIMAGE") {
        Some(appimage) => PathBuf::from(appimage),
        None => env::current_exe()?,
    };
    install_into(
        &data_home,
        &env::split_paths(&data_dirs).collect::<Vec<_>>(),
        &exec,
    )
}

fn env_dir(name: &str) -> Option<PathBuf> {
    env::var_os(name)
        .map(PathBuf::from)
        .filter(|dir| dir.is_absolute())
}

fn install_into(data_home: &Path, data_dirs: &[PathBuf], exec: &Path) -> io::Result<()> {
    let icon = data_home.join(format!("icons/hicolor/256x256/apps/{APP_ID}.png"));
    write_if_changed(&icon, ICON)?;

    let relative = format!("applications/{APP_ID}.desktop");
    let entry = data_home.join(&relative);
    let provided = match fs::read_to_string(&entry) {
        Ok(current) => !current.lines().any(|line| line == GENERATED_MARK),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            data_dirs.iter().any(|dir| dir.join(&relative).exists())
        }
        Err(e) => return Err(e),
    };
    if provided {
        return Ok(());
    }
    write_if_changed(&entry, render(exec, &icon).as_bytes())
}

/// Hidden from the menus: it only ties the window to its icon. The icon goes
/// by absolute path so it does not wait for an icon cache refresh. There is
/// no `StartupWMClass`, which would make the taskbar prefer this entry over
/// the user's own launcher.
fn render(exec: &Path, icon: &Path) -> String {
    format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name=Yryvu\n\
         Exec={}\n\
         Icon={}\n\
         Terminal=false\n\
         NoDisplay=true\n\
         {GENERATED_MARK}\n",
        quote_exec(&exec.to_string_lossy()),
        icon.to_string_lossy().replace('\\', r"\\"),
    )
}

/// Quotes one `Exec` argument. A backslash is escaped twice, once for the
/// quoted argument and once for the entry's string value.
fn quote_exec(arg: &str) -> String {
    let mut quoted = String::from("\"");
    for c in arg.chars() {
        match c {
            '\\' => quoted.push_str(r"\\\\"),
            '"' | '`' | '$' => {
                quoted.push_str(r"\\");
                quoted.push(c);
            }
            '%' => quoted.push_str("%%"),
            _ => quoted.push(c),
        }
    }
    quoted.push('"');
    quoted
}

fn write_if_changed(path: &Path, contents: &[u8]) -> io::Result<()> {
    if fs::read(path).is_ok_and(|current| current == contents) {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(path, contents)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Fresh `(data_home, system_dir)` pair for one test.
    fn dirs(test: &str) -> (PathBuf, PathBuf) {
        let root = env::temp_dir().join(format!("yryvu-desktop-{test}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        (root.join("home"), root.join("system"))
    }

    fn entry_in(dir: &Path) -> PathBuf {
        dir.join("applications/yryvu.desktop")
    }

    #[test]
    fn writes_a_hidden_entry_that_points_at_the_icon() {
        let (home, system) = dirs("fresh");
        install_into(&home, &[system], Path::new("/opt/yryvu.appimage")).unwrap();

        let entry = fs::read_to_string(entry_in(&home)).unwrap();
        let icon = entry.lines().find_map(|l| l.strip_prefix("Icon=")).unwrap();
        assert_eq!(fs::read(icon).unwrap(), ICON);
        assert!(entry.contains("Exec=\"/opt/yryvu.appimage\"\n"));
        assert!(entry.contains("NoDisplay=true\n"));
    }

    #[test]
    fn updates_its_own_entry_when_the_app_moves() {
        let (home, system) = dirs("moved");
        let data_dirs = [system];
        install_into(&home, &data_dirs, Path::new("/old/yryvu")).unwrap();
        install_into(&home, &data_dirs, Path::new("/new/yryvu")).unwrap();

        let entry = fs::read_to_string(entry_in(&home)).unwrap();
        assert!(entry.contains("Exec=\"/new/yryvu\"\n"));
        assert!(!entry.contains("/old/"));
    }

    #[test]
    fn keeps_a_launcher_it_did_not_write() {
        let (home, system) = dirs("user");
        let launcher = "[Desktop Entry]\nName=Mine\nIcon=yryvu\n";
        write_if_changed(&entry_in(&home), launcher.as_bytes()).unwrap();
        install_into(&home, &[system], Path::new("/opt/yryvu")).unwrap();

        assert_eq!(fs::read_to_string(entry_in(&home)).unwrap(), launcher);
    }

    #[test]
    fn does_not_shadow_a_system_launcher() {
        let (home, system) = dirs("system");
        write_if_changed(&entry_in(&system), b"[Desktop Entry]\n").unwrap();
        install_into(&home, &[system], Path::new("/opt/yryvu")).unwrap();

        assert!(!entry_in(&home).exists());
    }

    #[test]
    fn exec_escapes_reserved_characters() {
        assert_eq!(quote_exec("/a b/100%/$x"), r#""/a b/100%%/\\$x""#);
        assert_eq!(quote_exec(r"/a\b"), r#""/a\\\\b""#);
    }
}

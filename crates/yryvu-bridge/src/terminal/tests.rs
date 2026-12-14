// SPDX-License-Identifier: AGPL-3.0-or-later

use std::collections::HashMap;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use super::*;

fn env_of(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
    let map: HashMap<String, String> = pairs
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
    move |key| map.get(key).cloned()
}

fn exists_of(names: &'static [&'static str]) -> impl Fn(&str) -> bool {
    move |p| names.contains(&p)
}

#[test]
fn linux_uses_shell_env() {
    let s = resolve_shell(
        None,
        Os::Linux,
        &env_of(&[("SHELL", "/usr/bin/fish")]),
        &exists_of(&[]),
    );
    assert_eq!(s.program, "/usr/bin/fish");
    assert!(s.args.is_empty());
}

#[test]
fn linux_without_shell_env_prefers_bash() {
    let s = resolve_shell(None, Os::Linux, &env_of(&[]), &exists_of(&["/bin/bash"]));
    assert_eq!(s.program, "/bin/bash");
    let s = resolve_shell(None, Os::Linux, &env_of(&[("SHELL", " ")]), &exists_of(&[]));
    assert_eq!(s.program, "/bin/sh");
}

#[test]
fn mac_runs_a_login_shell() {
    let s = resolve_shell(None, Os::Mac, &env_of(&[]), &exists_of(&[]));
    assert_eq!(
        s,
        ShellSpec {
            program: "/bin/zsh".into(),
            args: vec!["-l".into()]
        }
    );
    let s = resolve_shell(
        None,
        Os::Mac,
        &env_of(&[("SHELL", "/opt/homebrew/bin/nu")]),
        &exists_of(&[]),
    );
    assert_eq!(s.args, vec!["-l".to_string()]);
    // A shell that may not know `-l` gets no flag.
    let s = resolve_shell(
        Some("/usr/local/bin/xonsh"),
        Os::Mac,
        &env_of(&[]),
        &exists_of(&[]),
    );
    assert!(s.args.is_empty());
}

#[test]
fn windows_prefers_powershell_7_then_5_then_comspec() {
    let env = env_of(&[("COMSPEC", r"C:\Windows\system32\cmd.exe")]);
    let s = resolve_shell(
        None,
        Os::Windows,
        &env,
        &exists_of(&["pwsh.exe", "powershell.exe"]),
    );
    assert_eq!(
        s,
        ShellSpec {
            program: "pwsh.exe".into(),
            args: vec!["-NoLogo".into()]
        }
    );
    let s = resolve_shell(None, Os::Windows, &env, &exists_of(&["powershell.exe"]));
    assert_eq!(s.program, "powershell.exe");
    let s = resolve_shell(None, Os::Windows, &env, &exists_of(&[]));
    assert_eq!(s.program, r"C:\Windows\system32\cmd.exe");
    assert!(s.args.is_empty());
    let s = resolve_shell(None, Os::Windows, &env_of(&[]), &exists_of(&[]));
    assert_eq!(s.program, "cmd.exe");
}

#[test]
fn preferred_shell_wins_and_blank_means_default() {
    let s = resolve_shell(
        Some(r"C:\Program Files\Git\bin\bash.exe"),
        Os::Windows,
        &env_of(&[]),
        &exists_of(&["pwsh.exe"]),
    );
    assert_eq!(s.program, r"C:\Program Files\Git\bin\bash.exe");
    assert!(s.args.is_empty());
    let s = resolve_shell(
        Some(r"C:\tools\PWSH.EXE"),
        Os::Windows,
        &env_of(&[]),
        &exists_of(&[]),
    );
    assert_eq!(s.args, vec!["-NoLogo".to_string()]);
    let s = resolve_shell(
        Some("   "),
        Os::Linux,
        &env_of(&[("SHELL", "/bin/zsh")]),
        &exists_of(&[]),
    );
    assert_eq!(s.program, "/bin/zsh");
}

#[test]
fn utf8_split_character_is_held_until_complete() {
    let mut d = Utf8Stream::default();
    let bytes = "añ🙂".as_bytes();
    // Cut inside the four-byte emoji.
    assert_eq!(d.push(&bytes[..5]), "añ");
    assert_eq!(d.push(&bytes[5..]), "🙂");
    assert_eq!(d.finish(), "");
}

#[test]
fn utf8_invalid_bytes_become_replacement() {
    let mut d = Utf8Stream::default();
    assert_eq!(d.push(&[b'a', 0xff, b'b']), "a\u{fffd}b");
    // A truncated character at end of stream is flushed lossily.
    assert_eq!(d.push(&[0xe2, 0x82]), "");
    assert_eq!(d.finish(), "\u{fffd}");
}

#[test]
fn event_serializes_for_the_ui() {
    let data = serde_json::to_value(TerminalEvent::Data { data: "x".into() }).unwrap();
    assert_eq!(data, serde_json::json!({"kind": "data", "data": "x"}));
    let exit = serde_json::to_value(TerminalEvent::Exit { code: Some(0) }).unwrap();
    assert_eq!(exit, serde_json::json!({"kind": "exit", "code": 0}));
}

#[cfg(unix)]
fn collect_until_exit(rx: &mpsc::Receiver<TerminalEvent>) -> (String, Option<u32>) {
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut out = String::new();
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(200)) {
            Ok(TerminalEvent::Data { data }) => out.push_str(&data),
            Ok(TerminalEvent::Exit { code }) => return (out, code),
            Err(_) => {}
        }
    }
    panic!("shell did not exit; output so far: {out:?}");
}

#[cfg(unix)]
#[test]
fn runs_a_shell_in_the_repo_dir_and_reports_exit() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = TerminalSessions::default();
    let (tx, rx) = mpsc::channel();
    let shell = ShellSpec {
        program: "/bin/sh".into(),
        args: vec![],
    };
    let id = sessions
        .spawn(dir.path(), &shell, 80, 24, move |e| {
            let _ = tx.send(e);
        })
        .unwrap();
    assert_eq!(sessions.len(), 1);
    sessions.resize(id, 100, 30).unwrap();
    sessions
        .write(
            id,
            b"stty size; pwd; echo \"$TERM\"; printf '\\303\\261\\n'; exit 3\n",
        )
        .unwrap();
    let (out, code) = collect_until_exit(&rx);
    assert_eq!(code, Some(3), "output: {out:?}");
    assert!(out.contains("30 100"), "size not applied: {out:?}");
    let canonical = dir.path().canonicalize().unwrap();
    let name = canonical
        .file_name()
        .unwrap()
        .to_string_lossy()
        .into_owned();
    assert!(out.contains(&name), "wrong cwd: {out:?}");
    assert!(out.contains("xterm-256color"), "TERM not set: {out:?}");
    assert!(out.contains('ñ'), "UTF-8 lost: {out:?}");
    assert!(sessions.is_empty());
    assert!(sessions.write(id, b"x").is_err());
}

#[cfg(unix)]
#[test]
fn kill_ends_a_running_shell() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = TerminalSessions::default();
    let (tx, rx) = mpsc::channel();
    let shell = ShellSpec {
        program: "/bin/sh".into(),
        args: vec![],
    };
    let id = sessions
        .spawn(dir.path(), &shell, 80, 24, move |e| {
            let _ = tx.send(e);
        })
        .unwrap();
    sessions.write(id, b"sleep 30\n").unwrap();
    sessions.kill(id);
    let (_, code) = collect_until_exit(&rx);
    assert_ne!(code, Some(0));
    assert!(sessions.is_empty());
}

#[test]
fn missing_shell_is_an_error_not_a_panic() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = TerminalSessions::default();
    let shell = ShellSpec {
        program: "/definitely/not/a/shell".into(),
        args: vec![],
    };
    let result = sessions.spawn(dir.path(), &shell, 80, 24, |_| {});
    assert!(result.is_err());
    assert!(sessions.is_empty());
}

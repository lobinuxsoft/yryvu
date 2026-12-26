// SPDX-License-Identifier: AGPL-3.0-or-later

use std::collections::HashMap;

use tauri::{
    menu::{Menu, MenuBuilder, MenuItem, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder},
    AppHandle, Emitter, Runtime,
};

/// Menu item id → accelerator chosen in Preferences → Keyboard Shortcuts
/// (#108). A missing id keeps its default; `None` removes the shortcut.
pub type AcceleratorOverrides = HashMap<String, Option<String>>;

/// The one shortcut that stays live while the terminal has focus, so the
/// panel can still be closed from the keyboard.
const TERMINAL_TOGGLE_ID: &str = "view_toggle_terminal";

struct MenuCtx<'a> {
    overrides: &'a AcceleratorOverrides,
    /// The embedded terminal (#25) has keyboard focus.
    terminal_focus: bool,
}

/// The accelerator a menu item gets. While the terminal has focus on
/// Linux and Windows, menu shortcuts are Ctrl+letter combos that shells
/// need (Ctrl+K, Ctrl+W, Ctrl+P…), so all but the panel toggle are
/// dropped until focus leaves. macOS shortcuts use Cmd and never clash.
fn effective_accelerator(
    ctx: &MenuCtx<'_>,
    id: &str,
    default: Option<&str>,
    mac: bool,
) -> Option<String> {
    if ctx.terminal_focus && !mac && id != TERMINAL_TOGGLE_ID {
        return None;
    }
    match ctx.overrides.get(id) {
        Some(chosen) => chosen.clone(),
        None => default.map(str::to_owned),
    }
}

fn item<R: Runtime>(
    app: &AppHandle<R>,
    ctx: &MenuCtx<'_>,
    id: &str,
    label: &str,
    default: Option<&str>,
    enabled: bool,
) -> tauri::Result<MenuItem<R>> {
    let accelerator = effective_accelerator(ctx, id, default, cfg!(target_os = "macos"));
    MenuItem::with_id(app, id, label, enabled, accelerator)
}

pub fn build<R: Runtime>(
    app: &AppHandle<R>,
    overrides: &AcceleratorOverrides,
) -> tauri::Result<Menu<R>> {
    build_with_focus(app, overrides, false)
}

fn build_with_focus<R: Runtime>(
    app: &AppHandle<R>,
    overrides: &AcceleratorOverrides,
    terminal_focus: bool,
) -> tauri::Result<Menu<R>> {
    let o = &MenuCtx {
        overrides,
        terminal_focus,
    };
    let file = SubmenuBuilder::new(app, "File")
        .item(&item(
            app,
            o,
            "file_new_tab",
            "New Tab",
            Some("CmdOrCtrl+T"),
            true,
        )?)
        .item(&item(
            app,
            o,
            "file_close_tab",
            "Close Tab",
            Some("CmdOrCtrl+W"),
            true,
        )?)
        .separator()
        .item(&item(
            app,
            o,
            "file_clone_repo",
            "Clone Repo…",
            Some("CmdOrCtrl+N"),
            false,
        )?)
        .item(&item(
            app,
            o,
            "file_init_repo",
            "Init Repo…",
            Some("CmdOrCtrl+I"),
            false,
        )?)
        .item(&item(
            app,
            o,
            "file_open_repo",
            "Open Repo…",
            Some("CmdOrCtrl+O"),
            true,
        )?)
        .item(&MenuItemBuilder::with_id("file_apply_patch", "Apply Patch…").build(app)?)
        .separator()
        .item(&item(
            app,
            o,
            "file_preferences",
            "Preferences…",
            Some("CmdOrCtrl+Comma"),
            false,
        )?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, Some("Quit"))?)
        .build()?;

    let edit = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&PredefinedMenuItem::fullscreen(app, None)?)
        .separator()
        .item(&item(
            app,
            o,
            "view_toggle_left",
            "Show Left Panel",
            Some("CmdOrCtrl+J"),
            true,
        )?)
        .item(&item(
            app,
            o,
            "view_toggle_right",
            "Show Commit Details Panel",
            Some("CmdOrCtrl+K"),
            true,
        )?)
        .item(&item(
            app,
            o,
            "view_toggle_terminal",
            "Show Terminal Panel",
            Some("CmdOrCtrl+`"),
            true,
        )?)
        .item(
            &MenuItemBuilder::with_id("view_open_external_terminal", "Open External Terminal")
                .build(app)?,
        )
        .item(&item(
            app,
            o,
            "view_activity",
            "Activity Timeline",
            Some("CmdOrCtrl+Shift+A"),
            true,
        )?)
        .item(&MenuItemBuilder::with_id("view_pr_review", "Pull Request Review").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("view_repo_management", "Repo Management").build(app)?)
        .build()?;

    let help = SubmenuBuilder::new(app, "Help")
        .item(&item(
            app,
            o,
            "help_command_palette",
            "Open Command Palette",
            Some("CmdOrCtrl+P"),
            false,
        )?)
        .item(&item(
            app,
            o,
            "help_shortcuts",
            "Keyboard Shortcuts",
            Some("CmdOrCtrl+Slash"),
            true,
        )?)
        .item(&MenuItemBuilder::with_id("help_tutorial", "Show Tutorial").build(app)?)
        .item(&MenuItemBuilder::with_id("help_release_notes", "Release Notes").build(app)?)
        .item(&MenuItemBuilder::with_id("help_report_issue", "Report an Issue…").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("help_about", "About Yryvu").build(app)?)
        .build()?;

    MenuBuilder::new(app)
        .items(&[&file, &edit, &view, &help])
        .build()
}

/// Rebuild the menu bar with the user's shortcuts (#108). The frontend
/// sends the whole set each time, so the result never depends on what was
/// applied before.
#[tauri::command]
pub fn set_menu_accelerators(
    app: AppHandle,
    accelerators: AcceleratorOverrides,
    terminal_focus: Option<bool>,
) -> Result<(), String> {
    let menu = build_with_focus(&app, &accelerators, terminal_focus.unwrap_or(false))
        .map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn handle_event<R: Runtime>(app: &AppHandle<R>, event: tauri::menu::MenuEvent) {
    let id = event.id().as_ref();
    let channel = match id {
        "file_new_tab" => Some("menu:new-tab"),
        "file_close_tab" => Some("menu:close-tab"),
        "file_open_repo" => Some("menu:open-repo"),
        "file_apply_patch" => Some("menu:apply-patch"),
        "file_clone_repo" => Some("menu:clone-repo"),
        "file_init_repo" => Some("menu:init-repo"),
        "file_preferences" => Some("menu:preferences"),
        "view_toggle_left" => Some("menu:toggle-left-panel"),
        "view_toggle_right" => Some("menu:toggle-right-panel"),
        "view_toggle_terminal" => Some("menu:toggle-terminal"),
        "view_open_external_terminal" => Some("menu:open-external-terminal"),
        "view_repo_management" => Some("menu:repo-management"),
        "view_activity" => Some("menu:activity"),
        "view_pr_review" => Some("menu:pr-review"),
        "help_command_palette" => Some("menu:command-palette"),
        "help_shortcuts" => Some("menu:shortcuts"),
        "help_tutorial" => Some("menu:tutorial"),
        "help_release_notes" => Some("menu:release-notes"),
        "help_report_issue" => Some("menu:report-issue"),
        "help_about" => Some("menu:about"),
        _ => None,
    };
    if let Some(ch) = channel {
        let _ = app.emit(ch, ());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx(overrides: &AcceleratorOverrides, terminal_focus: bool) -> MenuCtx<'_> {
        MenuCtx {
            overrides,
            terminal_focus,
        }
    }

    #[test]
    fn overrides_win_over_defaults() {
        let mut o = AcceleratorOverrides::new();
        o.insert("view_toggle_left".into(), Some("CmdOrCtrl+L".into()));
        o.insert("view_toggle_right".into(), None);
        let c = ctx(&o, false);
        assert_eq!(
            effective_accelerator(&c, "view_toggle_left", Some("CmdOrCtrl+J"), false),
            Some("CmdOrCtrl+L".into())
        );
        assert_eq!(
            effective_accelerator(&c, "view_toggle_right", Some("CmdOrCtrl+K"), false),
            None
        );
        assert_eq!(
            effective_accelerator(&c, "file_new_tab", Some("CmdOrCtrl+T"), false),
            Some("CmdOrCtrl+T".into())
        );
    }

    #[test]
    fn terminal_focus_frees_ctrl_keys_except_the_toggle() {
        let mut o = AcceleratorOverrides::new();
        o.insert(TERMINAL_TOGGLE_ID.into(), Some("CmdOrCtrl+Shift+T".into()));
        let c = ctx(&o, true);
        assert_eq!(
            effective_accelerator(&c, "view_toggle_right", Some("CmdOrCtrl+K"), false),
            None
        );
        assert_eq!(
            effective_accelerator(&c, "file_close_tab", Some("CmdOrCtrl+W"), false),
            None
        );
        assert_eq!(
            effective_accelerator(&c, TERMINAL_TOGGLE_ID, Some("CmdOrCtrl+`"), false),
            Some("CmdOrCtrl+Shift+T".into())
        );
    }

    #[test]
    fn terminal_focus_keeps_cmd_shortcuts_on_mac() {
        let o = AcceleratorOverrides::new();
        let c = ctx(&o, true);
        assert_eq!(
            effective_accelerator(&c, "view_toggle_right", Some("CmdOrCtrl+K"), true),
            Some("CmdOrCtrl+K".into())
        );
    }
}

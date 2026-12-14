// SPDX-License-Identifier: AGPL-3.0-or-later

use std::collections::HashMap;

use tauri::{
    menu::{Menu, MenuBuilder, MenuItem, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder},
    AppHandle, Emitter, Runtime,
};

/// Menu item id → accelerator chosen in Preferences → Keyboard Shortcuts
/// (#108). A missing id keeps its default; `None` removes the shortcut.
pub type AcceleratorOverrides = HashMap<String, Option<String>>;

fn item<R: Runtime>(
    app: &AppHandle<R>,
    overrides: &AcceleratorOverrides,
    id: &str,
    label: &str,
    default: Option<&str>,
    enabled: bool,
) -> tauri::Result<MenuItem<R>> {
    let accelerator = match overrides.get(id) {
        Some(chosen) => chosen.clone(),
        None => default.map(str::to_owned),
    };
    MenuItem::with_id(app, id, label, enabled, accelerator)
}

pub fn build<R: Runtime>(
    app: &AppHandle<R>,
    overrides: &AcceleratorOverrides,
) -> tauri::Result<Menu<R>> {
    let o = overrides;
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
        .item(&item(
            app,
            o,
            "view_activity",
            "Activity Timeline",
            Some("CmdOrCtrl+Shift+A"),
            true,
        )?)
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
) -> Result<(), String> {
    let menu = build(&app, &accelerators).map_err(|e| e.to_string())?;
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
        "view_repo_management" => Some("menu:repo-management"),
        "view_activity" => Some("menu:activity"),
        "help_command_palette" => Some("menu:command-palette"),
        "help_shortcuts" => Some("menu:shortcuts"),
        "help_tutorial" => Some("menu:tutorial"),
        "help_release_notes" => Some("menu:release-notes"),
        "help_about" => Some("menu:about"),
        _ => None,
    };
    if let Some(ch) = channel {
        let _ = app.emit(ch, ());
    }
}

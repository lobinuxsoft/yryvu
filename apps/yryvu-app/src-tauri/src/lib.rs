// SPDX-License-Identifier: AGPL-3.0-or-later

// The shell must report failures, never crash on them (#525). Tests may
// still unwrap; see clippy.toml.
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

#[cfg(target_os = "linux")]
mod desktop_entry;
mod menu;
mod report;

use std::sync::Mutex;

use tauri::{Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;
use tracing::{error, warn};

const DEEP_LINK_EVENT: &str = "deep-link-open";

/// Link that launched the app, held until the frontend can listen.
#[derive(Default)]
struct PendingLink(Mutex<Option<String>>);

#[tauri::command]
fn take_pending_link(state: tauri::State<PendingLink>) -> Option<String> {
    state.0.lock().ok()?.take()
}

/// The AppImage and the Windows installer replace themselves; a `.deb` is
/// owned by the package manager.
#[tauri::command]
fn self_update_supported() -> bool {
    cfg!(windows) || std::env::var_os("APPIMAGE").is_some()
}

fn focus_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        // `init()` panics if a global subscriber is already set; keep the
        // existing one instead.
        .try_init();

    // Both must happen before GTK starts and the first window opens.
    #[cfg(target_os = "linux")]
    {
        glib::set_prgname(Some(desktop_entry::APP_ID));
        if let Err(e) = desktop_entry::install() {
            warn!("failed to install the desktop entry for the window icon: {e}");
        }
    }

    let result = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .manage(PendingLink::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            take_pending_link,
            self_update_supported,
            menu::set_menu_accelerators,
            report::report_environment,
            yryvu_bridge::commands::build_repo_link,
            yryvu_bridge::commands::resolve_repo_link,
            yryvu_bridge::commands::link_target_sha,
            yryvu_bridge::commands::suggest_remote_name,
            yryvu_bridge::commands::stream_graph,
            yryvu_bridge::commands::list_branches,
            yryvu_bridge::commands::create_branch,
            yryvu_bridge::commands::delete_local_branch,
            yryvu_bridge::commands::rename_branch,
            yryvu_bridge::commands::rebase_current_onto,
            yryvu_bridge::commands::list_commits_for_rebase,
            yryvu_bridge::commands::begin_interactive_rebase,
            yryvu_bridge::commands::continue_interactive_rebase,
            yryvu_bridge::commands::skip_interactive_rebase_step,
            yryvu_bridge::commands::abort_interactive_rebase,
            yryvu_bridge::commands::get_interactive_rebase_state,
            yryvu_bridge::commands::list_conflicts,
            yryvu_bridge::commands::read_conflict_diff3,
            yryvu_bridge::commands::accept_conflict_side,
            yryvu_bridge::commands::resolve_conflict_with_content,
            yryvu_bridge::commands::mark_conflict_resolved,
            yryvu_bridge::commands::finish_in_progress_op,
            yryvu_bridge::commands::build_search_index,
            yryvu_bridge::commands::search_repo,
            yryvu_bridge::commands::set_upstream,
            yryvu_bridge::commands::is_working_tree_dirty,
            yryvu_bridge::commands::checkout_branch,
            yryvu_bridge::commands::checkout_remote_tracking,
            yryvu_bridge::commands::checkout_commit,
            yryvu_bridge::commands::create_tag,
            yryvu_bridge::commands::delete_tag,
            yryvu_bridge::commands::annotate_tag,
            yryvu_bridge::commands::push_tag,
            yryvu_bridge::commands::delete_tag_remote,
            yryvu_bridge::commands::add_remote,
            yryvu_bridge::commands::remove_remote,
            yryvu_bridge::commands::set_remote_url,
            yryvu_bridge::commands::list_remotes_detailed,
            yryvu_bridge::commands::rename_remote,
            yryvu_bridge::commands::set_remote_push_url,
            yryvu_bridge::commands::import_gh_token,
            yryvu_bridge::commands::save_integration_token,
            yryvu_bridge::commands::save_custom_oauth_app,
            yryvu_bridge::commands::get_custom_oauth_app,
            yryvu_bridge::commands::remove_custom_oauth_app,
            yryvu_bridge::commands::get_integration_token,
            yryvu_bridge::commands::remove_integration_token,
            yryvu_bridge::commands::list_configured_integrations,
            yryvu_bridge::commands::set_integration_hostname,
            yryvu_bridge::commands::get_integration_hostname,
            yryvu_bridge::commands::integration_preflight,
            yryvu_bridge::commands::integration_list_prs,
            yryvu_bridge::commands::integration_list_issues,
            yryvu_bridge::commands::integration_get_issue_detail,
            yryvu_bridge::commands::integration_create_issue,
            yryvu_bridge::commands::integration_create_pr,
            yryvu_bridge::commands::integration_list_labels,
            yryvu_bridge::commands::integration_list_collaborators,
            yryvu_bridge::commands::integration_list_milestones,
            yryvu_bridge::commands::integration_list_clone_candidates,
            yryvu_bridge::commands::integration_list_comments,
            yryvu_bridge::commands::integration_create_comment,
            yryvu_bridge::commands::integration_get_pr_detail,
            yryvu_bridge::commands::integration_list_pr_commits,
            yryvu_bridge::commands::integration_list_pr_files,
            yryvu_bridge::commands::integration_list_pr_checks,
            yryvu_bridge::commands::integration_pr_action,
            yryvu_bridge::commands::integration_submit_pr_review,
            yryvu_bridge::commands::integration_current_user,
            yryvu_bridge::commands::integration_merge_pr,
            yryvu_bridge::commands::integration_rebase_mr,
            yryvu_bridge::commands::oauth_begin,
            yryvu_bridge::commands::oauth_await,
            yryvu_bridge::commands::oauth_cancel,
            yryvu_bridge::commands::cancel_provider_request,
            yryvu_bridge::commands::list_tags,
            yryvu_bridge::commands::reset_to_commit,
            yryvu_bridge::commands::cherry_pick_commit,
            yryvu_bridge::commands::cherry_pick_commits,
            yryvu_bridge::commands::revert_commit,
            yryvu_bridge::commands::format_patch,
            yryvu_bridge::commands::apply_patch,
            yryvu_bridge::commands::stash_push,
            yryvu_bridge::commands::stash_pop,
            yryvu_bridge::commands::stash_pop_at,
            yryvu_bridge::commands::stash_apply,
            yryvu_bridge::commands::stash_drop,
            yryvu_bridge::commands::stash_count,
            yryvu_bridge::commands::list_stashes,
            yryvu_bridge::commands::get_activity,
            yryvu_bridge::commands::stash_diff,
            yryvu_bridge::commands::list_worktrees,
            yryvu_bridge::commands::worktree_lock,
            yryvu_bridge::commands::worktree_unlock,
            yryvu_bridge::commands::worktree_remove,
            yryvu_bridge::commands::worktree_add,
            yryvu_bridge::commands::worktree_prune,
            yryvu_bridge::commands::list_submodules,
            yryvu_bridge::commands::submodule_commit_summary,
            yryvu_bridge::commands::submodule_init,
            yryvu_bridge::commands::submodule_update,
            yryvu_bridge::commands::submodule_add,
            yryvu_bridge::commands::submodule_remove,
            yryvu_bridge::commands::submodule_sync,
            yryvu_bridge::commands::submodule_reset,
            yryvu_bridge::commands::submodule_deinit,
            yryvu_bridge::commands::get_submodule_auto_update,
            yryvu_bridge::commands::set_submodule_auto_update,
            yryvu_bridge::commands::submodule_auto_update,
            yryvu_bridge::commands::generate_ssh_key,
            yryvu_bridge::commands::test_ssh_connection,
            yryvu_bridge::commands::add_ssh_key_to_agent,
            yryvu_bridge::commands::read_ssh_public_key,
            yryvu_bridge::commands::ensure_ssh_config_entry,
            yryvu_bridge::commands::ssh_tofu_resolve,
            yryvu_bridge::commands::ssh_passphrase_resolve,
            yryvu_bridge::commands::merge_branch,
            yryvu_bridge::commands::delete_remote_branch,
            yryvu_bridge::commands::abort_merge,
            yryvu_bridge::commands::repo_state,
            yryvu_bridge::commands::fetch_prune,
            yryvu_bridge::commands::get_remote_url,
            yryvu_bridge::commands::commit_diff,
            yryvu_bridge::commands::combined_commit_diff_summary,
            yryvu_bridge::commands::commit_details,
            yryvu_bridge::commands::working_tree_status,
            yryvu_bridge::commands::stage_files,
            yryvu_bridge::commands::unstage_files,
            yryvu_bridge::commands::stage_filemode,
            yryvu_bridge::commands::unstage_filemode,
            yryvu_bridge::commands::diff_unstaged,
            yryvu_bridge::commands::diff_staged,
            yryvu_bridge::commands::read_file_content,
            yryvu_bridge::commands::read_file_bytes,
            yryvu_bridge::commands::file_history,
            yryvu_bridge::commands::file_blame,
            yryvu_bridge::commands::checkout_file_at,
            yryvu_bridge::commands::head_commit_message,
            yryvu_bridge::commands::stage_all,
            yryvu_bridge::commands::unstage_all,
            yryvu_bridge::commands::discard_paths,
            yryvu_bridge::commands::discard_all,
            yryvu_bridge::commands::create_commit,
            yryvu_bridge::commands::commit_and_push,
            yryvu_bridge::commands::stage_hunks,
            yryvu_bridge::commands::unstage_hunks,
            yryvu_bridge::commands::discard_hunks,
            yryvu_bridge::commands::stage_lines,
            yryvu_bridge::commands::unstage_lines,
            yryvu_bridge::commands::discard_lines,
            yryvu_bridge::commands::commit_sign_config,
            yryvu_bridge::commands::generate_gpg_key,
            yryvu_bridge::commands::set_signing_key,
            yryvu_bridge::commands::export_gpg_public_key,
            yryvu_bridge::commands::list_gpg_keys,
            yryvu_bridge::commands::recent_authors,
            yryvu_bridge::commands::get_hosting_service,
            yryvu_bridge::commands::detect_auth_env,
            yryvu_bridge::commands::get_repo_provider_info,
            yryvu_bridge::commands::smart_visible_refs,
            yryvu_bridge::commands::push,
            yryvu_bridge::commands::pull,
            yryvu_bridge::commands::force_pull,
            yryvu_bridge::commands::get_undo_redo_state,
            yryvu_bridge::commands::undo_last_operation,
            yryvu_bridge::commands::redo_last_undo,
            yryvu_bridge::commands::get_preferences,
            yryvu_bridge::commands::set_preferences,
            yryvu_bridge::commands::reset_preferences,
            yryvu_bridge::commands::export_keybindings,
            yryvu_bridge::commands::import_keybindings,
            yryvu_bridge::commands::list_profiles,
            yryvu_bridge::commands::save_profile,
            yryvu_bridge::commands::delete_profile,
            yryvu_bridge::commands::set_default_profile,
            yryvu_bridge::commands::set_repo_profile_override,
            yryvu_bridge::commands::resolve_active_profile,
            yryvu_bridge::commands::get_repo_issue_tracker_url,
            yryvu_bridge::commands::set_repo_issue_tracker_url,
            yryvu_bridge::commands::resolve_issue_tracker_pattern,
            yryvu_bridge::commands::hooks_overview,
            yryvu_bridge::commands::install_hook_template,
            yryvu_bridge::commands::make_hook_executable,
            yryvu_bridge::commands::set_hooks_path,
            yryvu_bridge::commands::set_hook_enabled,
            yryvu_bridge::commands::open_hook_script,
            yryvu_bridge::commands::read_gitflow_config,
            yryvu_bridge::commands::write_gitflow_config,
            yryvu_bridge::commands::gitflow_defaults,
            yryvu_bridge::commands::gitflow_feature_start,
            yryvu_bridge::commands::gitflow_feature_finish,
            yryvu_bridge::commands::gitflow_release_start,
            yryvu_bridge::commands::gitflow_release_finish,
            yryvu_bridge::commands::gitflow_hotfix_start,
            yryvu_bridge::commands::gitflow_hotfix_finish,
            yryvu_bridge::commands::github_flow_start,
            yryvu_bridge::commands::github_flow_finish,
            yryvu_bridge::commands::get_sparse_checkout_state,
            yryvu_bridge::commands::sparse_init,
            yryvu_bridge::commands::sparse_set_patterns,
            yryvu_bridge::commands::sparse_disable,
            yryvu_bridge::commands::sparse_reapply,
            yryvu_bridge::commands::open_external_terminal,
            yryvu_bridge::commands::global_git_settings,
            yryvu_bridge::commands::set_global_git_setting,
            yryvu_bridge::commands::text_encodings,
            yryvu_bridge::commands::get_repo_encoding,
            yryvu_bridge::commands::set_repo_encoding,
            yryvu_bridge::commands::check_branch_conflicts,
            yryvu_bridge::commands::lfs_status,
            yryvu_bridge::commands::lfs_install,
            yryvu_bridge::commands::lfs_track,
            yryvu_bridge::commands::lfs_untrack,
            yryvu_bridge::commands::lfs_pull,
            yryvu_bridge::commands::lfs_run,
            yryvu_bridge::commands::lfs_download,
            yryvu_bridge::commands::lfs_tracked_paths,
            yryvu_bridge::commands::terminal_spawn,
            yryvu_bridge::commands::terminal_write,
            yryvu_bridge::commands::terminal_resize,
            yryvu_bridge::commands::terminal_kill,
            yryvu_bridge::commands::read_changelog,
            yryvu_bridge::commands::list_known_repos,
            yryvu_bridge::commands::list_gitignore_templates,
            yryvu_bridge::commands::list_license_templates,
            yryvu_bridge::commands::init_repository,
            yryvu_bridge::commands::clone_repository,
            yryvu_bridge::commands::clone_cancel,
            yryvu_bridge::commands::validate_git_repo,
            yryvu_bridge::commands::list_themes,
            yryvu_bridge::commands::get_theme_css,
            yryvu_bridge::commands::create_theme_from_template,
            yryvu_bridge::commands::open_themes_folder,
            yryvu_bridge::commands::watch_repo,
            yryvu_bridge::commands::unwatch_repo,
        ])
        .setup(|app| {
            let m = menu::build(app.handle(), &menu::AcceleratorOverrides::new())?;
            app.set_menu(m)?;

            // Register the app handle so the SSH host-key callback can
            // raise a Trust-On-First-Use prompt (#508). Without it an
            // unknown host is refused, never trusted blindly.
            yryvu_bridge::init_ssh_host_verification(app.handle().clone());
            // Git LFS transfers report their progress to the UI (#21).
            yryvu_bridge::init_lfs_progress(app.handle().clone());

            // File watcher for `<config>/themes/` — emits `theme-changed`
            // on edits so the frontend can hot-reload the active theme.
            // Held in app state so the debouncer thread lives as long as
            // the app does.
            match app.path().app_config_dir() {
                Ok(config) => {
                    let themes_dir = config.join("themes");
                    match yryvu_bridge::themes::start_watcher(app.handle().clone(), &themes_dir) {
                        Ok(handle) => {
                            app.manage(handle);
                        }
                        Err(e) => {
                            warn!("failed to start themes watcher: {e}");
                        }
                    }
                }
                Err(e) => warn!("failed to resolve app_config_dir for themes watcher: {e}"),
            }

            // Dev builds are not installed, so the OS has no handler for the
            // scheme until we register it at runtime.
            #[cfg(any(target_os = "linux", windows))]
            if let Err(e) = app.deep_link().register_all() {
                warn!("failed to register deep-link scheme: {e}");
            }
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                if let Some(url) = urls.first() {
                    match app.state::<PendingLink>().0.lock() {
                        Ok(mut pending) => *pending = Some(url.to_string()),
                        Err(e) => warn!("failed to hold launch deep link: {e}"),
                    }
                }
            }
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                if let Some(url) = event.urls().first() {
                    focus_main(&handle);
                    let _ = handle.emit(DEEP_LINK_EVENT, url.to_string());
                }
            });

            Ok(())
        })
        .on_menu_event(menu::handle_event)
        .build(tauri::generate_context!());

    let app = match result {
        Ok(app) => app,
        Err(e) => {
            error!("error while running tauri application: {e}");
            std::process::exit(1);
        }
    };
    app.run(|_app, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            // Embedded terminal shells and the repo watcher belong to this
            // process; end them instead of leaving them to the OS.
            yryvu_bridge::commands::terminal_sessions().kill_all();
            yryvu_bridge::stop_repo_watcher();
        }
    });
}

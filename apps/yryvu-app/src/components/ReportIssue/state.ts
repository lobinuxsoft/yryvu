// SPDX-License-Identifier: AGPL-3.0-or-later

import { createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

import { tabs } from "../../tabs/state";
import { history } from "../Notifications/store";
import { redact } from "./redact";
import {
  environmentText,
  issueLink,
  type Report,
  type ReportEnvironment,
  reportMarkdown,
} from "./report";

const EMPTY: Report = { title: "", description: "", steps: "", error: "", environment: "" };

/** `opened` and `pasted`: the browser has the form, whole or to paste into. */
type Status = "editing" | "copied" | "opened" | "pasted";

const [open, setOpen] = createSignal(false);
const [report, setReport] = createStore<Report>({ ...EMPTY });
const [status, setStatus] = createSignal<Status>("editing");
const [failure, setFailure] = createSignal("");

export { failure, open, report, status };

export function editReport(field: keyof Report, value: string): void {
  setReport(field, value);
  setStatus("editing");
  setFailure("");
}

export function openReportIssue(): void {
  setFailure("");
  setOpen(true);
  if (!report.environment) void fillEnvironment();
}

async function fillEnvironment(): Promise<void> {
  const [version, env] = await Promise.all([
    getVersion().catch(() => "unknown"),
    invoke<ReportEnvironment>("report_environment").catch(() => null),
  ]);
  if (!report.environment) setReport("environment", environmentText(version, env));
}

/** Closing keeps what was typed, unless the report already left the app. */
export function closeReportIssue(): void {
  setOpen(false);
  if (status() === "opened" || status() === "pasted") setReport({ ...EMPTY });
  setStatus("editing");
}

const lastErrorItem = () => history().find((item) => item.severity === "error");

export const hasLastError = () => lastErrorItem() !== undefined;

/** Folders of the open repositories, and their names. */
function repoNames(): string[] {
  return tabs().flatMap((tab) => {
    if (tab.type !== "REPO") return [];
    const name = tab.repoPath.split(/[/\\]/).filter(Boolean).pop();
    return name ? [tab.repoPath, name] : [tab.repoPath];
  });
}

/** Only on request: an error message can name things that aren't public. */
export function addLastError(): void {
  const item = lastErrorItem();
  if (!item) return;
  const text = redact([item.title, item.message].filter(Boolean).join("\n"), repoNames());
  editReport("error", report.error.trim() ? `${report.error.trimEnd()}\n\n${text}` : text);
}

async function toClipboard(): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(reportMarkdown(report));
    return true;
  } catch (err) {
    setFailure(`Could not copy the report, try again: ${err}`);
    return false;
  }
}

export async function copyReport(): Promise<void> {
  setFailure("");
  if (await toClipboard()) setStatus("copied");
}

export async function openOnGitHub(): Promise<void> {
  setFailure("");
  const { url, mustPaste } = issueLink(report);
  if (mustPaste && !(await toClipboard())) return;
  try {
    await openUrl(url);
    setStatus(mustPaste ? "pasted" : "opened");
  } catch (err) {
    setFailure(`Could not open the browser, use Copy report instead: ${err}`);
  }
}

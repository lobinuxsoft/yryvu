// SPDX-License-Identifier: AGPL-3.0-or-later

import { type JSX, Match, Show, Switch } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";

import { Dialog } from "../Dialog";
import { FEATURE_URL, isComplete, type Report, SECURITY_URL } from "./report";
import {
  addLastError,
  closeReportIssue,
  copyReport,
  editReport,
  failure,
  hasLastError,
  open,
  openOnGitHub,
  report,
  status,
} from "./state";

/// Help → Report an Issue. Everything that would be published is on
/// screen and can be edited; the browser form is what sends it.
export function ReportIssueDialog() {
  return (
    // Mounted on open, so Dialog moves the focus to the first field.
    <Show when={open()}>
      <ReportForm />
    </Show>
  );
}

function Area(props: {
  field: Exclude<keyof Report, "title">;
  label: string;
  rows: number;
  placeholder?: string;
  children?: JSX.Element;
}) {
  const id = () => `report-issue-${props.field}`;
  return (
    <div class="dialog__field">
      <label for={id()}>{props.label}</label>
      <textarea
        id={id()}
        rows={props.rows}
        value={report[props.field]}
        placeholder={props.placeholder}
        onInput={(e) => editReport(props.field, e.currentTarget.value)}
      />
      {props.children}
    </div>
  );
}

function ReportForm() {
  const sent = () => status() === "opened" || status() === "pasted";

  return (
    <Dialog
      open
      title="Report an issue"
      size="wide"
      bodyClass="report-issue"
      dismissOnBackdrop={false}
      onClose={closeReportIssue}
      footer={
        <>
          <div class="report-issue__status" role="status">
            <Switch>
              <Match when={failure()}>
                <span class="report-issue__failure">{failure()}</span>
              </Match>
              <Match when={status() === "copied"}>Report copied.</Match>
              <Match when={status() === "opened"}>
                Review the form in your browser and press Create there.
              </Match>
              <Match when={status() === "pasted"}>
                Too long for a link, so it was copied. Paste it into the form in your
                browser.
              </Match>
            </Switch>
          </div>
          <button class="dialog__btn" type="button" data-dismiss onClick={closeReportIssue}>
            {sent() ? "Done" : "Cancel"}
          </button>
          <button
            class="dialog__btn"
            type="button"
            disabled={!isComplete(report)}
            onClick={() => void copyReport()}
          >
            Copy report
          </button>
          <button
            class="dialog__btn dialog__btn--primary"
            type="button"
            disabled={!isComplete(report)}
            onClick={() => void openOnGitHub()}
          >
            {sent() ? "Open again" : "Continue on GitHub"}
          </button>
        </>
      }
    >
      <p class="report-issue__intro">
        This opens a filled-in form in your browser. You need a GitHub account to post it, and
        nothing is published until you do. <strong>Issues are public</strong>, so leave out
        anything private.
      </p>

      <div class="dialog__field">
        <label for="report-issue-title">Title</label>
        <input
          id="report-issue-title"
          type="text"
          value={report.title}
          placeholder="The problem in one line"
          onInput={(e) => editReport("title", e.currentTarget.value)}
        />
      </div>
      <Area
        field="description"
        label="What happened"
        rows={3}
        placeholder="What you saw, and what you expected instead"
      />
      <Area
        field="steps"
        label="Steps to make it happen again"
        rows={3}
        placeholder={"1. Open a repository\n2. …\nIf it happened only once, say so."}
      />
      <Area field="error" label="Error message (optional)" rows={3}>
        <Show when={hasLastError()}>
          <div class="report-issue__error-row">
            <button class="dialog__btn" type="button" onClick={addLastError}>
              Add the last error
            </button>
            <span class="dialog__field-hint">
              Hides paths, addresses and quoted names. Check that nothing private is left.
            </span>
          </div>
        </Show>
      </Area>
      <Area field="environment" label="Your system" rows={4}>
        <p class="dialog__field-hint">Yryvu filled this in. Edit or delete what you don't want to share.</p>
      </Area>

      <p class="report-issue__other">
        <button
          class="report-issue__link"
          type="button"
          onClick={() => void openUrl(FEATURE_URL)}
        >
          Suggest a feature
        </button>
        <button
          class="report-issue__link"
          type="button"
          onClick={() => void openUrl(SECURITY_URL)}
        >
          How to report a security problem
        </button>
      </p>
    </Dialog>
  );
}

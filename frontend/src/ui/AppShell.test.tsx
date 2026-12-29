import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { APP_VERSION } from "../generated/version";
import { createFakeFileProvider } from "../platform/fake";
import {
  cloneJson,
  createRichPlacesDoc,
  createValidPlacesDoc,
  findChild,
  makeBookmark,
  makeOpaque,
  makeSeparator,
} from "../schema/places/fixtures/builders";
import { MINIMAL_PLACES_BACKUP_JSON } from "../schema/places/fixtures/minimal";

function minimalAppProvider() {
  return createFakeFileProvider();
}

function richAppProvider() {
  return createFakeFileProvider({ sampleContent: JSON.stringify(createRichPlacesDoc()) });
}

async function openMinimalApp(user: ReturnType<typeof userEvent.setup>) {
  render(<App provider={minimalAppProvider()} />);
  await screen.findByTestId("app-shell");
  await user.click(screen.getByTestId("toolbar-open"));
  await waitFor(() => expect(screen.getByTestId("status-message")).toHaveTextContent("Opened"));
}

async function openRichApp(user: ReturnType<typeof userEvent.setup>) {
  render(<App provider={richAppProvider()} />);
  await screen.findByTestId("app-shell");
  await user.click(screen.getByTestId("toolbar-open"));
  await waitFor(() => expect(screen.getByTestId("status-message")).toHaveTextContent("Opened"));
}

function expandLeft(user: ReturnType<typeof userEvent.setup>, rowId: string) {
  const row = screen.getByTestId(`tree-row-left-${rowId}`);
  const chevron = within(row).getByRole("button");
  fireEvent.pointerDown(chevron, { button: 0 });
  return row;
}

function selectRow(pane: "left" | "right", rowId: string, init: Record<string, unknown> = {}) {
  const row = screen.getByTestId(`tree-row-${pane}-${rowId}`);
  fireEvent.pointerDown(row, { button: 0, pointerId: 1, ...init });
  fireEvent.pointerUp(row, { button: 0, pointerId: 1, ...init });
  return row;
}

describe("Milestone 3 application shell", () => {
  it("renders the shell chrome in the empty state with synced disabled states", async () => {
    render(<App provider={minimalAppProvider()} />);
    await screen.findByTestId("app-shell");
    expect(screen.getByRole("menubar")).toBeInTheDocument();
    expect(screen.getByTestId("menu-trigger-file")).toHaveTextContent("File");
    expect(screen.getByTestId("menu-trigger-help")).toHaveTextContent("Help");
    expect(screen.getByRole("toolbar")).toBeInTheDocument();

    expect(screen.getByTestId("toolbar-open")).toBeEnabled();
    expect(screen.getByTestId("toolbar-save")).toBeDisabled();
    expect(screen.getByTestId("toolbar-save-as")).toBeDisabled();
    expect(screen.getByTestId("toolbar-about")).toBeEnabled();

    expect(screen.getByTestId("pane-left")).toBeInTheDocument();
    expect(screen.getByTestId("pane-right")).toBeInTheDocument();
    expect(screen.getByTestId("splitter")).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByTestId("inspector")).toBeInTheDocument();
    expect(screen.getByTestId("statusbar")).toBeInTheDocument();
    expect(screen.getByTestId("status-message")).toHaveTextContent("Ready");
    expect(screen.getByTestId("status-file")).toHaveTextContent("No file");
    expect(screen.getByTestId("status-selection")).toHaveTextContent("Left: none");
    expect(screen.getAllByTestId("pane-empty-left")).toHaveLength(1);
    expect(screen.getByTestId("inspector-empty")).toHaveTextContent(
      "Select a single item to edit",
    );
    expect(screen.queryByTestId("validation-badge")).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("FBM"));
  });

  it("opens a document and shows friendly built-in labels, stats, counts and title", async () => {
    const user = userEvent.setup();
    await openMinimalApp(user);

    const leftPane = screen.getByTestId("pane-left");
    expect(within(leftPane).getAllByRole("treeitem")).toHaveLength(4);
    expect(within(leftPane).getByRole("treeitem", { name: "Bookmarks Menu" })).toBeInTheDocument();
    expect(within(leftPane).getByRole("treeitem", { name: "Bookmarks Toolbar" })).toBeInTheDocument();
    expect(within(leftPane).getByRole("treeitem", { name: "Other Bookmarks" })).toBeInTheDocument();
    expect(within(leftPane).getByRole("treeitem", { name: "Mobile Bookmarks" })).toBeInTheDocument();
    expect(within(leftPane).queryByText("menu")).not.toBeInTheDocument();

    expect(screen.getByTestId("status-message")).toHaveTextContent(
      "Opened /virtual/bookmarks-2026-12-26.json",
    );
    expect(screen.getByTestId("status-file")).toHaveTextContent("bookmarks-2026-12-26.json");
    expect(screen.getByTestId("status-file").getAttribute("title")).toMatch(
      /^\/virtual\/bookmarks-2026-12-26\.json \(\d[\d,]* bytes\)$/,
    );
    expect(screen.getByTestId("status-counts")).toHaveTextContent(
      "9 nodes · 6 folders · 2 bookmarks · 1 separator",
    );
    expect(screen.getByTestId("toolbar-save")).toBeDisabled();
    expect(screen.getByTestId("toolbar-save-as")).toBeEnabled();
    expect(screen.queryByTestId("dirty-marker")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(document.title).toBe("FBM — bookmarks-2026-12-26.json"),
    );
  });

  it("expands chevrons without selecting and keeps pane expansion independent", async () => {
    const user = userEvent.setup();
    await openMinimalApp(user);
    const menuRow = screen.getByTestId("tree-row-left-menu________");
    const chevron = within(menuRow).getByRole("button", { name: "Expand Bookmarks Menu" });
    fireEvent.pointerDown(chevron, { button: 0 });

    const leftPane = screen.getByTestId("pane-left");
    const rightPane = screen.getByTestId("pane-right");
    expect(within(leftPane).getAllByRole("treeitem")).toHaveLength(6);
    expect(within(leftPane).getByText("Mozilla Firefox")).toBeInTheDocument();
    expect(within(leftPane).getByText("Separator")).toBeInTheDocument();
    expect(within(rightPane).getAllByRole("treeitem")).toHaveLength(4);
    expect(screen.getByTestId("inspector-empty")).toBeInTheDocument();
    expect(menuRow).not.toHaveAttribute("data-selected", "true");
    expect(menuRow).not.toHaveAttribute("data-cursor", "true");

    // Double-clicking a container toggles it.
    const folderRow = within(leftPane).getByText("Mozilla Firefox").closest(".tree-row") as HTMLElement;
    fireEvent.doubleClick(folderRow);
    expect(within(leftPane).getByText("Firefox Help & Tips")).toBeInTheDocument();
    expect(within(rightPane).queryByText("Firefox Help & Tips")).not.toBeInTheDocument();

    // Collapsing again works through the chevron.
    const collapse = within(menuRow).getByRole("button", { name: "Collapse Bookmarks Menu" });
    fireEvent.pointerDown(collapse, { button: 0 });
    expect(within(leftPane).getAllByRole("treeitem")).toHaveLength(4);
  });

  it("handles single, range and toggle selection, multi inspector state, active pane and status", async () => {
    const user = userEvent.setup();
    await openRichApp(user);
    expandLeft(user, "menu________");
    const left = screen.getByTestId("pane-left");

    selectRow("left", "aaaaaaaaaaaa");
    expect(screen.getByTestId("tree-row-left-aaaaaaaaaaaa")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("tree-row-left-aaaaaaaaaaaa")).toHaveAttribute("data-cursor", "true");
    expect(screen.getByTestId("status-selection")).toHaveTextContent("Left: 1 selected");
    expect(screen.getByTestId("inspector-title")).toHaveValue("Zebra");
    expect(screen.getByTestId("inspector-title")).not.toHaveAttribute("readonly");
    expect(screen.getByTestId("inspector-uri")).toHaveValue("https://example.com/zebra");
    expect(screen.getByTestId("inspector-tags")).toHaveValue("");
    expect(screen.getByTestId("inspector-tags-chip-alpha")).toHaveTextContent("alpha");
    expect(screen.getByTestId("inspector-tags-chip-work")).toHaveTextContent("work");
    expect(within(left).getByTestId("tree-row-left-menu________")).not.toHaveAttribute(
      "data-selected",
      "true",
    );

    // Shift-click range from current anchor (aaaaaaaaaaaa) to ffffffffffff.
    selectRow("left", "ffffffffffff", { shiftKey: true });
    expect(screen.getByTestId("status-selection")).toHaveTextContent("Left: 4 selected");
    expect(screen.getByTestId("inspector-multi")).toHaveTextContent("4 items selected");
    expect(screen.queryByTestId("inspector-title")).not.toBeInTheDocument();

    // Toggle one off and back on.
    selectRow("left", "ssssssssssss", { ctrlKey: true });
    expect(screen.getByTestId("status-selection")).toHaveTextContent("Left: 3 selected");
    // New active pane on selecting in right pane.
    selectRow("right", "toolbar_____");
    expect(screen.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("pane-left")).not.toHaveAttribute("data-active");
    expect(screen.getByTestId("status-selection")).toHaveTextContent("Right: 1 selected");
    expect(screen.getByTestId("inspector-title")).toHaveValue("Bookmarks Toolbar");
    expect(screen.getByTestId("inspector-title")).toHaveValue("Bookmarks Toolbar"); // friendly label
  });

  it("shows separator and opaque badges and read-only inspector states", async () => {
    const doc = cloneJson(createValidPlacesDoc()) as Record<string, unknown>;
    const menu = findChild(doc, "menu________")!;
    (menu.children as unknown[]).push(
      makeSeparator({ guid: "sepbadge1234", index: 1, id: 901 }),
      makeOpaque({ guid: "opaqueaaaaaa", title: "Mystery", index: 2, id: 900 }),
    );
    const user = userEvent.setup();
    render(<App provider={createFakeFileProvider({ sampleContent: JSON.stringify(doc) })} />);
    await screen.findByTestId("app-shell");
    await user.click(screen.getByTestId("toolbar-open"));
    await waitFor(() => expect(screen.getByTestId("status-message")).toHaveTextContent("Opened"));
    expandLeft(user, "menu________");
    const left = screen.getByTestId("pane-left");
    expect(within(left).getByText("unknown")).toBeInTheDocument();
    expect(within(left).getByText("Separator")).toBeInTheDocument();
    selectRow("left", "opaqueaaaaaa");
    expect(screen.getByTestId("inspector-type")).toHaveTextContent("Unknown (read-only)");
    expect(screen.getByTestId("inspector-title")).toHaveValue("Mystery");
    selectRow("left", "sepbadge1234");
    expect(screen.getByTestId("inspector-type")).toHaveTextContent("Separator");
    expect(screen.getByTestId("inspector-title")).toHaveValue("");
  });

  it("exposes Extra fields and Advanced sections for a bookmark with unknown data", async () => {
    const user = userEvent.setup();
    await openRichApp(user);
    expandLeft(user, "menu________");
    expandLeft(user, "ffffffffffff");
    selectRow("left", "cccccccccccc");
    expect(screen.getByTestId("inspector-title")).toHaveValue("Nested");
    const extra = screen.getByTestId("inspector-extra-fields");
    expect(extra).toHaveTextContent("unknownField");
    expect(screen.getByText("Advanced")).toBeInTheDocument();
    expect(screen.getByText("cccccccccccc")).toBeInTheDocument();
    expect(screen.getByTestId("inspector-type")).toHaveTextContent("Bookmark");
  });

  it("reconciles collapse in the UI and reopens inspector on single selection", async () => {
    const user = userEvent.setup();
    await openRichApp(user);
    expandLeft(user, "menu________");
    expandLeft(user, "ffffffffffff");
    selectRow("left", "cccccccccccc");
    expect(screen.getByTestId("inspector-title")).toHaveValue("Nested");

    // Collapse inspector manually, then select a single node to reopen.
    await user.click(screen.getByTestId("inspector-toggle"));
    expect(screen.getByTestId("inspector")).toHaveAttribute("data-open", "false");
    expect(screen.queryByTestId("inspector-body")).not.toBeInTheDocument();
    selectRow("left", "dddddddddddd");
    expect(screen.getByTestId("inspector")).toHaveAttribute("data-open", "true");
    expect(screen.getByTestId("inspector-title")).toHaveValue("alpha");

    // Select the hidden descendant again, then collapse its folder via chevron.
    selectRow("left", "cccccccccccc");
    const folderRow = screen.getByTestId("tree-row-left-ffffffffffff");
    fireEvent.pointerDown(within(folderRow).getByRole("button"), { button: 0 });
    expect(screen.queryByTestId("tree-row-left-cccccccccccc")).not.toBeInTheDocument();
    expect(screen.getByTestId("tree-row-left-ffffffffffff")).toHaveAttribute("data-cursor", "true");
    expect(screen.getByTestId("inspector-empty")).toBeInTheDocument();
  });

  it("supports tree keyboard navigation, selection and Tab pane switching", async () => {
    const user = userEvent.setup();
    await openMinimalApp(user);
    expandLeft(user, "menu________");
    selectRow("left", "menu________");

    await user.keyboard("{ArrowDown}");
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute("data-cursor", "true");
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute("data-selected", "true");

    await user.keyboard("{ArrowRight}");
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute("data-expanded", "true");
    await user.keyboard("{ArrowRight}");
    expect(screen.getByTestId("tree-row-left-h0AbCdEfGh12")).toHaveAttribute("data-cursor", "true");
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute("data-cursor", "true");
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute(
      "data-expanded",
      "false",
    );

    await user.keyboard("{Enter}");
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute("data-expanded", "true");
    await user.keyboard(" ");
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).not.toHaveAttribute(
      "data-selected",
      "true",
    );
    await user.keyboard(" ");
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute("data-selected", "true");
    await user.keyboard("{Control>}a{/Control}");
    expect(screen.getByTestId("status-selection")).toHaveTextContent("Left: 7 selected");
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("status-selection")).toHaveTextContent("Left: none");
    expect(screen.getByTestId("inspector-empty")).toBeInTheDocument();
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toHaveAttribute("data-cursor", "true");

    await user.keyboard("{Tab}");
    expect(screen.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("status-selection")).toHaveTextContent("Right: none");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByTestId("pane-right").querySelector('[role="tree"]'),
      ),
    );
    await user.keyboard("{Tab}");
    expect(screen.getByTestId("pane-left")).toHaveAttribute("data-active", "true");
  });

  it("supports F2 focus-title, menu keyboard navigation and disabled-state sync", async () => {
    const user = userEvent.setup();
    await openRichApp(user);
    expandLeft(user, "menu________");
    selectRow("left", "aaaaaaaaaaaa");

    // F2 opens inspector (if collapsed) and focuses the title field.
    await user.click(screen.getByTestId("inspector-toggle"));
    expect(screen.getByTestId("inspector")).toHaveAttribute("data-open", "false");
    const leftTree = screen.getByTestId("pane-left").querySelector('[role="tree"]') as HTMLElement;
    leftTree.focus();
    await user.keyboard("{F2}");
    await waitFor(() =>
      expect(screen.getByTestId("inspector")).toHaveAttribute("data-open", "true"),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("inspector-title")),
    );

    // Menu keyboard: open File, skip disabled Save, move to Save As, switch to Help, activate About.
    const fileTrigger = screen.getByTestId("menu-trigger-file");
    fileTrigger.focus();
    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("menu-item-file.open")),
    );
    expect(screen.getByTestId("menu-item-file.save")).toBeDisabled();
    expect(screen.getByTestId("menu-item-file.saveAs")).toBeEnabled();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByTestId("menu-item-file.saveAs"));
    await user.keyboard("{ArrowRight}");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("menu-item-help.about")),
    );
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("about-dialog")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId("about-ok"));
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("about-dialog")).not.toBeInTheDocument();

    // Escape closes an open menu and restores focus to its trigger.
    fileTrigger.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByTestId("menu-file")).toBeInTheDocument());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("menu-item-file.open")),
    );
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("menu-file")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(fileTrigger);

    // Outside click closes menu.
    await user.click(fileTrigger);
    await waitFor(() => expect(screen.getByTestId("menu-file")).toBeInTheDocument());
    fireEvent.pointerDown(screen.getByTestId("workspace"));
    expect(screen.queryByTestId("menu-file")).not.toBeInTheDocument();
  });

  it("opens About from the toolbar, closes via OK/backdrop and traps focus", async () => {
    const user = userEvent.setup();
    render(<App provider={minimalAppProvider()} />);
    await screen.findByTestId("app-shell");
    await user.click(screen.getByTestId("toolbar-about"));
    const dialog = screen.getByTestId("about-dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent("FBM");
    expect(dialog).toHaveTextContent(`Version ${APP_VERSION}`);
    expect(dialog).toHaveTextContent("MIT License");
    expect(document.activeElement).toBe(screen.getByTestId("about-ok"));
    await user.keyboard("{Tab}");
    expect(document.activeElement).toBe(screen.getByTestId("about-ok"));
    await user.click(screen.getByTestId("about-ok"));
    expect(screen.queryByTestId("about-dialog")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("toolbar-about"));
    fireEvent.pointerDown(screen.getByTestId("about-backdrop"));
    expect(screen.queryByTestId("about-dialog")).not.toBeInTheDocument();
  });

  it("shows validation badge, opens the validation panel, and auto-clears status messages", async () => {
    vi.useFakeTimers();
    try {
      const content = JSON.stringify(createRichPlacesDoc());
      const base = createFakeFileProvider({ sampleContent: content });
      const provider = {
        ...base,
        openStartup: async () => ({
          path: "/virtual/rich.json",
          content,
          fingerprint: {
            size: content.length,
            mtime: "2026-12-26T12:00:00Z",
            sha256: "0".repeat(64),
          },
        }),
      };
      render(<App provider={provider} />);
      for (let i = 0; i < 6 && !screen.queryByTestId("app-shell"); i += 1) {
        await act(async () => {
          await Promise.resolve();
        });
      }
      expect(screen.getByTestId("status-message")).toHaveTextContent(/Opened \/virtual\/rich\.json/);
      const badge = screen.getByTestId("validation-badge");
      expect(badge).toHaveTextContent(/warning/);
      fireEvent.click(badge);
      const panel = screen.getByTestId("validation-panel");
      expect(panel).toHaveTextContent("Validation");
      expect(panel).toHaveTextContent("non-canonical-tags");
      expect(panel).toHaveTextContent("unknown-field");
      fireEvent.click(screen.getByTestId("validation-close"));
      expect(screen.queryByTestId("validation-panel")).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.getByTestId("status-message")).toHaveTextContent("Ready");
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets the splitter resize via keyboard and reset by double-click", async () => {
    render(<App provider={minimalAppProvider()} />);
    await screen.findByTestId("app-shell");
    const splitter = screen.getByTestId("splitter");
    expect(splitter).toHaveAttribute("aria-valuenow", "50");
    fireEvent.keyDown(splitter, { key: "ArrowRight" });
    expect(splitter).toHaveAttribute("aria-valuenow", "52");
    fireEvent.keyDown(splitter, { key: "ArrowLeft" });
    expect(splitter).toHaveAttribute("aria-valuenow", "50");
    fireEvent.keyDown(splitter, { key: "End" });
    expect(splitter).toHaveAttribute("aria-valuenow", "50");
    fireEvent.keyDown(splitter, { key: "ArrowRight" });
    fireEvent.doubleClick(splitter);
    expect(splitter).toHaveAttribute("aria-valuenow", "50");
  });

  it("sorts folders from the context menu with target highlight, keyboard access and undo", async () => {
    const user = userEvent.setup();
    await openRichApp(user);
    expandLeft(user, "menu________");
    selectRow("left", "aaaaaaaaaaaa");
    const leftPane = screen.getByTestId("pane-left");
    const order = () =>
      Array.from(leftPane.querySelectorAll('[data-testid^="tree-row-left-"]')).map((row) =>
        row.getAttribute("data-row-id"),
      );
    const originalOrder = [
      "menu________",
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
      "toolbar_____",
      "unfiled_____",
      "mobile______",
    ];
    const sortedOrder = [
      "menu________",
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "ffffffffffff",
      "dddddddddddd",
      "bbbbbbbbbbbb",
      "toolbar_____",
      "unfiled_____",
      "mobile______",
    ];
    expect(order()).toEqual(originalOrder);

    const menuRow = screen.getByTestId("tree-row-left-menu________");
    expect(fireEvent.contextMenu(menuRow, { clientX: 120, clientY: 80 })).toBe(false);
    expect(screen.getByTestId("context-menu")).toBeInTheDocument();
    expect(screen.getByTestId("context-menu-new-folder")).toBeEnabled();
    expect(screen.getByTestId("context-menu-sort")).toBeEnabled();
    await waitFor(() =>
      expect(screen.getByTestId("context-menu-new-folder")).toHaveFocus(),
    );
    // Right-click highlights the target row without changing selection.
    expect(menuRow).toHaveAttribute("data-context-target", "true");
    expect(menuRow).not.toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("tree-row-left-aaaaaaaaaaaa")).toHaveAttribute(
      "data-selected",
      "true",
    );
    expect(screen.getByTestId("status-selection")).toHaveTextContent("Left: 1 selected");

    await user.click(screen.getByTestId("context-menu-sort"));
    expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    expect(menuRow).not.toHaveAttribute("data-context-target");
    expect(screen.getByTestId("status-message")).toHaveTextContent(
      "Sorted 'Bookmarks Menu' — 4 items in 2 sections",
    );
    expect(screen.getByTestId("dirty-marker")).toBeInTheDocument();
    expect(order()).toEqual(sortedOrder);
    expect(screen.getByTestId("tree-row-left-aaaaaaaaaaaa")).toHaveAttribute(
      "data-selected",
      "true",
    );
    expect(screen.getByTestId("tree-row-left-aaaaaaaaaaaa")).toHaveAttribute(
      "data-cursor",
      "true",
    );

    await user.keyboard("{Control>}z{/Control}");
    expect(screen.getByTestId("status-message")).toHaveTextContent("Undo: Sort");
    expect(order()).toEqual(originalOrder);
    expect(screen.getByTestId("tree-row-left-aaaaaaaaaaaa")).toHaveAttribute(
      "data-selected",
      "true",
    );
    expect(screen.queryByTestId("dirty-marker")).not.toBeInTheDocument();

    // Shift+F10 on the focused folder row opens the menu on the keyboard anchor.
    selectRow("left", "menu________");
    await user.keyboard("{Shift>}{F10}{/Shift}");
    expect(screen.getByTestId("context-menu")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("context-menu-new-folder")).toHaveFocus(),
    );
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    expect(leftPane.querySelector('[role="tree"]')).toHaveFocus();

    // Folder without a sortable section shows the item disabled; outside click closes.
    const unfiledRow = screen.getByTestId("tree-row-left-unfiled_____");
    expect(fireEvent.contextMenu(unfiledRow, { clientX: 50, clientY: 60 })).toBe(false);
    expect(screen.getByTestId("context-menu-sort")).toBeDisabled();
    fireEvent.pointerDown(screen.getByTestId("workspace"));
    expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();

    // Right-click on a leaf suppresses the native menu and opens both non-folder commands.
    const leafRow = screen.getByTestId("tree-row-left-aaaaaaaaaaaa");
    expect(fireEvent.contextMenu(leafRow, { clientX: 50, clientY: 60 })).toBe(false);
    expect(screen.getByTestId("context-menu-open")).toBeEnabled();
    expect(screen.getByTestId("context-menu-add-separator")).toBeEnabled();
  });

  it("edits title/uri/tags with chip editor, inline validation, warnings, revert and undo", async () => {
    const user = userEvent.setup();
    await openRichApp(user);
    expandLeft(user, "menu________");
    selectRow("left", "aaaaaaaaaaaa");

    const title = screen.getByTestId("inspector-title");
    expect(title).not.toHaveAttribute("readonly");
    await user.clear(title);
    await user.type(title, "Draft");
    expect(title).toHaveValue("Draft");
    expect(screen.getByTestId("toolbar-save")).toBeEnabled();
    await user.keyboard("{Escape}");
    expect(title).toHaveValue("Zebra");
    expect(screen.getByTestId("toolbar-save")).toBeDisabled();
    expect(screen.queryByTestId("dirty-marker")).not.toBeInTheDocument();

    await user.clear(title);
    await user.type(title, "New Zebra");
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("status-message")).toHaveTextContent("Updated title");
    expect(title).toHaveValue("New Zebra");
    expect(screen.getByTestId("dirty-marker")).toBeInTheDocument();

    // Move focus out of the input before global undo shortcuts are available.
    await user.click(screen.getByTestId("tree-row-left-aaaaaaaaaaaa"));
    await user.keyboard("{Control>}z{/Control}");
    expect(screen.getByTestId("status-message")).toHaveTextContent("Undo: Edit title");
    expect(screen.getByTestId("inspector-title")).toHaveValue("Zebra");
    expect(screen.queryByTestId("dirty-marker")).not.toBeInTheDocument();

    const uri = screen.getByTestId("inspector-uri");
    await user.clear(uri);
    await user.type(uri, "not a uri");
    expect(screen.getByTestId("inspector-uri-error")).toHaveTextContent(/scheme|whitespace/i);
    expect(screen.getByTestId("toolbar-save-as")).toBeDisabled();
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("status-message")).not.toHaveTextContent("Updated uri");
    // Attempting Save while an invalid draft remains focuses the offending field.
    await user.click(screen.getByTestId("tree-row-left-aaaaaaaaaaaa"));
    await user.keyboard("{Control>}s{/Control}");
    expect(screen.getByTestId("status-message")).toHaveTextContent(
      /Save blocked: fix invalid uri/,
    );
    await waitFor(() => expect(uri).toHaveFocus());
    await user.keyboard("{Escape}");
    expect(uri).toHaveValue("https://example.com/zebra");
    expect(screen.queryByTestId("inspector-uri-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("toolbar-save-as")).toBeEnabled();

    await user.clear(uri);
    await user.type(uri, "ftp://example.com/file");
    expect(screen.getByTestId("inspector-uri-warning")).toHaveTextContent(/uncommon/i);
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("status-message")).toHaveTextContent("Updated uri");
    expect(screen.getByTestId("status-message")).toHaveTextContent(/warning/i);

    const tagsInput = screen.getByTestId("inspector-tags");
    expect(tagsInput).toHaveValue("");
    await user.type(tagsInput, "zeta");
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("inspector-tags-chip-zeta")).toHaveTextContent("zeta");
    await user.type(tagsInput, " beta");
    await user.keyboard(",");
    expect(screen.getByTestId("inspector-tags-chip-beta")).toBeInTheDocument();
    await user.keyboard("{Enter}");
    const chipOrder = Array.from(
      screen.getByTestId("inspector-tags-chips").querySelectorAll(".tag-chip"),
    ).map((chip) => chip.getAttribute("data-testid"));
    expect(chipOrder).toEqual([
      "inspector-tags-chip-alpha",
      "inspector-tags-chip-beta",
      "inspector-tags-chip-work",
      "inspector-tags-chip-zeta",
    ]);

    await user.type(tagsInput, "alpha");
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("inspector-tags-error")).toHaveTextContent(/duplicate/i);
    await user.keyboard("{Escape}");
    expect(tagsInput).toHaveValue("");
    expect(screen.queryByTestId("inspector-tags-error")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove tag work" }));
    expect(screen.queryByTestId("inspector-tags-chip-work")).not.toBeInTheDocument();

    await user.click(tagsInput);
    await user.keyboard("{Backspace}");
    expect(screen.queryByTestId("inspector-tags-chip-zeta")).not.toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(screen.queryByTestId("inspector-tags-chip-zeta")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("tree-row-left-aaaaaaaaaaaa"));
    await user.keyboard("{Control>}z{/Control}");
    expect(screen.getByTestId("inspector-tags-chip-zeta")).toBeInTheDocument();

    for (const tag of ["alpha", "beta", "work", "zeta"]) {
      await user.click(screen.getByRole("button", { name: `Remove tag ${tag}` }));
    }
    expect(screen.getByTestId("inspector-tags-chips")).toHaveTextContent("No tags");
  });

  it("repairs raw occurrences with targeted edits, explicit offers and repair undo/redo", async () => {
    const doc = cloneJson(createValidPlacesDoc()) as Record<string, unknown>;
    const menu = findChild(doc, "menu________")!;
    const bm = (menu.children as Record<string, unknown>[])[0];
    delete bm.guid;
    delete bm.id;
    bm.uri = "not a uri";
    bm.tags = "a,,b";
    const user = userEvent.setup();
    render(<App provider={createFakeFileProvider({ sampleContent: JSON.stringify(doc) })} />);
    await screen.findByTestId("app-shell");
    await user.click(screen.getByTestId("toolbar-open"));
    await waitFor(() =>
      expect(screen.getByTestId("status-message")).toHaveTextContent(/repair mode/i),
    );

    expect(screen.getByTestId("repair-panel")).toBeInTheDocument();
    expect(screen.getByTestId("repair-heading")).toHaveTextContent(/Repair mode — \d+ errors/);
    const issues = screen.getByTestId("repair-issues");
    expect(issues).toHaveTextContent("missing-guid");
    expect(issues).toHaveTextContent("missing-id");
    expect(issues).toHaveTextContent("invalid-uri");
    expect(issues).toHaveTextContent("invalid-tags");
    expect(screen.getByTestId("toolbar-save-as")).toBeDisabled();
    expect(screen.getByTestId("repair-inspector")).toBeInTheDocument();
    expect(screen.getByTestId("repair-occurrence-path")).toBeInTheDocument();

    // Occurrence tree expand/collapse.
    expect(screen.getAllByRole("treeitem")).toHaveLength(9);
    const rootRow = screen.getByTestId("repair-occurrence-occ-0");
    await user.click(within(rootRow).getByRole("button"));
    expect(screen.getAllByRole("treeitem")).toHaveLength(1);
    await user.click(within(rootRow).getByRole("button"));
    expect(screen.getAllByRole("treeitem")).toHaveLength(9);

    // Targeted raw URI edit with inline validation.
    const repairUri = screen.getByTestId("repair-uri");
    expect(repairUri).toHaveValue("not a uri");
    expect(screen.getByTestId("repair-uri-error")).toBeInTheDocument();
    await user.clear(repairUri);
    await user.type(repairUri, "https://fixed.example/");
    expect(screen.queryByTestId("repair-uri-error")).not.toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("status-message")).toHaveTextContent("Updated uri");
    expect(screen.getByTestId("repair-issues")).not.toHaveTextContent("invalid-uri");

    // Explicit repair offer + repair-mode undo/redo via keyboard shortcuts.
    await user.click(screen.getByRole("button", { name: /Apply repair:.*guid/i }));
    expect(screen.getByTestId("repair-issues")).not.toHaveTextContent("missing-guid");
    await user.keyboard("{Control>}z{/Control}");
    expect(screen.getByTestId("status-message")).toHaveTextContent(/^Undo:/);
    expect(screen.getByTestId("repair-issues")).toHaveTextContent("missing-guid");
    await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    expect(screen.getByTestId("status-message")).toHaveTextContent(/^Redo:/);
    expect(screen.getByTestId("repair-issues")).not.toHaveTextContent("missing-guid");

    await user.click(screen.getByRole("button", { name: /Apply repair: Canonicalize tags/i }));
    expect(screen.getByTestId("repair-issues")).not.toHaveTextContent("invalid-tags");

    await user.click(screen.getByRole("button", { name: /Apply repair:.*id/i }));
    await waitFor(() =>
      expect(screen.queryByTestId("repair-panel")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("pane-left")).toBeInTheDocument();
    expect(screen.getByTestId("status-message")).toHaveTextContent(/Repair complete/i);
    expect(screen.queryByTestId("repair-status")).not.toBeInTheDocument();
    expect(screen.getByTestId("status-counts")).toHaveTextContent("9 nodes");

    expandLeft(user, "menu________");
    const bookmarkRow = within(screen.getByTestId("pane-left"))
      .getByText("Menu bookmark")
      .closest(".tree-row") as HTMLElement;
    fireEvent.pointerDown(bookmarkRow, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(bookmarkRow, { button: 0, pointerId: 1 });
    expect(screen.getByTestId("inspector-uri")).toHaveValue("https://fixed.example/");
    expect(screen.getByTestId("inspector-tags-chip-a")).toHaveTextContent("a");
    expect(screen.getByTestId("inspector-tags-chip-b")).toHaveTextContent("b");
  });

  it("saves same-path via toolbar, clears dirty state and handles external-change conflicts", async () => {
    const provider = createFakeFileProvider();
    const user = userEvent.setup();
    render(<App provider={provider} />);
    await screen.findByTestId("app-shell");
    await user.click(screen.getByTestId("toolbar-open"));
    await waitFor(() =>
      expect(screen.getByTestId("status-message")).toHaveTextContent("Opened"),
    );
    expandLeft(user, "menu________");
    selectRow("left", "KqtHyRpn9LM4");
    const title = screen.getByTestId("inspector-title");
    await user.clear(title);
    await user.type(title, "Edited");
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("dirty-marker")).toBeInTheDocument();
    expect(screen.getByTestId("toolbar-save")).toBeEnabled();

    await user.click(screen.getByTestId("toolbar-save"));
    expect(screen.getByTestId("status-message")).toHaveTextContent(
      "Saved /virtual/bookmarks-2026-12-26.json",
    );
    expect(screen.queryByTestId("dirty-marker")).not.toBeInTheDocument();
    expect(screen.getByTestId("toolbar-save")).toBeDisabled();
    expect(provider.debug.saved).toHaveLength(1);
    expect(provider.debug.backups).toHaveLength(1);
    expect(provider.debug.backups[0].content).toBe(MINIMAL_PLACES_BACKUP_JSON);

    // External change: cancel keeps dirty state; reload replaces the document.
    await user.clear(title);
    await user.type(title, "Again");
    await user.keyboard("{Enter}");
    const external = JSON.stringify(createRichPlacesDoc());
    provider.debug.writeExternalContent("/virtual/bookmarks-2026-12-26.json", external);
    await user.click(screen.getByTestId("toolbar-save"));
    expect(screen.getByTestId("save-conflict-dialog")).toHaveAttribute(
      "data-kind",
      "external-change",
    );
    expect(screen.getByTestId("save-conflict-reload")).toBeInTheDocument();
    await user.click(screen.getByTestId("save-conflict-cancel"));
    expect(screen.queryByTestId("save-conflict-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("dirty-marker")).toBeInTheDocument();
    expect(provider.debug.saved).toHaveLength(1);

    await user.click(screen.getByTestId("toolbar-save"));
    await user.click(screen.getByTestId("save-conflict-reload"));
    await waitFor(() =>
      expect(screen.getByTestId("status-message")).toHaveTextContent(
        /Opened \/virtual\/bookmarks-2026-12-26\.json/,
      ),
    );
    expect(screen.queryByTestId("save-conflict-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("dirty-marker")).not.toBeInTheDocument();
    expect(provider.debug.saved).toHaveLength(1);
  });

  it("handles Save As overwrite confirmation and dirty prompts for open and quit", async () => {
    const provider = createFakeFileProvider();
    const user = userEvent.setup();
    render(<App provider={provider} />);
    await screen.findByTestId("app-shell");
    await user.click(screen.getByTestId("toolbar-open"));
    await waitFor(() =>
      expect(screen.getByTestId("status-message")).toHaveTextContent("Opened"),
    );
    expandLeft(user, "menu________");
    selectRow("left", "KqtHyRpn9LM4");
    const title = screen.getByTestId("inspector-title");
    await user.clear(title);
    await user.type(title, "Copy Edit");
    await user.keyboard("{Enter}");

    const existingPath = "/virtual/existing.json";
    provider.debug.writeExternalContent(existingPath, '{"existing":true}');
    provider.debug.setNextSavePath(existingPath);
    await user.click(screen.getByTestId("toolbar-save-as"));
    expect(screen.getByTestId("save-conflict-dialog")).toHaveAttribute(
      "data-kind",
      "target-exists",
    );
    expect(screen.queryByTestId("save-conflict-reload")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("save-conflict-overwrite"));
    await waitFor(() =>
      expect(screen.queryByTestId("save-conflict-dialog")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("status-message")).toHaveTextContent(
      `Saved 2-space indented copy to ${existingPath}`,
    );
    expect(screen.queryByTestId("dirty-marker")).not.toBeInTheDocument();
    expect(provider.debug.backups).toHaveLength(1);
    expect(provider.debug.backups[0]).toMatchObject({
      sourcePath: existingPath,
      content: '{"existing":true}',
    });
    await waitFor(() => expect(document.title).toBe("FBM — existing.json"));

    // Dirty Open prompt: Cancel stays; Discard reloads the originally opened sample.
    await user.clear(screen.getByTestId("inspector-title"));
    await user.type(screen.getByTestId("inspector-title"), "Dirty Open");
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("dirty-marker")).toBeInTheDocument();
    await user.click(screen.getByTestId("toolbar-open"));
    expect(screen.getByTestId("unsaved-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("unsaved-message")).toHaveTextContent(
      /existing\.json.*before opening another file/,
    );
    expect(screen.getByTestId("unsaved-save")).toHaveFocus();
    await user.click(screen.getByTestId("unsaved-cancel"));
    expect(screen.queryByTestId("unsaved-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("dirty-marker")).toBeInTheDocument();

    await user.click(screen.getByTestId("toolbar-open"));
    await user.click(screen.getByTestId("unsaved-discard"));
    await waitFor(() =>
      expect(screen.getByTestId("status-message")).toHaveTextContent(
        /Opened \/virtual\/bookmarks-2026-12-26\.json/,
      ),
    );
    expect(screen.queryByTestId("unsaved-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("dirty-marker")).not.toBeInTheDocument();
    expect(provider.debug.openedPaths).toHaveLength(2);

    // Dirty Quit prompt via File menu; Discard completes fake quit.
    expandLeft(user, "menu________");
    selectRow("left", "KqtHyRpn9LM4");
    await user.clear(screen.getByTestId("inspector-title"));
    await user.type(screen.getByTestId("inspector-title"), "Dirty Quit");
    await user.keyboard("{Enter}");
    await user.click(screen.getByTestId("menu-trigger-file"));
    await user.click(screen.getByTestId("menu-item-file.quit"));
    expect(screen.getByTestId("unsaved-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("unsaved-message")).toHaveTextContent(/before quitting/);
    await user.click(screen.getByTestId("unsaved-discard"));
    expect(screen.queryByTestId("unsaved-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("status-message")).toHaveTextContent("Quit requested");
  });

  it("bundles light/dark theme tokens locally", () => {
    const css = readFileSync(resolve(process.cwd(), "src/ui/tokens.css"), "utf8");
    expect(css).toContain(":root");
    expect(css).toContain("--bg:");
    expect(css).toContain("--surface:");
    expect(css).toContain("--accent:");
    expect(css).toContain(":root[data-theme=\"light\"]");
    expect(css).toContain(":root[data-theme=\"dark\"]");
    expect(css).toContain("--row-height:");
    expect(css).toContain("--font-size-ui: 14px;");
    expect(css).toContain("font-size: var(--font-size-ui);");
    expect(css).not.toMatch(/font-size: 13px/);
    expect(css).not.toMatch(/https?:\/\//);
    expect(MINIMAL_PLACES_BACKUP_JSON).toContain("root________");
  });
});

describe("Delete operation", () => {
  function largeDeleteProvider() {
    const doc = cloneJson(createRichPlacesDoc()) as Record<string, unknown>;
    const menu = findChild(doc, "menu________")!;
    const folder = findChild(menu, "ffffffffffff")!;
    const referrer = findChild(menu, "aaaaaaaaaaaa")!;
    referrer.uri = "place:parent=ffffffffffff&queryType=1";
    const children = folder.children as unknown[];
    for (let index = 0; index < 9; index += 1) {
      children.push(
        makeBookmark({
          guid: `bulk${String(index).padStart(8, "0")}`,
          title: `Bulk ${index}`,
          uri: `https://example.com/bulk-${index}`,
          index: children.length,
          id: 100 + index,
        }),
      );
    }
    return createFakeFileProvider({ sampleContent: JSON.stringify(doc) });
  }

  async function openLargeDeleteApp(user: ReturnType<typeof userEvent.setup>) {
    render(<App provider={largeDeleteProvider()} />);
    await screen.findByTestId("app-shell");
    await user.click(screen.getByTestId("toolbar-open"));
    await waitFor(() => expect(screen.getByTestId("status-message")).toHaveTextContent("Opened"));
  }

  async function requestLargeDelete(user: ReturnType<typeof userEvent.setup>) {
    if (!screen.queryByTestId("tree-row-left-ffffffffffff")) {
      expandLeft(user, "menu________");
    }
    if (!screen.queryByTestId("tree-row-left-cccccccccccc")) {
      expandLeft(user, "ffffffffffff");
    }
    selectRow("left", "ffffffffffff");
    const tree = screen.getByTestId("pane-left").querySelector('[role="tree"]') as HTMLElement;
    tree.focus();
    fireEvent.keyDown(tree, { key: "Delete" });
    await screen.findByTestId("delete-confirm-dialog");
    return tree;
  }

  it("suppresses repeated Delete, immediately deletes a small subtree and undoes it", async () => {
    const user = userEvent.setup();
    await openMinimalApp(user);
    expandLeft(user, "menu________");
    expandLeft(user, "KqtHyRpn9LM4");
    selectRow("left", "KqtHyRpn9LM4");
    const tree = screen.getByTestId("pane-left").querySelector('[role="tree"]') as HTMLElement;
    tree.focus();

    fireEvent.keyDown(tree, { key: "Delete", repeat: true });
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toBeInTheDocument();
    fireEvent.keyDown(tree, { key: "Delete", repeat: false });
    expect(screen.queryByTestId("tree-row-left-KqtHyRpn9LM4")).not.toBeInTheDocument();
    expect(screen.queryByTestId("tree-row-left-h0AbCdEfGh12")).not.toBeInTheDocument();
    expect(screen.getByTestId("status-message").textContent).toBe(
      'Deleted "Mozilla Firefox" (2 nodes) — Ctrl+Z to undo',
    );
    await waitFor(() => expect(tree).toHaveFocus());

    fireEvent.keyDown(tree, { key: "z", ctrlKey: true });
    expect(screen.getByTestId("tree-row-left-KqtHyRpn9LM4")).toBeInTheDocument();
    expect(screen.getByTestId("tree-row-left-h0AbCdEfGh12")).toBeInTheDocument();
    expect(screen.getByTestId("status-message")).toHaveTextContent("Undo: Delete");
  });

  it("blocks global keys while the large-delete dialog is open and supports every cancel path", async () => {
    const user = userEvent.setup();
    await openLargeDeleteApp(user);
    const tree = await requestLargeDelete(user);
    expect(screen.getByTestId("delete-confirm-summary")).toHaveTextContent(
      "This will delete 1 item (11 nodes including descendants).",
    );
    expect(screen.getByTestId("delete-confirm-breakdown")).toHaveTextContent(
      "Kind breakdown: 1 folder, 10 bookmarks.",
    );
    expect(screen.getByTestId("delete-confirm-warning")).toHaveTextContent(
      "Warning: 1 smart bookmark references a removed node",
    );
    expect(screen.getByTestId("delete-cancel")).toHaveFocus();

    fireEvent.keyDown(window, { key: "Delete" });
    expect(screen.getAllByTestId("delete-confirm-dialog")).toHaveLength(1);
    expect(screen.getByTestId("tree-row-left-ffffffffffff")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId("delete-confirm-dialog"), { key: "Escape" });
    expect(screen.queryByTestId("delete-confirm-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("tree-row-left-ffffffffffff")).toBeInTheDocument();
    await waitFor(() => expect(tree).toHaveFocus());

    await requestLargeDelete(user);
    fireEvent.click(screen.getByTestId("delete-cancel"));
    expect(screen.queryByTestId("delete-confirm-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("tree-row-left-ffffffffffff")).toBeInTheDocument();

    await requestLargeDelete(user);
    fireEvent.pointerDown(screen.getByTestId("delete-confirm-backdrop"));
    expect(screen.queryByTestId("delete-confirm-dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("tree-row-left-ffffffffffff")).toBeInTheDocument();
  });

  it("confirms a large delete with exact warning status and restored tree focus", async () => {
    const user = userEvent.setup();
    await openLargeDeleteApp(user);
    const tree = await requestLargeDelete(user);
    fireEvent.click(screen.getByTestId("delete-confirm"));
    expect(screen.queryByTestId("delete-confirm-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("tree-row-left-ffffffffffff")).not.toBeInTheDocument();
    expect(screen.queryByTestId("tree-row-left-cccccccccccc")).not.toBeInTheDocument();
    expect(screen.getByTestId("tree-row-left-aaaaaaaaaaaa")).toBeInTheDocument();
    expect(screen.getByTestId("status-message").textContent).toBe(
      'Deleted "File 2" (11 nodes) — Ctrl+Z to undo — Warning: 1 smart bookmark references a removed node through a place: parent query; the reference was left unchanged.',
    );
    await waitFor(() => expect(tree).toHaveFocus());
  });

  it("does not delete from text inputs or with modified Delete shortcuts", async () => {
    const user = userEvent.setup();
    await openRichApp(user);
    expandLeft(user, "menu________");
    selectRow("left", "aaaaaaaaaaaa");
    const input = screen.getByTestId("inspector-title");
    input.focus();
    fireEvent.keyDown(input, { key: "Delete" });
    expect(input).toHaveValue("Zebra");
    expect(screen.getByTestId("tree-row-left-aaaaaaaaaaaa")).toBeInTheDocument();

    const tree = screen.getByTestId("pane-left").querySelector('[role="tree"]') as HTMLElement;
    tree.focus();
    fireEvent.keyDown(tree, { key: "Delete", shiftKey: true });
    fireEvent.keyDown(tree, { key: "Delete", ctrlKey: true });
    fireEvent.keyDown(tree, { key: "Delete", altKey: true });
    expect(screen.getByTestId("tree-row-left-aaaaaaaaaaaa")).toBeInTheDocument();
  });

  it("keeps locked-only selections unchanged and prevents the disabled Delete default", async () => {
    const user = userEvent.setup();
    await openMinimalApp(user);
    selectRow("left", "menu________");
    const tree = screen.getByTestId("pane-left").querySelector('[role="tree"]') as HTMLElement;
    tree.focus();
    expect(fireEvent.keyDown(tree, { key: "Delete" })).toBe(false);
    expect(screen.getByTestId("tree-row-left-menu________")).toBeInTheDocument();
    expect(screen.queryByTestId("delete-confirm-dialog")).not.toBeInTheDocument();
  });

  it("accepts Backspace for tree deletion on macOS", async () => {
    const originalPlatform = Object.getOwnPropertyDescriptor(navigator, "platform");
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      get: () => "MacIntel",
    });
    try {
      const user = userEvent.setup();
      await openMinimalApp(user);
      expandLeft(user, "menu________");
      selectRow("left", "KqtHyRpn9LM4");
      const tree = screen.getByTestId("pane-left").querySelector('[role="tree"]') as HTMLElement;
      tree.focus();
      fireEvent.keyDown(tree, { key: "Backspace" });
      expect(screen.queryByTestId("tree-row-left-KqtHyRpn9LM4")).not.toBeInTheDocument();
      expect(screen.getByTestId("status-message").textContent).toBe(
        'Deleted "Mozilla Firefox" (2 nodes) — Cmd+Z to undo',
      );
    } finally {
      if (originalPlatform) Object.defineProperty(navigator, "platform", originalPlatform);
      else Reflect.deleteProperty(navigator, "platform");
    }
  });
});

describe("Preferences dialog", () => {
  it("opens from the File menu with group boxes, presets, radios and focus management", async () => {
    const user = userEvent.setup();
    render(<App provider={minimalAppProvider()} />);
    await screen.findByTestId("app-shell");
    expect(screen.queryByTestId("toolbar-preferences")).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("toolbar").flatMap((toolbar) => within(toolbar).getAllByRole("button")).length,
    ).toBe(4);

    const fileTrigger = screen.getByTestId("menu-trigger-file");
    await user.click(fileTrigger);
    const item = screen.getByTestId("menu-item-preferences.open");
    expect(item).toHaveTextContent("Preferences…");
    expect(item).toHaveTextContent("Ctrl+,");
    expect(item).toBeEnabled();
    // File menu order: Open, Save, Save As, Preferences, Quit.
    const fileMenu = screen.getByTestId("menu-file");
    const labels = within(fileMenu)
      .getAllByRole("menuitem")
      .map((entry) => entry.querySelector(".menu-item-label")?.textContent);
    expect(labels).toEqual(["Open…", "Save", "Save As…", "Preferences…", "Quit"]);

    await user.click(item);
    const dialog = screen.getByTestId("preferences-dialog");
    expect(dialog).toHaveAttribute("role", "dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby", "preferences-title");
    expect(screen.getByRole("heading", { name: "Preferences" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Appearance" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "File saving" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();

    const select = screen.getByLabelText("UI font size") as HTMLSelectElement;
    expect(document.activeElement).toBe(select);
    expect(select).toHaveValue("14");
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      "Small (12 px)",
      "Compact (13 px)",
      "Default (14 px)",
      "Large (16 px)",
      "Extra large (18 px)",
    ]);
    const themeSelect = screen.getByLabelText("Theme") as HTMLSelectElement;
    expect(themeSelect).toHaveValue("system");
    expect(Array.from(themeSelect.options).map((option) => option.textContent)).toEqual([
      "System",
      "Light",
      "Dark",
    ]);
    expect(screen.getByTestId("preferences-preview")).toHaveTextContent(
      "Preview: Bookmarks Menu · 5,190 nodes",
    );

    const indented = screen.getByTestId("preferences-save-format-indented");
    const linearized = screen.getByTestId("preferences-save-format-linearized");
    expect(indented).toBeChecked();
    expect(linearized).not.toBeChecked();
    expect(screen.getByRole("radiogroup", { name: "File saving" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Applies to future saves. Changing this does not rewrite or mark the current document as modified.",
      ),
    ).toBeInTheDocument();

    // Focus trap cycles font select -> theme select -> checked radio -> Close -> font select.
    await user.keyboard("{Tab}");
    expect(document.activeElement).toBe(themeSelect);
    await user.keyboard("{Tab}");
    expect(document.activeElement).toBe(indented);
    await user.keyboard("{Tab}");
    expect(document.activeElement).toBe(screen.getByTestId("preferences-close"));
    await user.keyboard("{Tab}");
    expect(document.activeElement).toBe(select);
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(document.activeElement).toBe(screen.getByTestId("preferences-close"));

    await user.click(screen.getByTestId("preferences-close"));
    expect(screen.queryByTestId("preferences-dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(fileTrigger);

    // The shortcut still works while focus is restored on the File menu trigger.
    await user.keyboard("{Control>},{/Control}");
    expect(screen.getByTestId("preferences-dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("preferences-dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(fileTrigger);

    // Escape and backdrop close, restoring focus to the opener.
    const toolbarOpen = screen.getByTestId("toolbar-open");
    toolbarOpen.focus();
    await user.keyboard("{Control>},{/Control}");
    expect(screen.getByTestId("preferences-dialog")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId("preferences-font-size"));
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("preferences-dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(toolbarOpen);

    toolbarOpen.focus();
    await user.keyboard("{Control>},{/Control}");
    fireEvent.pointerDown(screen.getByTestId("preferences-backdrop"));
    expect(screen.queryByTestId("preferences-dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(toolbarOpen);
  });

  it("applies changes live, persists them and suppresses global shortcuts while open", async () => {
    const provider = createFakeFileProvider();
    const user = userEvent.setup();
    render(<App provider={provider} />);
    await screen.findByTestId("app-shell");
    await user.click(screen.getByTestId("toolbar-open"));
    await waitFor(() => expect(screen.getByTestId("status-message")).toHaveTextContent("Opened"));

    expect(document.documentElement.style.getPropertyValue("--font-size-ui")).toBe("14px");
    expect(document.documentElement.style.getPropertyValue("--row-height")).toBe("26px");

    await user.keyboard("{Control>},{/Control}");
    const dialog = screen.getByTestId("preferences-dialog");
    const select = screen.getByTestId("preferences-font-size") as HTMLSelectElement;
    await user.selectOptions(select, "18");
    expect(select).toHaveValue("18");
    expect(document.documentElement.style.getPropertyValue("--font-size-ui")).toBe("18px");
    expect(document.documentElement.style.getPropertyValue("--row-height")).toBe("33px");
    await waitFor(() => {
      expect(JSON.parse(provider.debug.readPreferences()!).appearance.fontSize).toBe(18);
    });

    // Theme applies live and persists; explicit dark/light override the OS.
    await user.selectOptions(screen.getByTestId("preferences-theme"), "dark");
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    await waitFor(() => {
      expect(JSON.parse(provider.debug.readPreferences()!).appearance.theme).toBe("dark");
    });
    await user.selectOptions(screen.getByTestId("preferences-theme"), "light");
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    await waitFor(() => {
      expect(JSON.parse(provider.debug.readPreferences()!).appearance.theme).toBe("light");
    });

    await user.click(screen.getByTestId("preferences-save-format-linearized"));
    expect(screen.getByTestId("preferences-save-format-linearized")).toBeChecked();
    expect(screen.getByTestId("preferences-save-format-indented")).not.toBeChecked();
    await waitFor(() => {
      expect(JSON.parse(provider.debug.readPreferences()!).save.format).toBe("linearized");
    });
    expect(screen.queryByTestId("dirty-marker")).not.toBeInTheDocument();
    expect(document.title).toBe("FBM — bookmarks-2026-12-26.json");

    // Global shortcuts are blocked while the modal is open.
    const openedBefore = provider.debug.openedPaths.length;
    await user.keyboard("{Control>}o{/Control}");
    expect(provider.debug.openedPaths).toHaveLength(openedBefore);
    expect(screen.getByTestId("preferences-dialog")).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    expect(screen.queryByTestId("unsaved-dialog")).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("preferences-dialog")).not.toBeInTheDocument();
  });

  it("shows persistence errors inline, keeps session values and clears on later success", async () => {
    const provider = createFakeFileProvider();
    const user = userEvent.setup();
    render(<App provider={provider} />);
    await screen.findByTestId("app-shell");
    provider.debug.failNextPreferencesSave();

    await user.keyboard("{Control>},{/Control}");
    const select = screen.getByTestId("preferences-font-size") as HTMLSelectElement;
    await user.selectOptions(select, "16");
    await waitFor(() =>
      expect(screen.getByTestId("preferences-error")).toHaveTextContent(
        /Could not save preferences/,
      ),
    );
    expect(select).toHaveValue("16");
    expect(screen.getByTestId("status-message")).toHaveTextContent(
      /Could not save preferences/,
    );

    // Error persists across close/reopen until a successful save.
    await user.click(screen.getByTestId("preferences-close"));
    await user.keyboard("{Control>},{/Control}");
    expect(screen.getByTestId("preferences-error")).toHaveTextContent(
      /Could not save preferences/,
    );
    expect(screen.getByTestId("preferences-font-size")).toHaveValue("16");

    await user.click(screen.getByTestId("preferences-save-format-linearized"));
    await waitFor(() =>
      expect(screen.queryByTestId("preferences-error")).not.toBeInTheDocument(),
    );
    const saved = JSON.parse(provider.debug.readPreferences()!);
    expect(saved.appearance.fontSize).toBe(16);
    expect(saved.save.format).toBe("linearized");
  });

  it("resizes the inspector sidebar via its handle and keyboard with a capped max width", async () => {
    render(<App provider={minimalAppProvider()} />);
    await screen.findByTestId("app-shell");
    const resizer = screen.getByTestId("inspector-resizer");
    const inspector = screen.getByTestId("inspector");

    expect(resizer).toHaveAttribute("aria-valuemin", "260");
    expect(resizer).toHaveAttribute("aria-valuemax", "520");
    expect(resizer).toHaveAttribute("aria-valuenow", "300");
    expect(inspector.style.width).toBe("300px");

    // Pointer drag left widens the inspector (workspace width is unknown in jsdom -> hard cap).
    fireEvent.pointerDown(resizer, { button: 0, clientX: 500 });
    fireEvent.pointerMove(window, { clientX: 400 });
    fireEvent.pointerUp(window);
    expect(resizer).toHaveAttribute("aria-valuenow", "400");
    expect(inspector.style.width).toBe("400px");

    // Clamped at the 520px hard cap.
    fireEvent.pointerDown(resizer, { button: 0, clientX: 500 });
    fireEvent.pointerMove(window, { clientX: -600 });
    fireEvent.pointerUp(window);
    expect(resizer).toHaveAttribute("aria-valuenow", "520");
    expect(inspector.style.width).toBe("520px");

    // Clamped at the 260px minimum.
    fireEvent.pointerDown(resizer, { button: 0, clientX: 500 });
    fireEvent.pointerMove(window, { clientX: 2000 });
    fireEvent.pointerUp(window);
    expect(resizer).toHaveAttribute("aria-valuenow", "260");
    expect(inspector.style.width).toBe("260px");

    // Double-click resets to the 300px default.
    fireEvent.doubleClick(resizer);
    expect(resizer).toHaveAttribute("aria-valuenow", "300");

    // Keyboard: ArrowLeft widens, Shift+ArrowRight narrows, Home resets.
    fireEvent.keyDown(resizer, { key: "ArrowLeft" });
    expect(resizer).toHaveAttribute("aria-valuenow", "316");
    fireEvent.keyDown(resizer, { key: "ArrowRight", shiftKey: true });
    expect(resizer).toHaveAttribute("aria-valuenow", "284");
    fireEvent.keyDown(resizer, { key: "Home" });
    expect(resizer).toHaveAttribute("aria-valuenow", "300");

    // Collapsing hides the handle; expanding brings it back with the stored width.
    fireEvent.click(screen.getByTestId("inspector-toggle"));
    expect(screen.queryByTestId("inspector-resizer")).not.toBeInTheDocument();
    expect(inspector).toHaveAttribute("data-open", "false");
    fireEvent.click(screen.getByTestId("inspector-toggle"));
    expect(screen.getByTestId("inspector-resizer")).toHaveAttribute("aria-valuenow", "300");
    expect(screen.getByTestId("inspector").style.width).toBe("300px");
  });
});

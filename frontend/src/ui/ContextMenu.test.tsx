import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../App";
import { createFakeFileProvider } from "../platform/fake";
import { isMacPlatform } from "../keys/platform";
import {
  createRichPlacesDoc,
  findChild,
  makeOpaque,
} from "../schema/places/fixtures/builders";

async function renderRichApp(sampleContent = JSON.stringify(createRichPlacesDoc())) {
  const user = userEvent.setup();
  const provider = createFakeFileProvider({ sampleContent });
  render(<App provider={provider} />);
  await screen.findByTestId("app-shell");
  await user.click(screen.getByTestId("toolbar-open"));
  await waitFor(() => expect(screen.getByTestId("status-message")).toHaveTextContent("Opened"));
  return { user, provider };
}

function expand(pane: "left" | "right", rowId: string) {
  const row = screen.getByTestId(`tree-row-${pane}-${rowId}`);
  fireEvent.pointerDown(within(row).getByRole("button"), { button: 0 });
}

function select(pane: "left" | "right", rowId: string) {
  const row = screen.getByTestId(`tree-row-${pane}-${rowId}`);
  fireEvent.pointerDown(row, { button: 0, pointerId: 1 });
  fireEvent.pointerUp(row, { button: 0, pointerId: 1 });
}

function rightClick(pane: "left" | "right", rowId: string) {
  fireEvent.contextMenu(screen.getByTestId(`tree-row-${pane}-${rowId}`), {
    clientX: 50,
    clientY: 60,
  });
}

function leftRowIds() {
  return Array.from(
    screen.getByTestId("pane-left").querySelectorAll('[data-testid^="tree-row-left-"]'),
  ).map((row) => row.getAttribute("data-row-id"));
}

describe("non-folder context menu components", () => {
  it("navigates multiple items and inserts consecutive separators below bookmarks and separators", async () => {
    const { user } = await renderRichApp();
    expand("left", "menu________");
    rightClick("left", "aaaaaaaaaaaa");
    const open = screen.getByTestId("context-menu-open");
    const add = screen.getByTestId("context-menu-add-separator");
    await waitFor(() => expect(open).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expect(add).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(open).toHaveFocus();
    await user.keyboard("{End}");
    expect(add).toHaveFocus();
    await user.keyboard("{Home}");
    expect(open).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(add).toHaveFocus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument());
    const rowsAfterFirst = leftRowIds();
    const firstId = rowsAfterFirst[2];
    expect(rowsAfterFirst.slice(1, 5)).toEqual([
      "aaaaaaaaaaaa",
      firstId,
      "ssssssssssss",
      "bbbbbbbbbbbb",
    ]);
    expect(screen.getByTestId(`tree-row-left-${firstId}`)).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("status-message")).toHaveTextContent(
      `Added separator below "Zebra" — ${isMacPlatform() ? "Cmd+Z" : "Ctrl+Z"} to undo`,
    );

    rightClick("left", "ssssssssssss");
    const separatorOpen = screen.getByTestId("context-menu-open");
    const separatorAdd = screen.getByTestId("context-menu-add-separator");
    expect(separatorOpen).toBeDisabled();
    const reasonId = separatorOpen.getAttribute("aria-describedby");
    expect(reasonId).toBeTruthy();
    expect(document.getElementById(reasonId!)).toHaveTextContent("Only bookmarks");
    await waitFor(() => expect(separatorAdd).toHaveFocus());
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument());
    const rowsAfterSecond = leftRowIds();
    expect(rowsAfterSecond.slice(1, 6)).toEqual([
      "aaaaaaaaaaaa",
      firstId,
      "ssssssssssss",
      rowsAfterSecond[4],
      "bbbbbbbbbbbb",
    ]);
    expect(rowsAfterSecond[4]).not.toBe(firstId);
    expect(rowsAfterSecond[4]).not.toBe("ssssssssssss");
  });

  it("commits valid URI drafts on blur and precisely gates invalid, other-target, and place URIs", async () => {
    const { user, provider } = await renderRichApp();
    expand("left", "menu________");
    select("left", "aaaaaaaaaaaa");
    const uri = screen.getByTestId("inspector-uri");
    await user.clear(uri);
    await user.type(uri, "https://example.com/edited?a=1&b=2");
    rightClick("left", "aaaaaaaaaaaa");
    const open = screen.getByTestId("context-menu-open");
    expect(open).toBeEnabled();
    await user.click(open);
    await waitFor(() =>
      expect(provider.debug.firefoxOpened).toEqual(["https://example.com/edited?a=1&b=2"]),
    );
    expect(screen.getByTestId("status-message")).toHaveTextContent("Firefox launch requested");

    // An invalid draft on B does not disable Open for target A.
    select("left", "bbbbbbbbbbbb");
    const otherUri = screen.getByTestId("inspector-uri");
    await user.clear(otherUri);
    await user.type(otherUri, "not a uri");
    rightClick("left", "aaaaaaaaaaaa");
    expect(screen.getByTestId("context-menu-open")).toBeEnabled();
    await user.keyboard("{Escape}");

    // The same invalid draft disables Open when B itself is the target.
    rightClick("left", "bbbbbbbbbbbb");
    expect(screen.getByTestId("context-menu-open")).toBeDisabled();
    expect(screen.getByTestId("context-menu-open")).toHaveAttribute(
      "aria-describedby",
      expect.stringContaining("context-menu-reason-open"),
    );
    await user.keyboard("{Escape}");
    expect(provider.debug.firefoxOpened).toEqual(["https://example.com/edited?a=1&b=2"]);

    // A valid but unsupported place: URI commits, then remains disabled.
    select("left", "bbbbbbbbbbbb");
    const placeUri = screen.getByTestId("inspector-uri");
    await user.clear(placeUri);
    await user.type(placeUri, "place:parent=menu________&queryType=1");
    rightClick("left", "bbbbbbbbbbbb");
    const placeOpen = screen.getByTestId("context-menu-open");
    expect(placeOpen).toBeDisabled();
    const reasonId = placeOpen.getAttribute("aria-describedby");
    expect(document.getElementById(reasonId!)).toHaveTextContent(/smart queries are not supported/);
    expect(provider.debug.firefoxOpened).toEqual(["https://example.com/edited?a=1&b=2"]);
  });

  it("uses the originating pane for cancel/outside close and closes on resize", async () => {
    const { user } = await renderRichApp();
    expand("left", "menu________");
    expand("right", "menu________");
    select("right", "dddddddddddd");
    expect(screen.getByTestId("pane-right")).toHaveAttribute("data-active", "true");

    rightClick("left", "aaaaaaaaaaaa");
    expect(screen.getByTestId("pane-right")).toHaveAttribute("data-active", "true");
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("pane-left")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("pane-left").querySelector('[role="tree"]')).toHaveFocus();

    select("right", "dddddddddddd");
    rightClick("left", "aaaaaaaaaaaa");
    fireEvent.pointerDown(screen.getByTestId("workspace"));
    expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    expect(screen.getByTestId("pane-left")).toHaveAttribute("data-active", "true");

    rightClick("left", "aaaaaaaaaaaa");
    fireEvent(window, new Event("resize"));
    expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
  });

  it("shows both commands on opaque rows with independent availability", async () => {
    const raw = createRichPlacesDoc();
    const menu = findChild(raw, "menu________")!;
    (menu.children as Record<string, unknown>[]).push(
      makeOpaque({ guid: "opaqueaaaaaa", index: 5, id: 19 }),
    );
    await renderRichApp(JSON.stringify(raw));
    expand("left", "menu________");
    rightClick("left", "opaqueaaaaaa");
    expect(screen.getByTestId("context-menu-open")).toBeDisabled();
    expect(screen.getByTestId("context-menu-add-separator")).toBeEnabled();
  });
});

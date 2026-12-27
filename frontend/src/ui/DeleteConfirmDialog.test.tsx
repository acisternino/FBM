import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DeletePlan } from "../model/delete";
import { DeleteConfirmDialog } from "./DeleteConfirmDialog";

const plan: DeletePlan = {
  topIds: ["ffffffffffff"],
  removedIds: ["ffffffffffff", ...Array.from({ length: 10 }, (_, i) => `bulk${i}`)],
  removedCount: 11,
  counts: { folders: 1, bookmarks: 10, separators: 0, opaque: 0 },
  placeReferenceIds: ["aaaaaaaaaaaa"],
  placeReferenceCount: 1,
};

function renderDialog(overrides: Partial<Parameters<typeof DeleteConfirmDialog>[0]> = {}) {
  const onCancel = vi.fn();
  const onConfirm = vi.fn();
  const view = render(
    <DeleteConfirmDialog plan={plan} onCancel={onCancel} onConfirm={onConfirm} {...overrides} />,
  );
  return { onCancel, onConfirm, ...view };
}

describe("DeleteConfirmDialog", () => {
  it("shows normative counts, breakdown, warning and accessible dialog semantics", () => {
    renderDialog();
    const dialog = screen.getByTestId("delete-confirm-dialog");
    expect(dialog).toHaveAttribute("role", "dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby", "delete-confirm-title");
    expect(dialog).toHaveAttribute(
      "aria-describedby",
      "delete-confirm-summary delete-confirm-breakdown delete-confirm-warning delete-confirm-undo",
    );
    expect(screen.getByTestId("delete-confirm-summary")).toHaveTextContent(
      "This will delete 1 item (11 nodes including descendants).",
    );
    expect(screen.getByTestId("delete-confirm-breakdown")).toHaveTextContent(
      "Kind breakdown: 1 folder, 10 bookmarks.",
    );
    expect(screen.getByTestId("delete-confirm-warning")).toHaveTextContent(
      "Warning: 1 smart bookmark references a removed node through a place: parent query; the reference was left unchanged.",
    );
    expect(dialog).toHaveTextContent(
      "You can undo this with Ctrl+Z while it remains in the undo history.",
    );
    expect(screen.getByTestId("delete-cancel")).toHaveFocus();
  });

  it("traps Tab in both directions and confirms through the destructive button", () => {
    const { onCancel, onConfirm } = renderDialog();
    const cancel = screen.getByTestId("delete-cancel");
    const confirm = screen.getByTestId("delete-confirm");
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId("delete-confirm-dialog"), { key: "Tab" });
    expect(confirm).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId("delete-confirm-dialog"), { key: "Tab" });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId("delete-confirm-dialog"), {
      key: "Tab",
      shiftKey: true,
    });
    expect(confirm).toHaveFocus();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("cancels via Escape, Cancel and backdrop", () => {
    const first = renderDialog();
    fireEvent.keyDown(screen.getByTestId("delete-confirm-dialog"), { key: "Escape" });
    expect(first.onCancel).toHaveBeenCalledTimes(1);
    first.unmount();

    const second = renderDialog();
    fireEvent.click(screen.getByTestId("delete-cancel"));
    expect(second.onCancel).toHaveBeenCalledTimes(1);
    second.unmount();

    const third = renderDialog();
    fireEvent.pointerDown(screen.getByTestId("delete-confirm-backdrop"));
    expect(third.onCancel).toHaveBeenCalledTimes(1);
  });

  it("restores connected previous focus when closed", () => {
    const previous = document.createElement("button");
    document.body.appendChild(previous);
    previous.focus();
    const view = renderDialog();
    expect(screen.getByTestId("delete-cancel")).toHaveFocus();
    view.unmount();
    expect(previous).toHaveFocus();
    previous.remove();
  });
});

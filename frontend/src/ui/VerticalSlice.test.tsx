import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createFakeFileProvider, FAKE_COPY_PATH, FAKE_SAMPLE_PATH } from "../platform/fake";
import {
  MINIMAL_PLACES_BACKUP,
  MINIMAL_PLACES_NODE_COUNT,
} from "../schema/places/fixtures/minimal";
import App from "../App";

describe("Milestone 1 vertical slice UI", () => {
  it("opens the fake document, shows the raw node count, and saves a 2-space indented copy", async () => {
    const user = userEvent.setup();
    const provider = createFakeFileProvider();
    render(<App provider={provider} />);

    expect(screen.getByTestId("empty-hint")).toBeInTheDocument();
    expect(screen.getByTestId("save-copy-button")).toBeDisabled();

    await user.click(screen.getByTestId("open-button"));

    await waitFor(() => {
      expect(screen.getByTestId("node-count")).toHaveTextContent(String(MINIMAL_PLACES_NODE_COUNT));
    });
    expect(screen.getByTestId("file-path")).toHaveTextContent(FAKE_SAMPLE_PATH);
    expect(screen.getByTestId("file-sha256")).toHaveTextContent(/^[0-9a-f]{64}$/);
    expect(screen.getByTestId("save-copy-button")).toBeEnabled();
    expect(screen.getByTestId("status")).toHaveTextContent(`Opened ${FAKE_SAMPLE_PATH}`);

    await user.click(screen.getByTestId("save-copy-button"));

    await waitFor(() => {
      expect(screen.getByTestId("saved-path")).toHaveTextContent(FAKE_COPY_PATH);
    });
    expect(provider.debug.saved).toHaveLength(1);
    expect(provider.debug.saved[0].path).toBe(FAKE_COPY_PATH);
    const expected = JSON.stringify(MINIMAL_PLACES_BACKUP, null, 2) + "\n";
    expect(provider.debug.saved[0].content).toBe(expected);
    expect(JSON.parse(provider.debug.saved[0].content)).toEqual(MINIMAL_PLACES_BACKUP);
  });

  it("shows an error and does not enable Save when parsing fails", async () => {
    const user = userEvent.setup();
    const provider = createFakeFileProvider({ sampleContent: "{not json" });
    render(<App provider={provider} />);

    await user.click(screen.getByTestId("open-button"));

    await waitFor(() => {
      expect(screen.getByTestId("parse-error")).toBeInTheDocument();
    });
    expect(screen.getByTestId("save-copy-button")).toBeDisabled();
  });

  it("toggles the DnD risk spike panel", async () => {
    const user = userEvent.setup();
    render(<App provider={createFakeFileProvider()} />);

    expect(screen.queryByTestId("dnd-spike")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("toggle-spike-button"));
    expect(screen.getByTestId("dnd-spike")).toBeInTheDocument();
    expect(screen.getByTestId("spike-custom")).toBeInTheDocument();
  });
});

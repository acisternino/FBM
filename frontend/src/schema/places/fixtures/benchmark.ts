function bookmark(index: number, id: number, position: number) {
  return {
    guid: `b${String(index).padStart(11, "0")}`,
    title: `Bookmark ${index}`,
    uri: `https://example.com/${index}`,
    index: position,
    dateAdded: 1000,
    lastModified: 1000,
    id,
    typeCode: 1,
    type: "text/x-moz-place",
  };
}

function folder(guid: string, title: string, index: number, id: number, children: unknown[]) {
  return {
    guid,
    title,
    index,
    dateAdded: 1000,
    lastModified: 1000,
    id,
    typeCode: 2,
    type: "text/x-moz-place-container",
    children,
  };
}

/** Synthetic valid 20k-node document for the Milestone 3 benchmark harness. */
export function build20kDoc(): Record<string, unknown> {
  // 1 root + 4 builtins + 3 extra builtin children + 15 chain folders + 19,977 bookmarks = 20,000 nodes.
  let deepest: Record<string, unknown> = folder(
    `f${String(15).padStart(11, "0")}`,
    "Chain 15",
    0,
    5000 + 15,
    Array.from({ length: 19977 }, (_, i) => bookmark(i, 10000 + i, i)),
  );
  for (let i = 14; i >= 1; i -= 1) {
    deepest = folder(
      `f${String(i).padStart(11, "0")}`,
      `Chain ${i}`,
      0,
      5000 + i,
      [deepest],
    );
  }
  const menu = {
    guid: "menu________",
    title: "menu",
    index: 0,
    dateAdded: 1000,
    lastModified: 1000,
    id: 2,
    typeCode: 2,
    type: "text/x-moz-place-container",
    root: "bookmarksMenuFolder",
    children: [deepest],
  };
  const toolbar: Record<string, unknown> = folder(
    "toolbar_____",
    "toolbar",
    1,
    3,
    [bookmark(90000, 90001, 0)],
  );
  toolbar.root = "toolbarFolder";
  const unfiled: Record<string, unknown> = folder(
    "unfiled_____",
    "unfiled",
    2,
    4,
    [bookmark(90001, 90002, 0)],
  );
  unfiled.root = "unfiledBookmarksFolder";
  const mobile: Record<string, unknown> = folder(
    "mobile______",
    "mobile",
    3,
    5,
    [bookmark(90002, 90003, 0)],
  );
  mobile.root = "mobileFolder";
  return {
    guid: "root________",
    title: "",
    index: 0,
    dateAdded: 1000,
    lastModified: 1000,
    id: 1,
    typeCode: 2,
    type: "text/x-moz-place-container",
    root: "placesRoot",
    children: [menu, toolbar, unfiled, mobile],
  };
}

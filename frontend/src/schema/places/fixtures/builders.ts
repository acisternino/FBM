/**
 * Test fixture builders for Places documents. These are derived from the
 * observed shape of the real example file (plan §11, §13).
 */
type JsonObject = Record<string, unknown>;

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function makeBookmark(overrides: JsonObject = {}): JsonObject {
  return {
    guid: "bbbbbbbbbbbb",
    title: "Bookmark",
    uri: "https://example.com/",
    index: 0,
    dateAdded: 1000,
    lastModified: 1000,
    id: 10,
    typeCode: 1,
    type: "text/x-moz-place",
    ...overrides,
  };
}

export function makeFolder(overrides: JsonObject = {}): JsonObject {
  return {
    guid: "ffffffffffff",
    title: "Folder",
    index: 0,
    dateAdded: 1000,
    lastModified: 1000,
    id: 20,
    typeCode: 2,
    type: "text/x-moz-place-container",
    ...overrides,
  };
}

export function makeSeparator(overrides: JsonObject = {}): JsonObject {
  return {
    guid: "ssssssssssss",
    title: "",
    index: 0,
    dateAdded: 1000,
    lastModified: 1000,
    id: 30,
    typeCode: 3,
    type: "text/x-moz-place-separator",
    ...overrides,
  };
}

export function makeOpaque(overrides: JsonObject = {}): JsonObject {
  return {
    guid: "oooooooooooo",
    title: "Opaque",
    index: 0,
    dateAdded: 1000,
    lastModified: 1000,
    id: 40,
    typeCode: 99,
    type: "application/x-unknown-place-node",
    ...overrides,
  };
}

export function makeOpaqueWithoutType(overrides: JsonObject = {}): JsonObject {
  const node = makeOpaque(overrides);
  delete node.type;
  delete node.typeCode;
  return node;
}

/** Minimal valid document: 1 root + 4 non-empty built-ins + 4 bookmarks. */
export function createValidPlacesDoc(): JsonObject {
  const menu = makeFolder({
    guid: "menu________",
    title: "menu",
    index: 0,
    id: 2,
    root: "bookmarksMenuFolder",
    children: [
      makeBookmark({
        guid: "aaaaaaaaaaaa",
        title: "Menu bookmark",
        uri: "https://example.com/menu",
        index: 0,
        id: 10,
      }),
    ],
  });
  const toolbar = makeFolder({
    guid: "toolbar_____",
    title: "toolbar",
    index: 1,
    id: 3,
    root: "toolbarFolder",
    children: [
      makeBookmark({
        guid: "bbbbbbbbbbbb",
        title: "Toolbar bookmark",
        uri: "https://example.org/toolbar",
        index: 0,
        id: 11,
      }),
    ],
  });
  const unfiled = makeFolder({
    guid: "unfiled_____",
    title: "unfiled",
    index: 2,
    id: 4,
    root: "unfiledBookmarksFolder",
    children: [
      makeBookmark({
        guid: "cccccccccccc",
        title: "Other bookmark",
        uri: "https://example.net/other",
        index: 0,
        id: 12,
      }),
    ],
  });
  const mobile = makeFolder({
    guid: "mobile______",
    title: "mobile",
    index: 3,
    id: 5,
    root: "mobileFolder",
    children: [
      makeBookmark({
        guid: "dddddddddddd",
        title: "Mobile bookmark",
        uri: "https://example.edu/mobile",
        index: 0,
        id: 13,
      }),
    ],
  });
  return makeFolder({
    guid: "root________",
    title: "",
    index: 0,
    id: 1,
    root: "placesRoot",
    children: [menu, toolbar, unfiled, mobile],
  });
}

/** A small document with tags, separators, nested folders and a place: URI. */
export function createRichPlacesDoc(): JsonObject {
  return makeFolder({
    guid: "root________",
    title: "",
    index: 0,
    id: 1,
    root: "placesRoot",
    children: [
      makeFolder({
        guid: "menu________",
        title: "menu",
        index: 0,
        id: 2,
        root: "bookmarksMenuFolder",
        children: [
          makeBookmark({
            guid: "aaaaaaaaaaaa",
            title: "Zebra",
            uri: "https://example.com/zebra",
            tags: "work,alpha",
            index: 0,
            id: 10,
          }),
          makeSeparator({ guid: "ssssssssssss", title: "", index: 1, id: 11 }),
          makeBookmark({
            guid: "bbbbbbbbbbbb",
            title: "File 10",
            uri: "place:parent=menu________&queryType=1",
            tags: "alpha,work",
            index: 2,
            id: 12,
          }),
          makeFolder({
            guid: "ffffffffffff",
            title: "File 2",
            index: 3,
            id: 13,
            children: [
              makeBookmark({
                guid: "cccccccccccc",
                title: "Nested",
                uri: "https://example.com/nested",
                index: 0,
                id: 14,
                unknownField: { nested: [1, 2, 3] },
              }),
            ],
          }),
          makeBookmark({
            guid: "dddddddddddd",
            title: "alpha",
            uri: "https://example.com/alpha",
            tags: "work",
            index: 4,
            id: 15,
          }),
        ],
      }),
      makeFolder({
        guid: "toolbar_____",
        title: "toolbar",
        index: 1,
        id: 3,
        root: "toolbarFolder",
        children: [
          makeBookmark({
            guid: "eeeeeeeeeeee",
            title: "Toolbar",
            uri: "https://example.org/",
            index: 0,
            id: 16,
          }),
        ],
      }),
      makeFolder({
        guid: "unfiled_____",
        title: "unfiled",
        index: 2,
        id: 4,
        root: "unfiledBookmarksFolder",
        children: [
          makeBookmark({
            guid: "111111111111",
            title: "Unfiled",
            uri: "https://example.net/",
            index: 0,
            id: 17,
          }),
        ],
      }),
      makeFolder({
        guid: "mobile______",
        title: "mobile",
        index: 3,
        id: 5,
        root: "mobileFolder",
        children: [
          makeBookmark({
            guid: "222222222222",
            title: "Mobile",
            uri: "https://example.edu/",
            index: 0,
            id: 18,
          }),
        ],
      }),
    ],
  });
}

export function findChild(
  parent: JsonObject,
  guid: string,
): JsonObject | undefined {
  const children = parent.children;
  if (!Array.isArray(children)) return undefined;
  return children.find(
    (child): child is JsonObject => child !== null && typeof child === "object" && (child as JsonObject).guid === guid,
  );
}

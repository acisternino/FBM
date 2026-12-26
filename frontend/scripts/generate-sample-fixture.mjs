#!/usr/bin/env node
/**
 * Generates the deterministic, entirely fictional Places backup shared by
 * frontend tests, Go tests, and Firefox restore acceptance.
 *
 * Run from any directory:
 *   node frontend/scripts/generate-sample-fixture.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUTPUT_PATH = fileURLToPath(
  new URL("../../testdata/bookmarks-sample.json", import.meta.url),
);
const TIMESTAMP = 1700000000000000;
const CONTAINER = "text/x-moz-place-container";
const BOOKMARK = "text/x-moz-place";
const SEPARATOR = "text/x-moz-place-separator";

let guidCounter = 0;
let idCounter = 10;
const folders = [];
const bookmarks = [];

function nextGuid() {
  guidCounter += 1;
  return `p${String(guidCounter).padStart(11, "0")}`;
}

function nextId() {
  const id = idCounter;
  idCounter += 3;
  return id;
}

function fixedFolder(guid, title, id, root) {
  const node = {
    guid,
    title,
    index: 0,
    dateAdded: TIMESTAMP,
    lastModified: TIMESTAMP,
    id,
    typeCode: 2,
    type: CONTAINER,
  };
  if (root) node.root = root;
  node.children = [];
  folders.push(node);
  return node;
}

function folder(title) {
  const node = fixedFolder(nextGuid(), title, nextId(), null);
  return node;
}

function bookmark(title, uri) {
  const node = {
    guid: nextGuid(),
    title,
    uri,
    index: 0,
    dateAdded: TIMESTAMP,
    lastModified: TIMESTAMP,
    id: nextId(),
    typeCode: 1,
    type: BOOKMARK,
  };
  bookmarks.push(node);
  return node;
}

function separator() {
  return {
    guid: nextGuid(),
    title: "",
    index: 0,
    dateAdded: TIMESTAMP,
    lastModified: TIMESTAMP,
    id: nextId(),
    typeCode: 3,
    type: SEPARATOR,
  };
}

function add(parent, child) {
  child.index = parent.children.length;
  parent.children.push(child);
  return child;
}

function addBookmarks(parent, count, prefix, separatorIndexes = []) {
  for (let index = 0; index < count; index += 1) {
    const number = String(index + 1).padStart(3, "0");
    add(
      parent,
      bookmark(
        `${prefix} ${number}`,
        `https://example.com/${prefix.toLowerCase().replaceAll(" ", "-")}/${number}`,
      ),
    );
    if (separatorIndexes.includes(index)) add(parent, separator());
  }
}

const root = fixedFolder("root________", "", 1, "placesRoot");
const menu = fixedFolder("menu________", "menu", 2, "bookmarksMenuFolder");
const toolbar = fixedFolder("toolbar_____", "toolbar", 3, "toolbarFolder");
const unfiled = fixedFolder("unfiled_____", "unfiled", 4, "unfiledBookmarksFolder");
const mobile = fixedFolder("mobile______", "mobile", 5, "mobileFolder");
add(root, menu);
add(root, toolbar);
add(root, unfiled);
add(root, mobile);
// A permitted load-time gap: saving normalizes these to 0,1,2,3.
root.children.forEach((child, index) => {
  child.index = [0, 1, 3, 4][index];
});

// Menu: a deep chain, a separator-containing sortable folder, two empty
// folders, and enough direct children to make this the largest subtree.
const depth2 = add(menu, folder("Depth 2"));
const depth3 = add(depth2, folder("Depth 3"));
const depth4 = add(depth3, folder("Depth 4"));
const depth5 = add(depth4, folder("Depth 5"));
add(depth5, bookmark("Depth 6 bookmark", "https://example.com/depth/6"));

const development = add(menu, folder("Development"));
add(development, bookmark("Zebra", "https://example.com/zebra"));
add(development, separator());
add(development, bookmark("alpha", "https://example.com/alpha"));
const file10 = add(development, folder("File 10"));
add(file10, bookmark("Nested", "https://example.com/nested"));
add(development, bookmark("File 2", "https://example.com/file-2"));
add(menu, folder("Empty menu A"));
add(menu, folder("Empty menu B"));
addBookmarks(menu, 170, "Menu bookmark", [20, 55, 90, 125, 160]);

// Toolbar: one empty folder, 17 bookmarks, and one separator.
add(toolbar, folder("Empty toolbar"));
addBookmarks(toolbar, 17, "Toolbar bookmark", [8]);

// Other Bookmarks: two populated folders, one empty folder, 44 bookmarks,
// and two separators.
const unfiledA = add(unfiled, folder("Unfiled A"));
addBookmarks(unfiledA, 2, "Unfiled A bookmark");
const unfiledB = add(unfiled, folder("Unfiled B"));
addBookmarks(unfiledB, 3, "Unfiled B bookmark");
add(unfiled, folder("Empty unfiled"));
addBookmarks(unfiled, 39, "Unfiled bookmark", [10, 25]);

// Mobile: two populated folders, one empty folder, 32 bookmarks, and three
// separators.
const mobileA = add(mobile, folder("Mobile A"));
addBookmarks(mobileA, 1, "Mobile A bookmark");
const mobileB = add(mobile, folder("Mobile B"));
addBookmarks(mobileB, 2, "Mobile B bookmark");
add(mobile, folder("Empty mobile"));
addBookmarks(mobile, 29, "Mobile bookmark", [5, 14, 23]);

// Spread exactly 105 tagged bookmarks through the document (about 39%, as in
// the larger structural model), with canonical sorted CSV values.
const TAGGED_BOOKMARKS = 105;
let taggedSoFar = 0;
bookmarks.forEach((node, index) => {
  const target = Math.floor(((index + 1) * TAGGED_BOOKMARKS) / bookmarks.length);
  if (target === taggedSoFar) return;
  taggedSoFar = target;
  const tags = [
    "alpha,reference",
    "projects,reference",
    "later,reading",
  ];
  node.tags = tags[index % tags.length];
});

// Two icon hints and four Firefox query URIs, all fictional and local-only.
bookmarks[10].iconUri = "https://example.com/icons/bookmark.png";
bookmarks[201].iconUri = "https://example.org/icons/reference.png";
const placeTargets = [development, file10, unfiledA, mobileA];
const placeIndexes = [20, 60, 120, 200];
placeIndexes.forEach((bookmarkIndex, index) => {
  bookmarks[bookmarkIndex].uri =
    `place:parent=${placeTargets[index].guid}&queryType=1`;
});

// Preserve a high-water mark well above the node count to exercise fresh ID
// allocation without reusing gaps.
bookmarks[bookmarks.length - 1].id = 8149;

function ordered(node) {
  const result = {
    guid: node.guid,
    title: node.title,
  };
  if (node.uri !== undefined) result.uri = node.uri;
  if (node.tags !== undefined) result.tags = node.tags;
  if (node.iconUri !== undefined) result.iconUri = node.iconUri;
  Object.assign(result, {
    index: node.index,
    dateAdded: node.dateAdded,
    lastModified: node.lastModified,
    id: node.id,
    typeCode: node.typeCode,
    type: node.type,
  });
  if (node.root) result.root = node.root;
  if (node.children?.length > 0) {
    result.children = node.children.map(ordered);
  }
  return result;
}

const document = ordered(root);
const nodes = [];
function visit(node, depth) {
  nodes.push({ node, depth });
  for (const child of node.children ?? []) visit(child, depth + 1);
}
visit(document, 0);

const kindCounts = { folder: 0, bookmark: 0, separator: 0 };
for (const { node } of nodes) {
  if (node.typeCode === 2) kindCounts.folder += 1;
  else if (node.typeCode === 1) kindCounts.bookmark += 1;
  else if (node.typeCode === 3) kindCounts.separator += 1;
}
const ids = nodes.map(({ node }) => node.id);
const guids = nodes.map(({ node }) => node.guid);
const emptyFolders = nodes.filter(
  ({ node }) => node.typeCode === 2 && !node.children?.length,
).length;
const maxDepth = Math.max(...nodes.map(({ depth }) => depth));
const tagged = nodes.filter(({ node }) => node.tags !== undefined).length;
const icons = nodes.filter(({ node }) => node.iconUri !== undefined).length;
const placeUris = nodes.filter(({ node }) => node.uri?.startsWith("place:")).length;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(nodes.length === 300, `expected 300 nodes, got ${nodes.length}`);
assert(
  kindCounts.folder === 20 &&
    kindCounts.bookmark === 268 &&
    kindCounts.separator === 12,
  `unexpected kind counts: ${JSON.stringify(kindCounts)}`,
);
assert(maxDepth === 6, `expected depth 6, got ${maxDepth}`);
assert(emptyFolders === 5, `expected 5 empty folders, got ${emptyFolders}`);
assert(tagged === TAGGED_BOOKMARKS, `expected 105 tagged bookmarks, got ${tagged}`);
assert(icons === 2, `expected 2 iconUri fields, got ${icons}`);
assert(placeUris === 4, `expected 4 place URIs, got ${placeUris}`);
assert(new Set(ids).size === ids.length, "duplicate numeric IDs");
assert(new Set(guids).size === guids.length, "duplicate GUIDs");
assert(Math.max(...ids) === 8149, "unexpected numeric ID high-water mark");
assert(
  document.children.map((child) => child.index).join(",") === "0,1,3,4",
  "root index gap was not preserved",
);

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(document, null, 2)}\n`);
console.log(
  `Wrote ${OUTPUT_PATH}: ${nodes.length} nodes, depth ${maxDepth}, ${JSON.stringify(kindCounts)}`,
);
console.log(
  `${tagged} tagged bookmarks, ${icons} iconUri fields, ${placeUris} place URIs, ${emptyFolders} empty folders`,
);

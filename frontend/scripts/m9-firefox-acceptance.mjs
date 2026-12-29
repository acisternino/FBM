#!/usr/bin/env node
/**
 * Milestone 9 Firefox restore acceptance test.
 *
 * Generates representative saved outputs from the actual FBM schema/model/save
 * pipeline (edit, move, copy with rewritten place: ref, folder sort with
 * separators, repaired document, linearized single-line save, delete with a
 * surviving dangling place: ref, separator insertion, and empty-folder
 * creation), restores each
 * into a fresh disposable headless Firefox profile via Marionette chrome APIs,
 * exports the restored tree back out of Firefox, and verifies the imported
 * semantics.
 *
 * The sample fixture is only read, never modified. The default is the tracked
 * synthetic testdata/bookmarks-sample.json; FBM_EXAMPLE_PATH can override it.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const SAMPLE_PATH =
  process.env.FBM_EXAMPLE_PATH ??
  fileURLToPath(new URL("../../testdata/bookmarks-sample.json", import.meta.url));
const FIREFOX_BIN = process.env.FIREFOX_BIN ?? "firefox";
const MARIONETTE_PORT = Number(process.env.FBM_MARIONETTE_PORT ?? 2828);
const KEEP = process.argv.includes("--keep");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writePrefs(profileDir) {
  const prefs = [
    ['browser.startup.page', 0],
    ['browser.startup.homepage', 'about:blank'],
    ['startup.homepage_welcome_url', ''],
    ['startup.homepage_welcome_url.additional', ''],
    ['browser.shell.checkDefaultBrowser', false],
    ['datareporting.policy.dataSubmissionEnabled', false],
    ['toolkit.telemetry.enabled', false],
    ['app.update.enabled', false],
    ['browser.aboutwelcome.enabled', false],
    ['browser.bookmarks.restore_default_bookmarks', false],
    ['marionette.port', MARIONETTE_PORT],
  ];
  const text = prefs
    .map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`)
    .join("\n");
  fs.writeFileSync(path.join(profileDir, "user.js"), `${text}\n`);
}

function canConnect(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port }, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
    socket.setTimeout(400, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function waitForPort(port, child, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Firefox exited early with code ${child.exitCode}`);
    }
    if (await canConnect(port)) return;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for Firefox Marionette port ${port}`);
}

function createMarionetteClient(socket) {
  let buffer = Buffer.alloc(0);
  let nextId = 0;
  const pending = new Map();

  function readMessages() {
    while (true) {
      const colon = buffer.indexOf(0x3a);
      if (colon === -1) return;
      const length = Number(buffer.subarray(0, colon).toString("ascii"));
      if (!Number.isInteger(length) || length < 0) {
        throw new Error(`Invalid Marionette packet header: ${buffer.subarray(0, colon).toString()}`);
      }
      if (buffer.length < colon + 1 + length) return;
      const body = buffer.subarray(colon + 1, colon + 1 + length).toString("utf8");
      buffer = buffer.subarray(colon + 1 + length);
      const message = JSON.parse(body);
      if (Array.isArray(message) && message.length >= 2 && pending.has(message[1])) {
        const resolve = pending.get(message[1]);
        pending.delete(message[1]);
        resolve(message);
      }
    }
  }

  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    readMessages();
  });

  return new Promise((resolve, reject) => {
    const onFirst = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      readMessages();
      socket.off("data", onFirst);
      resolve({
        send(name, params = {}) {
          nextId += 1;
          const id = nextId;
          const payload = JSON.stringify([0, id, name, params]);
          const bytes = Buffer.from(payload, "utf8");
          socket.write(Buffer.concat([Buffer.from(`${bytes.length}:`, "ascii"), bytes]));
          return new Promise((resolveResponse, rejectResponse) => {
            pending.set(id, (response) => {
              if (response[2]) {
                rejectResponse(new Error(`${name}: ${JSON.stringify(response[2])}`));
              } else {
                resolveResponse(response[3]);
              }
            });
          });
        },
      });
    };
    socket.once("data", onFirst);
    socket.once("error", reject);
  });
}

async function restoreInFirefox(caseDir, profileDir, inputPath, exportPath) {
  fs.mkdirSync(profileDir, { recursive: true });
  writePrefs(profileDir);
  const env = { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" };
  const child = spawn(
    FIREFOX_BIN,
    ["--headless", "--marionette", "--no-remote", "--profile", profileDir],
    { stdio: ["ignore", "pipe", "pipe"], env, detached: true },
  );
  let log = "";
  child.stdout.on("data", (chunk) => {
    log += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    log += chunk.toString();
  });
  try {
    await waitForPort(MARIONETTE_PORT, child);
    const socket = await new Promise((resolve, reject) => {
      const s = net.createConnection({ host: "127.0.0.1", port: MARIONETTE_PORT }, () =>
        resolve(s),
      );
      s.once("error", reject);
    });
    socket.setTimeout(120000);
    try {
      const client = await createMarionetteClient(socket);
      const session = await client.send("WebDriver:NewSession", { capabilities: {} });
      const browserVersion = session?.capabilities?.browserVersion ?? null;
      await client.send("Marionette:SetContext", { value: "chrome" });
      const script = `
        return (async () => {
          const m = ChromeUtils.importESModule("resource://gre/modules/BookmarkJSONUtils.sys.mjs");
          const count = await m.BookmarkJSONUtils.importFromFile(arguments[0], {
            replace: true,
          });
          const exported = await m.BookmarkJSONUtils.exportToFile(arguments[1], {
            compress: false,
          });
          return { importedBookmarks: count, exportedCount: exported.count };
        })();
      `;
      const result = await client.send("WebDriver:ExecuteScript", {
        script,
        args: [inputPath, exportPath],
      });
      return { ...result.value, browserVersion };
    } finally {
      socket.destroy();
    }
  } catch (error) {
    throw new Error(`Firefox restore failed: ${error.message}\nFirefox log:\n${log.slice(-3000)}`);
  } finally {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // already gone
    }
    await sleep(400);
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // already gone
    }
    if (caseDir && KEEP) {
      fs.writeFileSync(path.join(profileDir, "firefox.log"), log);
    }
  }
}

function walkBookmarks(node, parent, visit) {
  visit(node, parent);
  for (const child of node.children || []) walkBookmarks(child, node, visit);
}

function findBookmark(root, guid) {
  let found = null;
  walkBookmarks(root, null, (node, parent) => {
    if (!found && node.guid === guid) found = { node, parent };
  });
  return found;
}

function findFirstBookmarkInMenu(exportedRoot) {
  const menu = findBookmark(exportedRoot, "menu________")?.node;
  assert(menu, "menu folder missing");
  let found = null;
  walkBookmarks(menu, null, (node) => {
    if (!found && node.type === "text/x-moz-place" && typeof node.uri === "string") found = node;
  });
  assert(found, "no bookmark found under menu");
  return found;
}

async function main() {
  if (!fs.existsSync(SAMPLE_PATH)) {
    throw new Error(`Sample fixture not found at ${SAMPLE_PATH}`);
  }
  if (FIREFOX_BIN === "firefox" && !fs.existsSync("/usr/bin/firefox")) {
    console.log("SKIP: firefox not available; set FIREFOX_BIN to override");
    return;
  }
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "FBM-m9-firefox-"));
  console.log(`Working directory: ${workDir}`);

  const rootDir = process.cwd();
  const server = await createServer({
    root: rootDir,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "error",
  });
  const adapter = await server.ssrLoadModule("/src/schema/places/adapter.ts");
  const operations = await server.ssrLoadModule("/src/model/operations.ts");
  const sort = await server.ssrLoadModule("/src/model/sort.ts");
  const builders = await server.ssrLoadModule("/src/schema/places/fixtures/builders.ts");
  const sampleText = fs.readFileSync(SAMPLE_PATH, "utf8");

  const makeEnv = (doc) =>
    adapter.createOperationEnv({
      now: () => Date.now() * 1000,
      nextId: doc.nextId,
    });

  const loadFreshDoc = () => {
    const loaded = adapter.loadPlacesBackup(sampleText);
    assert(loaded.status === "ok", `sample should load, got ${loaded.status}`);
    return loaded.document;
  };

  const cases = [];

  // 1. Edit title/uri/tags on a sample bookmark.
  {
    const doc = loadFreshDoc();
    const menu = doc.nodes["menu________"];
    const targetId = menu.children.find(
      (id) => doc.nodes[id]?.kind === "bookmark",
    ) ?? Object.values(doc.nodes).find((node) => node.kind === "bookmark").id;
    const title = "FBM acceptance ✓ café 😀";
    const uri = "https://example.org/FBM-acceptance?x=1&y=2";
    const tags = ["zebra", "acceptance", "alpha"];
    const edited = operations.editNode(doc, targetId, { title, uri, tags }, makeEnv(doc));
    assert(edited.ok && edited.changed, `edit failed: ${edited.error}`);
    const prepared = adapter.prepareSave(edited.state);
    assert(prepared.ok, "edit candidate invalid");
    const outputPath = path.join(workDir, "01-edit.json");
    fs.writeFileSync(outputPath, prepared.text);
    cases.push({
      name: "edit",
      inputPath: outputPath,
      expectedNodeCount: Object.keys(edited.state.nodes).length,
      verify(exportedRoot) {
        const found = findBookmark(exportedRoot, targetId);
        assert(found, `edited bookmark ${targetId} missing after Firefox restore`);
        assert(found.node.title === title, `title mismatch: ${found.node.title}`);
        assert(found.node.uri === uri, `uri mismatch: ${found.node.uri}`);
        assert(found.node.tags === "acceptance,alpha,zebra", `tags mismatch: ${found.node.tags}`);
      },
    });
  }

  // 2. Move a bookmark from Bookmarks Menu into Other Bookmarks.
  {
    const doc = loadFreshDoc();
    const moved = findFirstBookmarkInMenu(docToSerializableTree(doc));
    const title = moved.title;
    const uri = moved.uri;
    const destIndex = doc.nodes["unfiled_____"].children.length;
    const result = operations.moveNodes(
      doc,
      [moved.guid],
      "unfiled_____",
      destIndex,
      makeEnv(doc),
    );
    assert(result.ok && result.changed, `move failed: ${result.error}`);
    const prepared = adapter.prepareSave(result.state);
    assert(prepared.ok, "move candidate invalid");
    const outputPath = path.join(workDir, "02-move.json");
    fs.writeFileSync(outputPath, prepared.text);
    cases.push({
      name: "move",
      inputPath: outputPath,
      expectedNodeCount: Object.keys(result.state.nodes).length,
      verify(exportedRoot) {
        const found = findBookmark(exportedRoot, moved.guid);
        assert(found, `moved bookmark ${moved.guid} missing`);
        assert(found.parent.guid === "unfiled_____", `moved parent = ${found.parent.guid}`);
        assert(found.node.title === title && found.node.uri === uri, "moved content changed");
        const menu = findBookmark(exportedRoot, "menu________").node;
        let stillInMenu = false;
        walkBookmarks(menu, null, (node) => {
          if (node.guid === moved.guid) stillInMenu = true;
        });
        assert(!stillInMenu, "moved bookmark still present in menu");
      },
    });
  }

  // 3. Copy a folder subtree after editing a child bookmark to reference the
  //    folder with a place:parent=<guid> query; verify Firefox receives the
  //    copied subtree with the rewritten reference.
  {
    const doc = loadFreshDoc();
    const folder = Object.values(doc.nodes).find(
      (node) =>
        node.kind === "folder" &&
        node.id !== doc.rootId &&
        !["menu________", "toolbar_____", "unfiled_____", "mobile______"].includes(node.id) &&
        node.children.some((id) => doc.nodes[id]?.kind === "bookmark"),
    );
    assert(folder, "no normal folder with a bookmark child found");
    const childId = folder.children.find((id) => doc.nodes[id]?.kind === "bookmark");
    const sourceUri = `place:parent=${folder.id}&queryType=1`;
    const edited = operations.editNode(doc, childId, { uri: sourceUri }, makeEnv(doc));
    assert(edited.ok, `place edit failed: ${edited.error}`);
    const copied = operations.copyNodes(
      edited.state,
      [folder.id],
      "unfiled_____",
      edited.state.nodes["unfiled_____"].children.length,
      makeEnv(edited.state),
    );
    assert(copied.ok && copied.insertedIds?.length === 1, `copy failed: ${copied.error}`);
    const newFolderId = copied.insertedIds[0];
    const copiedChild = Object.values(copied.state.nodes).find(
      (node) =>
        node.kind === "bookmark" &&
        node.raw.uri === `place:parent=${newFolderId}&queryType=1` &&
        copied.state.nodes[newFolderId]?.children.includes(node.id),
    );
    assert(copiedChild, "copied place reference was not rewritten to the new folder guid");
    const prepared = adapter.prepareSave(copied.state);
    assert(prepared.ok, "copy candidate invalid");
    const outputPath = path.join(workDir, "03-copy-place.json");
    fs.writeFileSync(outputPath, prepared.text);
    cases.push({
      name: "copy-with-rewritten-place-ref",
      inputPath: outputPath,
      expectedNodeCount: Object.keys(copied.state.nodes).length,
      verify(exportedRoot) {
        const copiedFolder = findBookmark(exportedRoot, newFolderId);
        assert(copiedFolder, `copied folder ${newFolderId} missing`);
        assert(copiedFolder.parent.guid === "unfiled_____", "copied folder not under unfiled");
        const copiedBookmark = findBookmark(exportedRoot, copiedChild.id);
        assert(copiedBookmark, `copied bookmark ${copiedChild.id} missing`);
        assert(
          copiedBookmark.parent.guid === newFolderId,
          `copied bookmark parent = ${copiedBookmark.parent.guid}`,
        );
        assert(
          copiedBookmark.node.uri === `place:parent=${newFolderId}&queryType=1`,
          `copied place URI = ${copiedBookmark.node.uri}`,
        );
        const source = findBookmark(exportedRoot, childId);
        assert(source, "source bookmark missing");
        assert(
          source.node.uri === sourceUri,
          `source place URI changed: ${source.node.uri}`,
        );
      },
    });
  }

  // 4. Sort a folder with separator-delimited sections.
  {
    const doc = loadFreshDoc();
    let chosen = null;
    for (const node of Object.values(doc.nodes)) {
      if (node.kind !== "folder" || node.id === doc.rootId) continue;
      if (["menu________", "toolbar_____", "unfiled_____", "mobile______"].includes(node.id)) {
        continue;
      }
      const separatorPositions = node.children
        .map((id, index) => (doc.nodes[id]?.kind === "separator" ? index : -1))
        .filter((index) => index >= 0);
      if (separatorPositions.length === 0) continue;
      const result = sort.sortFolder(
        doc,
        node.id,
        makeEnv(doc),
        sort.createTitleComparator("en"),
      );
      if (result.ok && result.changed) {
        const expectedChildren = result.state.nodes[node.id].children.map((id) => {
          const child = result.state.nodes[id];
          return { guid: id, title: child.raw.title ?? "", type: child.raw.type ?? "" };
        });
        const prepared = adapter.prepareSave(result.state);
        assert(prepared.ok, "sort candidate invalid");
        chosen = { folderId: node.id, expectedChildren, prepared, separatorPositions };
        break;
      }
    }
    assert(chosen, "no sortable folder with separators changed");
    const outputPath = path.join(workDir, "04-sort-sections.json");
    fs.writeFileSync(outputPath, chosen.prepared.text);
    cases.push({
      name: "sort-sections",
      inputPath: outputPath,
      expectedNodeCount: Object.keys(doc.nodes).length,
      verify(exportedRoot) {
        const folder = findBookmark(exportedRoot, chosen.folderId);
        assert(folder, `sorted folder ${chosen.folderId} missing`);
        const actual = (folder.node.children || []).map((child) => ({
          guid: child.guid,
          title: child.title ?? "",
          type: child.type ?? "",
        }));
        assert(
          actual.length === chosen.expectedChildren.length,
          `sorted folder child count ${actual.length} != ${chosen.expectedChildren.length}`,
        );
        for (let i = 0; i < actual.length; i += 1) {
          const a = actual[i];
          const e = chosen.expectedChildren[i];
          assert(
            a.guid === e.guid && a.title === e.title && a.type === e.type,
            `sorted child ${i} mismatch: got ${JSON.stringify(a)} expected ${JSON.stringify(e)}`,
          );
        }
        for (const pos of chosen.separatorPositions) {
          assert(
            actual[pos].type === "text/x-moz-place-separator",
            `separator moved from position ${pos}`,
          );
        }
      },
    });
  }

  // 5. Repair a damaged sample document with explicit repairs + targeted URI edit.
  {
    const parsed = JSON.parse(sampleText);
    const menuObj = parsed.children.find((child) => child.guid === "menu________");
    let targetObj = null;
    const visitObj = (node) => {
      if (targetObj) return;
      if (node && node.type === "text/x-moz-place" && typeof node.uri === "string") {
        targetObj = node;
        return;
      }
      for (const child of node.children || []) visitObj(child);
    };
    visitObj(menuObj);
    assert(targetObj, "no bookmark in menu to damage");
    const originalTitle = targetObj.title;
    delete targetObj.guid;
    delete targetObj.id;
    targetObj.typeCode = 2; // mismatch: bookmark expects 1
    targetObj.uri = "not a uri";
    targetObj.tags = "a,,b";
    delete menuObj.root;

    const loaded = adapter.loadPlacesBackup(JSON.stringify(parsed));
    assert(loaded.status === "repair", `expected repair status, got ${loaded.status}`);
    let raw = loaded.raw;
    let validation = loaded.validation;
    let iterations = 0;
    while (validation.errors.length > 0) {
      iterations += 1;
      assert(iterations < 100, "repair loop did not converge");
      const uriIssue = validation.errors.find(
        (issue) => issue.code === "invalid-uri" && issue.occId,
      );
      if (uriIssue) {
        const fixed = adapter.applyRawFieldEdit(
          raw,
          uriIssue.occId,
          "uri",
          "https://example.org/FBM-repaired?x=1&y=2",
        );
        raw = fixed.raw;
        validation = fixed.validation;
        continue;
      }
      const offer = validation.repairOffers[0];
      assert(offer, `no repair offer for errors: ${validation.errors.map((e) => e.code).join(", ")}`);
      const result = adapter.applyRepair(
        raw,
        offer,
        adapter.createOperationEnv({
          now: () => Date.now() * 1000,
          nextId: adapter.nextIdFromRaw(raw),
        }),
      );
      raw = result.raw;
      validation = result.validation;
    }
    const projected = adapter.projectToDocument(raw);
    const repairedBookmark = Object.values(projected.nodes).find(
      (node) =>
        node.kind === "bookmark" &&
        node.raw.title === originalTitle &&
        node.raw.uri === "https://example.org/FBM-repaired?x=1&y=2",
    );
    assert(repairedBookmark, "repaired bookmark not found in projected document");
    assert(
      projected.nodes["menu________"].raw.root === "bookmarksMenuFolder",
      "menu root marker not repaired",
    );
    const prepared = adapter.prepareSave(projected);
    assert(prepared.ok, "repaired candidate invalid");
    const outputPath = path.join(workDir, "05-repaired.json");
    fs.writeFileSync(outputPath, prepared.text);
    cases.push({
      name: "repaired-document",
      inputPath: outputPath,
      expectedNodeCount: Object.keys(projected.nodes).length,
      verify(exportedRoot) {
        const found = findBookmark(exportedRoot, repairedBookmark.id);
        assert(found, `repaired bookmark ${repairedBookmark.id} missing`);
        assert(found.node.title === originalTitle, "repaired title mismatch");
        assert(found.node.uri === "https://example.org/FBM-repaired?x=1&y=2", "repaired uri mismatch");
        assert(found.node.typeCode === 1, `repaired typeCode = ${found.node.typeCode}`);
        assert(found.node.type === "text/x-moz-place", `repaired type = ${found.node.type}`);
        const menu = findBookmark(exportedRoot, "menu________");
        assert(menu?.node.root === "bookmarksMenuFolder", "repaired menu root marker missing");
      },
    });
  }

  // 6. Linearized (single-line) save with trailing newline.
  {
    const doc = loadFreshDoc();
    const menu = doc.nodes["menu________"];
    const targetId =
      menu.children.find((id) => doc.nodes[id]?.kind === "bookmark") ??
      Object.values(doc.nodes).find((node) => node.kind === "bookmark").id;
    const title = "FBM linearized ✓ café 😀";
    const uri = "https://example.org/FBM-linearized?a=1&b=2";
    const tags = ["linearized", "acceptance"];
    const edited = operations.editNode(doc, targetId, { title, uri, tags }, makeEnv(doc));
    assert(edited.ok && edited.changed, `linearized edit failed: ${edited.error}`);
    const prepared = adapter.prepareSave(edited.state, "linearized");
    assert(prepared.ok, "linearized candidate invalid");
    assert(prepared.text.endsWith("\n"), "linearized output must end with a newline");
    assert(
      prepared.text.indexOf("\n") === prepared.text.length - 1,
      "linearized output must be a single line",
    );
    assert(
      prepared.text === `${JSON.stringify(prepared.candidate)}\n`,
      "linearized output must be compact JSON plus trailing newline",
    );
    const outputPath = path.join(workDir, "06-linearized.json");
    fs.writeFileSync(outputPath, prepared.text);
    cases.push({
      name: "linearized",
      inputPath: outputPath,
      expectedNodeCount: Object.keys(edited.state.nodes).length,
      verify(exportedRoot) {
        const found = findBookmark(exportedRoot, targetId);
        assert(found, `linearized bookmark ${targetId} missing after Firefox restore`);
        assert(found.node.title === title, `linearized title mismatch: ${found.node.title}`);
        assert(found.node.uri === uri, `linearized uri mismatch: ${found.node.uri}`);
        assert(
          found.node.tags === "acceptance,linearized",
          `linearized tags mismatch: ${found.node.tags}`,
        );
      },
    });
  }

  // 7. Delete a folder subtree while a surviving external bookmark retains a
  //    dangling place:parent=<deleted-guid> query. Verify Firefox accepts the
  //    output and preserves that reference byte-for-byte on re-export.
  {
    const doc = loadFreshDoc();
    const folder = Object.values(doc.nodes).find((node) => {
      if (node.kind !== "folder" || node.children.length === 0) return false;
      if (node.id === doc.rootId || adapter.isBuiltinFolderGuid(node.id)) return false;
      const parent = node.parentId ? doc.nodes[node.parentId] : null;
      return (
        parent &&
        parent.id !== doc.rootId &&
        !adapter.isBuiltinFolderGuid(parent.id) &&
        parent.children.length > 1
      );
    });
    assert(folder, "no nested normal folder with siblings found for delete acceptance");

    const removedIds = [];
    const collect = (id) => {
      removedIds.push(id);
      for (const childId of doc.nodes[id]?.children ?? []) collect(childId);
    };
    collect(folder.id);
    const removedSet = new Set(removedIds);
    const referrer = Object.values(doc.nodes).find(
      (node) => node.kind === "bookmark" && !removedSet.has(node.id),
    );
    assert(referrer, "no surviving external bookmark found for delete acceptance");

    const danglingUri = `place:parent=${folder.id}&queryType=1`;
    const edited = operations.editNode(
      doc,
      referrer.id,
      { uri: danglingUri },
      makeEnv(doc),
    );
    assert(edited.ok && edited.changed, `delete place edit failed: ${edited.error}`);
    const deleted = operations.deleteNodes(
      edited.state,
      [folder.id],
      makeEnv(edited.state),
    );
    assert(deleted.ok && deleted.changed, `delete failed: ${deleted.error}`);
    assert(
      removedIds.every((id) => !deleted.state.nodes[id]),
      "deleted subtree remains in the model",
    );
    assert(
      deleted.removedIds?.length === removedIds.length,
      "delete operation returned an unexpected removed-ID count",
    );

    const prepared = adapter.prepareSave(deleted.state);
    assert(prepared.ok, "delete candidate invalid");
    const outputPath = path.join(workDir, "07-delete-place-ref.json");
    fs.writeFileSync(outputPath, prepared.text);
    cases.push({
      name: "delete-with-dangling-place-ref",
      inputPath: outputPath,
      expectedNodeCount: Object.keys(deleted.state.nodes).length,
      verify(exportedRoot) {
        for (const id of removedIds) {
          assert(!findBookmark(exportedRoot, id), `deleted node ${id} returned after Firefox restore`);
        }
        const surviving = findBookmark(exportedRoot, referrer.id);
        assert(surviving, `external place referrer ${referrer.id} missing after Firefox restore`);
        assert(
          surviving.node.uri === danglingUri,
          `dangling place URI changed: ${surviving.node.uri}`,
        );
      },
    });
  }

  // 8. Insert a separator below a bookmark through the real operation. The
  //    new separator has non-separator neighbors, so this case does not depend
  //    on Firefox normalization of consecutive or trailing separators.
  {
    const loaded = adapter.loadPlacesBackup(
      JSON.stringify(builders.createRichPlacesDoc()),
    );
    assert(loaded.status === "ok", `rich separator fixture should load, got ${loaded.status}`);
    const doc = loaded.document;
    const inserted = operations.insertSeparatorBelow(doc, "bbbbbbbbbbbb", makeEnv(doc));
    assert(
      inserted.ok && inserted.changed && inserted.insertedIds?.length === 1,
      `separator insertion failed: ${inserted.error}`,
    );
    const newId = inserted.insertedIds[0];
    const expectedOrder = [
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      newId,
      "ffffffffffff",
      "dddddddddddd",
    ];
    assert(
      JSON.stringify(inserted.state.nodes["menu________"].children) === JSON.stringify(expectedOrder),
      "separator insertion produced an unexpected in-memory order",
    );
    const prepared = adapter.prepareSave(inserted.state);
    assert(prepared.ok, "separator insertion candidate invalid");
    const outputPath = path.join(workDir, "08-insert-separator.json");
    fs.writeFileSync(outputPath, prepared.text);
    cases.push({
      name: "insert-separator",
      inputPath: outputPath,
      expectedNodeCount: Object.keys(inserted.state.nodes).length,
      verify(exportedRoot) {
        const menu = findBookmark(exportedRoot, "menu________");
        assert(menu, "menu missing after separator restore");
        const actualOrder = (menu.node.children || []).map((child) => child.guid);
        assert(
          JSON.stringify(actualOrder) === JSON.stringify(expectedOrder),
          `separator order mismatch: got ${JSON.stringify(actualOrder)} expected ${JSON.stringify(expectedOrder)}`,
        );
        const created = findBookmark(exportedRoot, newId);
        assert(created, `inserted separator ${newId} missing or GUID not preserved`);
        assert(created.parent.guid === "menu________", "inserted separator has wrong parent");
        assert(created.node.title === "", `inserted separator title = ${created.node.title}`);
        assert(created.node.typeCode === 3, `inserted separator typeCode = ${created.node.typeCode}`);
        assert(
          created.node.type === "text/x-moz-place-separator",
          `inserted separator type = ${created.node.type}`,
        );
      },
    });
  }

  // 9. Create an empty folder inside Bookmarks Menu through the real operation
  //    and save. Verify Firefox preserves the empty folder's GUID/title/type,
  //    parent and exact last-child order on export.
  {
    const loaded = adapter.loadPlacesBackup(
      JSON.stringify(builders.createRichPlacesDoc()),
    );
    assert(loaded.status === "ok", `rich folder fixture should load, got ${loaded.status}`);
    const doc = loaded.document;
    const created = operations.insertFolderInside(doc, "menu________", makeEnv(doc));
    assert(
      created.ok && created.changed && created.insertedIds?.length === 1,
      `folder creation failed: ${created.error}`,
    );
    const newId = created.insertedIds[0];
    const expectedOrder = [
      "aaaaaaaaaaaa",
      "ssssssssssss",
      "bbbbbbbbbbbb",
      "ffffffffffff",
      "dddddddddddd",
      newId,
    ];
    assert(
      JSON.stringify(created.state.nodes["menu________"].children) ===
        JSON.stringify(expectedOrder),
      "folder creation produced an unexpected in-memory order",
    );
    const createdNode = created.state.nodes[newId];
    assert(createdNode.children.length === 0, "created folder must be empty in memory");
    const prepared = adapter.prepareSave(created.state);
    assert(prepared.ok, "folder creation candidate invalid");
    const outputPath = path.join(workDir, "09-create-empty-folder.json");
    fs.writeFileSync(outputPath, prepared.text);
    cases.push({
      name: "create-empty-folder",
      inputPath: outputPath,
      expectedNodeCount: Object.keys(created.state.nodes).length,
      verify(exportedRoot) {
        const menu = findBookmark(exportedRoot, "menu________");
        assert(menu, "menu missing after empty-folder restore");
        const actualOrder = (menu.node.children || []).map((child) => child.guid);
        assert(
          JSON.stringify(actualOrder) === JSON.stringify(expectedOrder),
          `empty-folder order mismatch: got ${JSON.stringify(actualOrder)} expected ${JSON.stringify(expectedOrder)}`,
        );
        const folder = findBookmark(exportedRoot, newId);
        assert(folder, `created folder ${newId} missing or GUID not preserved`);
        assert(folder.parent.guid === "menu________", "created folder has wrong parent");
        assert(folder.node.title === "New folder", `created folder title = ${folder.node.title}`);
        assert(folder.node.typeCode === 2, `created folder typeCode = ${folder.node.typeCode}`);
        assert(
          folder.node.type === "text/x-moz-place-container",
          `created folder type = ${folder.node.type}`,
        );
        assert(
          !folder.node.children || folder.node.children.length === 0,
          `created folder is no longer empty after restore: ${JSON.stringify(folder.node.children)}`,
        );
      },
    });
  }

  const summaries = [];
  try {
    for (const testCase of cases) {
      const caseDir = path.join(workDir, testCase.name);
      const profileDir = path.join(caseDir, "profile");
      const exportPath = path.join(caseDir, "firefox-exported.json");
      fs.mkdirSync(caseDir, { recursive: true });
      const result = await restoreInFirefox(caseDir, profileDir, testCase.inputPath, exportPath);
      assert(fs.existsSync(exportPath), "Firefox did not write exported bookmarks");
      const exportedText = fs.readFileSync(exportPath, "utf8");
      const exportedRoot = JSON.parse(exportedText);
      const reloaded = adapter.loadPlacesBackup(exportedText);
      // Firefox's own restored export updates built-in root dateAdded to the
      // restore time while keeping the historical lastModified, producing
      // timestamp-order issues under FBM's strict invariant. Other validation
      // categories must be clean; Node-level probes below verify semantics.
      let exportedNodeCount;
      if (reloaded.status === "ok") {
        exportedNodeCount = Object.keys(reloaded.document.nodes).length;
      } else if (reloaded.status === "repair") {
        const unexpected = reloaded.validation.errors.filter((error) => error.code !== "timestamp-order");
        assert(
          unexpected.length === 0,
          `Firefox export has unexpected FBM validation errors: ${unexpected
            .map((e) => `${e.code}@${e.path}: ${e.message}`)
            .join("; ")}`,
        );
        exportedNodeCount = reloaded.raw.nodeCount;
      } else {
        throw new Error(`Firefox export not loadable by FBM: ${reloaded.error}`);
      }
      assert(
        exportedNodeCount === testCase.expectedNodeCount,
        `node count ${exportedNodeCount} != ${testCase.expectedNodeCount}`,
      );
      const builtinRoots = exportedRoot.children.map((child) => child.guid);
      for (const guid of ["menu________", "toolbar_____", "unfiled_____", "mobile______"]) {
        assert(builtinRoots.includes(guid), `built-in root ${guid} missing after Firefox restore`);
      }
      testCase.verify(exportedRoot);
      summaries.push({
        case: testCase.name,
        inputBytes: fs.statSync(testCase.inputPath).size,
        restoredBookmarks: result.importedBookmarks,
        nodeCount: exportedNodeCount,
        ok: true,
      });
      console.log(
        `PASS ${testCase.name}: imported ${result.importedBookmarks} bookmarks; ${summaries.at(-1).nodeCount} nodes round-tripped via Firefox ${result.browserVersion ?? ""}`.trim(),
      );
    }
  } finally {
    await server.close();
    if (!KEEP) {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }
  console.log(JSON.stringify({ firefoxAcceptance: summaries, workDir: KEEP ? workDir : undefined }, null, 2));
}

function docToSerializableTree(doc) {
  const root = doc.nodes[doc.rootId];
  const build = (id) => {
    const node = doc.nodes[id];
    return {
      ...node.raw,
      guid: id,
      children: node.children.map(build),
    };
  };
  return build(root.id);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});

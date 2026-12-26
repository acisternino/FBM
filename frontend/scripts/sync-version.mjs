#!/usr/bin/env node
/**
 * Synchronizes generated application-version metadata from the root VERSION file.
 *
 *   node frontend/scripts/sync-version.mjs           # update generated files
 *   node frontend/scripts/sync-version.mjs --check   # read-only drift check
 *
 * Currently accepts numeric three-part versions, for example 0.1.0.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CHECK = process.argv.includes("--check");

function replaceRequired(content, pattern, replacement, file) {
  if (!content.match(pattern)) {
    throw new Error(`Version pattern not found in ${file}`);
  }
  return content.replace(pattern, replacement);
}

function main() {
  const version = fs.readFileSync(path.join(ROOT, "VERSION"), "utf8").trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`VERSION must contain a numeric three-part version, got: ${version}`);
  }
  const msixVersion = `${version}.0`;

  function replaceRootPackageVersions(content, limit, file) {
    let seen = 0;
    const updated = content.replace(
      /("version": ")[^"]+(")/g,
      (match, prefix, suffix) => {
        seen += 1;
        // package.json has one root version; lockfile v3 has two root entries.
        // Later occurrences belong to dependencies and must not be changed.
        return seen <= limit ? `${prefix}${version}${suffix}` : match;
      },
    );
    if (seen < limit) throw new Error(`Root package version not found in ${file}`);
    return updated;
  }

  function replacePlistVersions(content, file) {
    return replaceRequired(
      content,
      /(<key>CFBundle(?:ShortVersionString|Version)<\/key>\s*<string>)([^<]+)(<\/string>)/g,
      (match, prefix, current, suffix) => {
        if (!/^\d+\.\d+\.\d+/.test(current)) {
          throw new Error(`Unexpected plist version ${current} in ${file}`);
        }
        // Preserve suffixes such as the iOS development build's "-dev".
        return `${prefix}${current.replace(/^\d+\.\d+\.\d+/, version)}${suffix}`;
      },
      file,
    );
  }

  const transforms = [
    ["frontend/package.json", (content) => replaceRootPackageVersions(content, 1, "frontend/package.json")],
    ["frontend/package-lock.json", (content) => replaceRootPackageVersions(content, 2, "frontend/package-lock.json")],
    ["build/config.yml", (content) => replaceRequired(
      content,
      /^(  version: ")[^"]+(" # The application version)$/m,
      `$1${version}$2`,
      "build/config.yml",
    )],
    ["build/linux/nfpm/nfpm.yaml", (content) => replaceRequired(
      content,
      /^version: "[^"]+"$/m,
      `version: "${version}"`,
      "build/linux/nfpm/nfpm.yaml",
    )],
    ["build/darwin/Info.plist", (content) => replacePlistVersions(content, "build/darwin/Info.plist")],
    ["build/darwin/Info.dev.plist", (content) => replacePlistVersions(content, "build/darwin/Info.dev.plist")],
    ["build/ios/Info.plist", (content) => replacePlistVersions(content, "build/ios/Info.plist")],
    ["build/ios/Info.dev.plist", (content) => replacePlistVersions(content, "build/ios/Info.dev.plist")],
    ["build/windows/info.json", (content) => replaceRequired(
      content,
      /("(?:file_version|product_version|FileVersion|ProductVersion)"\s*:\s*")[^"]+(")/g,
      `$1${version}$2`,
      "build/windows/info.json",
    )],
    ["build/windows/wails.exe.manifest", (content) => replaceRequired(
      content,
      /(<assemblyIdentity type="win32" name="dev\.andrea\.FBM" version=")[^"]+(")/,
      `$1${version}$2`,
      "build/windows/wails.exe.manifest",
    )],
    ["build/windows/msix/app_manifest.xml", (content) => replaceRequired(
      content,
      /(\sVersion=")[^"]+(")/g,
      `$1${msixVersion}$2`,
      "build/windows/msix/app_manifest.xml",
    )],
    ["build/windows/msix/template.xml", (content) => replaceRequired(
      content,
      /(\sVersion=")[^"]+(")/g,
      `$1${msixVersion}$2`,
      "build/windows/msix/template.xml",
    )],
    ["build/windows/nsis/wails_tools.nsh", (content) => replaceRequired(
      content,
      /^(    !define INFO_PRODUCTVERSION ")[^"]+(")/m,
      `$1${version}$2`,
      "build/windows/nsis/wails_tools.nsh",
    )],
    ["build/windows/nsis/project.nsi", (content) => replaceRequired(
      content,
      /^(## !define INFO_PRODUCTVERSION "[^"]+"\s+# Default ")[^"]+(")/m,
      `$1${version}$2`,
      "build/windows/nsis/project.nsi",
    )],
    ["README.md", (content) => replaceRequired(
      content,
      /([Ee]arly )\d+\.\d+\.\d+( preview)/,
      `$1${version}$2`,
      "README.md",
    )],
    ["AGENTS.md", (content) => replaceRequired(
      content,
      /([Ee]arly )\d+\.\d+\.\d+( preview)/,
      `$1${version}$2`,
      "AGENTS.md",
    )],
  ];

  const updates = [];
  for (const [file, transform] of transforms) {
    const absolute = path.join(ROOT, file);
    if (!fs.existsSync(absolute)) throw new Error(`Versioned file not found: ${file}`);
    const current = fs.readFileSync(absolute, "utf8");
    const updated = transform(current);
    if (updated !== current) updates.push({ file, absolute, content: updated });
  }

  const generatedFile = "frontend/src/generated/version.ts";
  const generatedAbsolute = path.join(ROOT, generatedFile);
  const generatedContent =
    "// Generated by frontend/scripts/sync-version.mjs. DO NOT EDIT.\n\n" +
    `export const APP_VERSION = "${version}";\n`;
  if (
    !fs.existsSync(generatedAbsolute) ||
    fs.readFileSync(generatedAbsolute, "utf8") !== generatedContent
  ) {
    updates.push({ file: generatedFile, absolute: generatedAbsolute, content: generatedContent });
  }

  if (CHECK) {
    if (updates.length > 0) {
      console.error(`Version ${version} is out of sync in:`);
      for (const update of updates) console.error(`  ${update.file}`);
      process.exitCode = 1;
      return;
    }
    console.log(`Version ${version} is synchronized across ${transforms.length + 1} files.`);
    return;
  }

  for (const update of updates) {
    fs.mkdirSync(path.dirname(update.absolute), { recursive: true });
    fs.writeFileSync(update.absolute, update.content);
    console.log(`Updated ${update.file}`);
  }
  console.log(
    updates.length === 0
      ? `Version ${version} is already synchronized.`
      : `Synchronized version ${version} in ${updates.length} files.`,
  );
}

try {
  main();
} catch (error) {
  console.error(`Version synchronization failed: ${error.message}`);
  process.exitCode = 1;
}

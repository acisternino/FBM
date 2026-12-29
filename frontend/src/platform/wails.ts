import { DocumentService, PreferencesService } from "../../bindings/FBM/internal/docsvc";
import { FirefoxService } from "../../bindings/FBM/internal/firefox";
import type { FileProvider } from "./fileProvider";

export function createWailsFileProvider(): FileProvider {
  return {
    openFile: () => DocumentService.Open(),
    openStartup: () => DocumentService.OpenStartup(),
    openPath: (path) => DocumentService.OpenPath(path),
    chooseSavePath: (defaultName) => DocumentService.ChooseSavePath(defaultName),
    saveDocument: (request) => DocumentService.SaveDocument(request),
    saveCopy: (content) => DocumentService.SaveCopy(content),
    saveCopyToPath: (path, content) => DocumentService.SaveCopyToPath(path, content),
    loadPreferences: () => PreferencesService.LoadPreferences(),
    savePreferences: (raw) => PreferencesService.SavePreferences(raw),
    openInFirefox: (uri) => FirefoxService.Open(uri),
  };
}

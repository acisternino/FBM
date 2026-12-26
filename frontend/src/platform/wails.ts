import { DocumentService, PreferencesService } from "../../bindings/fbm/internal/docsvc";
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
  };
}

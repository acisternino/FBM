import { DocumentService } from "../../bindings/fbm/internal/docsvc";
import type { FileProvider } from "./fileProvider";

export function createWailsFileProvider(): FileProvider {
  return {
    openFile: () => DocumentService.Open(),
    openStartup: () => DocumentService.OpenStartup(),
    saveCopy: (content) => DocumentService.SaveCopy(content),
    saveCopyToPath: (path, content) => DocumentService.SaveCopyToPath(path, content),
  };
}

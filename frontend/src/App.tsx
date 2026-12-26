import { useState } from "react";
import { getDefaultFileProvider, type FileProvider } from "./platform";
import { VerticalSlice } from "./ui/VerticalSlice";
import "./ui/tokens.css";

export default function App({ provider }: { provider?: FileProvider }) {
  const [resolvedProvider] = useState<FileProvider>(() => provider ?? getDefaultFileProvider());
  return <VerticalSlice provider={resolvedProvider} />;
}

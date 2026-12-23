import { renderPopupApp } from "./App.tsx";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Extension popup #root container not found");
}

renderPopupApp(rootElement);

import "./styles.css";

import { ThemeProvider } from "@nonanium/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { StatusProvider } from "./use-status";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider defaultTheme="dark">
      <StatusProvider>
        <App />
      </StatusProvider>
    </ThemeProvider>
  </StrictMode>,
);

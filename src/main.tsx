import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { FirebaseProvider } from "./contexts/FirebaseContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { installGlobalApiFetchBridge } from "./utils/apiClient";
import "./index.css";

installGlobalApiFetchBridge();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <FirebaseProvider>
        <App />
      </FirebaseProvider>
    </ErrorBoundary>
  </StrictMode>
);

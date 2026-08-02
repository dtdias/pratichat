import React from "react";
import { createRoot } from "react-dom/client";
import CssBaseline from "@material-ui/core/CssBaseline";
import App from "./App";
import "./design/global.css";

createRoot(document.getElementById("root")).render(
  <CssBaseline>
    <App />
  </CssBaseline>
);

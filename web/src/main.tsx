import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import React from "react";
import { createRoot } from "react-dom/client";
import "./monaco";
import "./theme/tokens.css";
import "./theme/components.css";
import "./theme/motion.css";
import "./theme/replay.css";
import "./theme/stages.css";
import "./theme/narrative.css";
import "./theme/finish.css";
import "./theme/stacks.css";
import "./theme/accounts.css";
import "./theme/tour.css";
import "./theme/snow.css";
import { Root } from "./Root";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);

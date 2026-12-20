import React from "react";
import ForgeReconciler from "@forge/react";
import { BriefSurface } from "./shared.jsx";

const App = () => <BriefSurface sourceLabel="page" />;

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

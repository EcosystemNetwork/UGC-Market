import React, { useState } from "react";
import ForgeReconciler, { Button, Text } from "@forge/react";
import { BriefSurface, call } from "./shared.jsx";

function HireTasksButton({ brief, reload }) {
  const [state, setState] = useState(null);
  const hired = (brief.applications ?? []).some((a) => a.status === "accepted");
  if (!hired) return null;
  const run = async () => {
    setState({ busy: true });
    const [r, err] = await call("createHireIssues");
    setState({ busy: false, msg: err ?? (r.created.length ? `Created ${r.created.map((c) => c.issueKey).join(", ")}` : "Every hire already has a task.") });
    reload();
  };
  return (
    <>
      <Button spacing="compact" isDisabled={state?.busy} onClick={run}>Create hire tasks</Button>
      {state?.msg && <Text>{state.msg}</Text>}
    </>
  );
}

const App = () => (
  <BriefSurface sourceLabel="issue" extraActions={(data, reload) => <HireTasksButton brief={data.brief} reload={reload} />} />
);

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

import React, { useEffect, useState } from "react";
import ForgeReconciler, { Box, Heading, Inline, Label, Link, LoadingButton, SectionMessage, Spinner, Stack, Text, Textfield, HelperMessage, xcss } from "@forge/react";
import { call } from "./shared.jsx";

const App = () => {
  const [loading, setLoading] = useState(true);
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [keyPrefix, setKeyPrefix] = useState(null);
  const [source, setSource] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    call("getSettings").then(([r, err]) => {
      setLoading(false);
      if (err) setMsg({ tone: "error", text: err });
      else {
        setBaseUrl(r.baseUrl);
        setKeyPrefix(r.keyPrefix);
        setSource(r.source);
      }
    });
  }, []);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const [r, err] = await call("saveSettings", { baseUrl, apiKey });
    setBusy(false);
    if (err) setMsg({ tone: "error", text: err });
    else {
      setApiKey("");
      setKeyPrefix(r.keyPrefix);
      setSource("site");
      setMsg({ tone: "success", text: `Connected to ${r.baseUrl}. ${r.briefs} brief(s) visible to this key.` });
    }
  };

  if (loading) return <Spinner label="Loading settings" />;
  return (
    <Box xcss={xcss({ maxWidth: "640px" })}>
      <Stack space="space.200">
        <Heading size="medium">UGC Market</Heading>
        <Text>Connect this site to your UGC Market account so teams can draft paid UGC briefs from Confluence pages and Jira issues, and so the UGC Campaign Agent in Rovo can act for you. Publishing a brief, paying and releasing money always stay with a person in UGC Market.</Text>
        {source === "default" && (
          <SectionMessage appearance="information">
            <Text>This site is using the app's shared demo account, so everything works without setup. To use your own UGC Market account, enter its URL and API key below.</Text>
          </SectionMessage>
        )}
        <Box>
          <Label labelFor="baseUrl">UGC Market URL</Label>
          <Textfield id="baseUrl" placeholder="https://ugc-market.example.com" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          <HelperMessage>Must match the remote URL in the app's manifest.</HelperMessage>
        </Box>
        <Box>
          <Label labelFor="apiKey">API key</Label>
          <Textfield id="apiKey" type="password" placeholder={keyPrefix ? `${keyPrefix}… saved — leave empty to keep` : "ugcm_…"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          <HelperMessage>Create one in UGC Market under Settings → Agent access. It's stored as a Forge secret and never shown again.</HelperMessage>
        </Box>
        {msg && <SectionMessage appearance={msg.tone}><Text>{msg.text}</Text></SectionMessage>}
        <Inline space="space.150" alignBlock="center">
          <LoadingButton appearance="primary" isLoading={busy} onClick={save}>Save and test</LoadingButton>
          {baseUrl && <Link href={`${baseUrl}/for-agents`} openNewTab>Agent setup guide</Link>}
        </Inline>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

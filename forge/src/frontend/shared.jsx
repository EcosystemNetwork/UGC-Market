import React, { useEffect, useState } from "react";
import { invoke } from "@forge/bridge";
import {
  Box, Button, ButtonGroup, DynamicTable, EmptyState, Heading, Inline, Link, LoadingButton, Lozenge,
  SectionMessage, Select, Spinner, Stack, Text, TextArea, Textfield, Label, Tag, TagGroup, xcss,
} from "@forge/react";
import { isAwaitingDecision } from "../lib/text.js";

export const usd = (cents) => (cents == null ? "—" : `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`);

const BRIEF_TONE = { draft: "default", pending_approval: "moved", open: "success", closed: "default", cancelled: "removed" };
const HIRE_TONE = { awaiting_funding: "moved", funded: "inprogress", submitted: "new", revision_requested: "moved", approved: "success", released: "success", refunded: "default", disputed: "removed" };

/** Calls a resolver; returns [data, error]. */
export async function call(name, payload) {
  try {
    const r = await invoke(name, payload);
    return r?.error ? [null, r.error] : [r, null];
  } catch (e) {
    return [null, e?.message ?? "Request failed."];
  }
}

export function useStatus() {
  const [state, setState] = useState({ loading: true });
  const load = async () => {
    setState((s) => ({ ...s, loading: true }));
    const [data, error] = await call("getStatus");
    setState({ loading: false, data, error });
  };
  useEffect(() => {
    load();
  }, []);
  return { ...state, reload: load };
}

export function NotConnected() {
  return (
    <SectionMessage appearance="warning" title="Connect UGC Market">
      <Text>An admin needs to add your UGC Market URL and an API key on this app's settings page (Jira: Apps → Manage apps → UGC Market; Confluence: Settings → UGC Market). Create the key in UGC Market under Settings → Agent access.</Text>
    </SectionMessage>
  );
}

/** Price / slots / audience form, then calls the `draft` resolver. */
export function DraftForm({ sourceLabel, onDrafted }) {
  const [price, setPrice] = useState("");
  const [slots, setSlots] = useState("");
  const [openTo, setOpenTo] = useState({ label: "Humans and AI roster", value: "all" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const [r, err] = await call("draft", { priceUsd: price || undefined, slots: slots || undefined, openTo: openTo?.value });
    setBusy(false);
    if (err) setError(err);
    else onDrafted(r);
  };

  return (
    <Stack space="space.150">
      <Text>Turn this {sourceLabel} into a paid brief for UGC video creators. Claude pulls out the product, audience, deliverables and platforms. The brief only goes live after an account owner approves it in UGC Market.</Text>
      <Inline space="space.200" shouldWrap>
        <Box xcss={xcss({ width: "180px" })}>
          <Label labelFor="price">Price per creator (USD)</Label>
          <Textfield id="price" type="number" placeholder="From the page, or 150" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Box>
        <Box xcss={xcss({ width: "140px" })}>
          <Label labelFor="slots">Creators</Label>
          <Textfield id="slots" type="number" placeholder="3" value={slots} onChange={(e) => setSlots(e.target.value)} />
        </Box>
        <Box xcss={xcss({ width: "220px" })}>
          <Label labelFor="openTo">Open to</Label>
          <Select
            inputId="openTo"
            value={openTo}
            onChange={setOpenTo}
            options={[
              { label: "Humans and AI roster", value: "all" },
              { label: "Human creators only", value: "human" },
              { label: "AI roster models only", value: "ai" },
            ]}
          />
        </Box>
      </Inline>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      <Inline>
        <LoadingButton appearance="primary" isLoading={busy} onClick={submit}>Draft UGC brief</LoadingButton>
      </Inline>
    </Stack>
  );
}

function ReviewControls({ app, onDone }) {
  const [mode, setMode] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (action) => {
    setBusy(true);
    setError(null);
    const [, err] = await call("decide", { applicationId: app.id, action, feedback });
    setBusy(false);
    if (err) setError(err);
    else {
      setMode(null);
      onDone();
    }
  };
  if (isAwaitingDecision(app)) {
    return (
      <Stack space="space.050">
        <ButtonGroup>
          <Button spacing="compact" appearance="primary" isDisabled={busy} onClick={() => run("accept")}>Hire</Button>
          <Button spacing="compact" isDisabled={busy} onClick={() => run("reject")}>Decline</Button>
        </ButtonGroup>
        {error && <Text color="color.text.danger">{error}</Text>}
      </Stack>
    );
  }
  if (app.hireStatus !== "submitted") return null;
  return (
    <Stack space="space.050">
      {mode === "revise" ? (
        <>
          <TextArea placeholder="What should change?" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          <ButtonGroup>
            <Button spacing="compact" appearance="primary" isDisabled={busy || !feedback.trim()} onClick={() => run("request_revision")}>Send</Button>
            <Button spacing="compact" appearance="subtle" onClick={() => setMode(null)}>Cancel</Button>
          </ButtonGroup>
        </>
      ) : (
        <ButtonGroup>
          <Button spacing="compact" appearance="primary" isDisabled={busy} onClick={() => run("request_release")}>Recommend approval</Button>
          <Button spacing="compact" isDisabled={busy || app.revisions >= 2} onClick={() => setMode("revise")}>Request revision</Button>
        </ButtonGroup>
      )}
      {error && <Text color="color.text.danger">{error}</Text>}
    </Stack>
  );
}

export function BriefView({ brief, link, onReload, onUnlink, extraActions }) {
  const apps = brief.applications ?? [];
  const head = {
    cells: [
      { key: "creator", content: "Creator" },
      { key: "status", content: "Status" },
      { key: "fee", content: "Fee" },
      { key: "video", content: "Latest video" },
      { key: "actions", content: "" },
    ],
  };
  const rows = apps.map((a) => {
    const video = a.submissions?.at(-1);
    return {
      key: a.id,
      cells: [
        {
          key: "creator",
          content: (
            <Inline space="space.075" alignBlock="center">
              <Text>{a.name}</Text>
              {a.kind === "ai" ? <Lozenge appearance="new">AI</Lozenge> : a.creator?.verified ? <Lozenge appearance="success">Verified</Lozenge> : null}
            </Inline>
          ),
        },
        { key: "status", content: <Lozenge appearance={HIRE_TONE[a.hireStatus] ?? (a.status === "rejected" ? "removed" : "default")}>{a.hireLabel ?? a.status}</Lozenge> },
        { key: "fee", content: usd(a.amountCents ?? brief.priceCents) },
        { key: "video", content: video ? <Link href={video.videoUrl} openNewTab>Watch</Link> : a.videoJob ? `Rendering ${a.videoJob.progress ?? 0}%` : "—" },
        { key: "actions", content: <ReviewControls app={a} onDone={onReload} /> },
      ],
    };
  });

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center" shouldWrap>
        <Inline space="space.100" alignBlock="center">
          <Heading size="small">{brief.title}</Heading>
          <Lozenge appearance={BRIEF_TONE[brief.status] ?? "default"}>{brief.statusLabel ?? brief.status}</Lozenge>
        </Inline>
        <ButtonGroup>
          {extraActions}
          <Button spacing="compact" appearance="subtle" onClick={onReload}>Refresh</Button>
        </ButtonGroup>
      </Inline>
      <Inline space="space.300" shouldWrap>
        <Text weight="bold">{usd(brief.priceCents)} per creator</Text>
        <Text>{brief.hired}/{brief.slots} hired</Text>
        <Text>{usd(brief.totalCents)} total incl. {brief.feePercent}% fee</Text>
        {brief.submissionDeadline && <Text>Videos due {brief.submissionDeadline.slice(0, 10)}</Text>}
      </Inline>
      {brief.platforms?.length > 0 && (
        <TagGroup>{brief.platforms.map((p) => <Tag key={p} text={p} />)}</TagGroup>
      )}
      {brief.status === "pending_approval" && (
        <SectionMessage appearance="information" title="Waiting for approval">
          <Text>An account owner must approve this brief in UGC Market before creators can apply. <Link href={brief.approval_url ?? link?.approvalUrl} openNewTab>Review and approve</Link></Text>
        </SectionMessage>
      )}
      {apps.length ? (
        <DynamicTable head={head} rows={rows} rowsPerPage={8} />
      ) : (
        <EmptyState header="No applicants yet" description="Human creators apply from the UGC Market job board; matching AI roster models apply as soon as the brief opens." />
      )}
      <Inline space="space.150">
        <Link href={brief.approval_url ?? link?.approvalUrl} openNewTab>Open in UGC Market</Link>
        <Button spacing="compact" appearance="subtle" onClick={onUnlink}>Unlink brief</Button>
      </Inline>
    </Stack>
  );
}

/** Macro and issue panel share this: status → connect / draft / brief view. */
export function BriefSurface({ sourceLabel, extraActions }) {
  const { loading, data, error, reload } = useStatus();
  if (loading && !data) return <Spinner label="Loading UGC brief" />;
  if (error) return <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>;
  if (!data?.connected) return <NotConnected />;
  if (data.error) return <SectionMessage appearance="warning"><Text>{data.error}</Text></SectionMessage>;
  if (!data.brief) return <DraftForm sourceLabel={sourceLabel} onDrafted={reload} />;
  const unlink = async () => {
    await call("unlink");
    reload();
  };
  return <BriefView brief={data.brief} link={data.link} onReload={reload} onUnlink={unlink} extraActions={extraActions?.(data, reload)} />;
}

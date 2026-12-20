import { test } from "node:test";
import assert from "node:assert/strict";
import { adfToText, isAwaitingDecision, rovoContext, normaliseBaseUrl, storageToText, textToAdf, usd } from "../src/lib/text.js";

test("storageToText keeps structure and decodes entities", () => {
  const html = '<h1>Glow Serum</h1><p>Vitamin C &amp; niacinamide&nbsp;serum.</p><ul><li>TikTok</li><li>Reels</li></ul><table><tr><th>Budget</th><td>$900</td></tr></table>';
  assert.equal(storageToText(html), "Glow Serum\nVitamin C & niacinamide serum.\n- TikTok\n- Reels\nBudget | $900 |");
});

test("storageToText drops code macros", () => {
  const html = '<p>Hi</p><ac:structured-macro ac:name="code"><ac:plain-text-body>secret()</ac:plain-text-body></ac:structured-macro>';
  assert.equal(storageToText(html), "Hi");
});

test("adfToText flattens paragraphs and lists", () => {
  const doc = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Launch " }, { type: "text", text: "Q1" }] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "3 creators" }] }] }] },
    ],
  };
  assert.equal(adfToText(doc), "Launch Q1\n- 3 creators\n");
});

test("textToAdf builds paragraphs and links, skipping blanks", () => {
  const adf = textToAdf(["a", "", { text: "go", href: "https://x.test" }]);
  assert.equal(adf.content.length, 2);
  assert.equal(adf.content[1].content[0].marks[0].attrs.href, "https://x.test");
});

test("normaliseBaseUrl requires https and trims slashes", () => {
  assert.equal(normaliseBaseUrl("https://app.example.com/"), "https://app.example.com");
  assert.equal(normaliseBaseUrl(" https://app.example.com/ugc// "), "https://app.example.com/ugc");
  assert.equal(normaliseBaseUrl("http://app.example.com"), null);
  assert.equal(normaliseBaseUrl("nope"), null);
});

test("usd formats cents", () => {
  assert.equal(usd(15000), "$150");
  assert.equal(usd(null), "—");
});

test("new applicants (status applied) can be hired or declined", () => {
  assert.equal(isAwaitingDecision({ status: "applied" }), true);
  assert.equal(isAwaitingDecision({ status: "accepted" }), false);
});

test("rovoContext reads context from the payload or the second argument", () => {
  const c = { jira: { issueKey: "MKT-1", projectKey: "MKT" } };
  assert.equal(rovoContext({ context: c }).issueKey, "MKT-1");
  assert.equal(rovoContext({ q: "x" }, c).projectKey, "MKT");
  assert.equal(rovoContext({ context: { confluence: { contentId: 44 } } }).pageId, "44");
  assert.deepEqual(rovoContext(undefined), { pageId: undefined, issueKey: undefined, projectKey: undefined });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBackStacksCommand, validateBackStacksQuery, researchBackStacks, backStacksAnswer } from "./backstacks-research";
test("only explicit commands route to public search", () => {
  assert.equal(parseBackStacksCommand("Skipper, use BackStacks to research barter"), "barter");
  assert.equal(parseBackStacksCommand("BackStacks: barter"), "barter");
  assert.equal(parseBackStacksCommand("Send a client email about BackStacks"), null);
  assert.throws(() => validateBackStacksQuery("email person@example.com"));
  assert.throws(() => validateBackStacksQuery("api_key: abc"));
});
test("public searches return bounded, linked results and partial provider failures", async () => {
  const fake: typeof fetch = async input => {
    const u = new URL(String(input));
    if (u.hostname === "en.wikipedia.org") return Response.json({ query: { pages: [{title:"Barter",extract:"Trade began in 1900. The National Trade Association published a report in 1950 about exchange systems."}] } });
    if (u.hostname === "en.wiktionary.org") return Response.json({ query: { pages: [{title:"barter",extract:"== English ==\n=== Etymology ===\nFrom Old French.\n=== Noun ===\nTrade."}] } });
    if (u.hostname === "hn.algolia.com") return Response.json({hits:[{title:"Trade",url:"https://example.com/a?utm_source=test"},{title:"Duplicate",url:"https://example.com/a"},{title:"Bad",url:"javascript:alert(1)"}]});
    return new Response("", {status:503});
  };
  const r = await researchBackStacks("barter",fake);
  assert.equal(r.sources.length,2);
  assert.equal(r.etymology?.text,"From Old French.");
  assert.equal(r.timeline[0]?.year,"1950");
  assert.ok(r.unavailable.includes("Open Library"));
  assert.match(backStacksAnswer(r),/https:\/\/example.com\/a/);
  const filtered = await researchBackStacks("barter site:example.com",fake);
  assert.equal(filtered.sources.length,1);
  assert.equal(filtered.timeline.length,0);
});
test("archive is requested from Internet Archive, never the target", async () => {
  const fake: typeof fetch = async input => {
    assert.equal(new URL(String(input)).hostname,"archive.org");
    return Response.json({archived_snapshots:{closest:{available:true,url:"https://web.archive.org/web/20200101/https://example.com",timestamp:"20200101"}}});
  };
  assert.equal((await researchBackStacks("https://example.com",fake)).sources.length,1);
  await assert.rejects(researchBackStacks("http://127.0.0.1",fake));
});

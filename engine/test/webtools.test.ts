import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { readPage } from "../src/webtools.ts";

async function site(t: { after(fn: () => unknown): void }, handler: http.RequestListener): Promise<string> {
  const s = http.createServer(handler);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => {
    s.close();
    s.closeAllConnections();
  });
  return `http://127.0.0.1:${(s.address() as { port: number }).port}/`;
}
const page = (t: { after(fn: () => unknown): void }, body: string | Buffer, type = "text/html; charset=utf-8", status = 200) =>
  site(t, (_, res) => res.writeHead(status, { "content-type": type }).end(body));

test("read_page returns readable text, at most 20 000 characters, and an error for a non-http address", async (t) => {
  const url = await page(t, `<!doctype html><html><head><title>Ravens &amp; crows</title><style>p { color: red }</style></head>
    <body><!-- hidden --><script>let a = "<p>no</p>"</script><h1>Ravens</h1><p>They  remember
    faces&nbsp;&#8212; for <b>years</b>, caf&eacute; &#x1F426;.</p><ul><li>one</li><li>two</li></ul><a title="a > b" href="/x">more</a></body></html>`);
  const client = new Client({ name: "t", version: "0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, "..", "src", "webtools.ts")] }));
  t.after(() => client.close());
  assert.deepEqual((await client.listTools()).tools.map((x) => x.name), ["read_page"]);
  const read = async (u: string) => (await client.callTool({ name: "read_page", arguments: { url: u } })) as any;

  const got = await read(url);
  assert.ok(!got.isError);
  assert.equal(got.content[0].text, "Ravens & crows\n\nRavens\n\nThey remember faces \u2014 for years, caf\u00e9 \u{1F426}.\n\n- one\n- two\n\nmore");

  const long = await read(await page(t, `<p>${"word ".repeat(10_000)}</p>`));
  assert.ok(long.content[0].text.length <= 20_000);
  assert.match(long.content[0].text, /cut here/);

  for (const bad of ["file:///etc/passwd", "ftp://example.com", "data:text/plain,hi", "not an address"]) {
    const r = await read(bad);
    assert.equal(r.isError, true, bad);
    assert.match(r.content[0].text, /http/);
  }
});

test("plain text keeps its shape, and a page in an older encoding is read right", async (t) => {
  assert.equal(await readPage(await page(t, "a\n  b < c\n", "text/plain")), "a\n  b < c");
  assert.equal(await readPage(await page(t, '{"a":1}', "application/json")), '{"a":1}');
  assert.equal(await readPage(await page(t, Buffer.from("caf\u00e9", "latin1"), "text/html; charset=iso-8859-1")), "caf\u00e9");
  assert.equal(await readPage(await page(t, Buffer.from('<meta charset="windows-1252"><p>caf\u00e9</p>', "latin1"), "text/html")), "caf\u00e9");
});

test("a name that is no entity stays as it is", async (t) => {
  assert.equal(await readPage(await page(t, "&constructor; &AUML; &Auml;")), "&constructor; &AUML; \u00c4");
});

test("an error page, a picture and an address nobody answers are errors", async (t) => {
  await assert.rejects(readPage(await page(t, "gone", "text/html", 404)), /404/);
  await assert.rejects(readPage(await page(t, Buffer.from([1, 2]), "image/png")), /image\/png/);
  await assert.rejects(readPage("http://127.0.0.1:9/"), /could not be reached/i);
});

test("a page without an end stops at the size limit", async (t) => {
  let sent = 0;
  const url = await site(t, (_, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    const more = () => {
      while (!res.destroyed && res.write("<p>again and again</p>".repeat(1000))) sent += 22_000;
      sent += 22_000;
    };
    res.on("drain", more);
    more();
  });
  assert.match(await readPage(url), /^again and again/);
  assert.ok(sent < 20_000_000, `${sent} bytes were sent`);
});

test("a page that stalls in the middle runs into the time limit", async (t) => {
  const url = await site(t, (_, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.write("<p>a start");
  });
  const t0 = Date.now();
  await assert.rejects(readPage(url, 300), /too long/);
  assert.ok(Date.now() - t0 < 5000);
});

test("a stray quote in a tag does not swallow the page", async (t) => {
  for (const tag of ["<p class=it's>", '<p class="a"">', "<p title='>", '<p a = "x > y" b=c">', "<p it's>"]) assert.equal(await readPage(await page(t, `<p>before</p>${tag}after</p>`)), "before\n\nafter", tag);
});

test("tags that never close do not make reading slow", async (t) => {
  const t0 = Date.now();
  for (const bit of ["<script", "<!--", "<a ", "<", "&", '<a b="', "<a b='>", "<a b=\"'", "<a it's "]) await readPage(await page(t, bit.repeat(200_000)));
  assert.ok(Date.now() - t0 < 5000);
});

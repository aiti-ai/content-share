import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { deriveTitle, executeSxcu } from "../src/sxcu/engine.ts";

async function mockServer(handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ url: req.url, body });
    await handler(req, res, body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, requests, close: () => { server.closeAllConnections?.(); return new Promise((r) => server.close(r)); } };
}

const JOPLIN_LIKE = (base) => ({
  Name: "Joplin", DestinationType: "TextUploader", RequestMethod: "POST",
  RequestURL: `${base}/notes?token=<token>`, Body: "JSON",
  Data: '{"title":"{{title}}","body":"{{content}}","parent_id":"{{parent_id}}"}',
  URL: "joplin://x-callback-url/openNote?id=$json:id$",
});

test("deriveTitle: skips stamp block, strips heading markers and emphasis, clamps", () => {
  const text = "> **系统**: Linux\n> **浏览器**: Chrome\n\n# **真标题** here\n\n正文";
  assert.equal(deriveTitle(text), "真标题 here");
  assert.equal(deriveTitle("plain first line"), "plain first line");
  assert.equal(deriveTitle("x".repeat(200)), "x".repeat(80));
  assert.equal(deriveTitle(""), "");
  assert.equal(deriveTitle("> **系统**: Linux\n\n"), "");
  assert.equal(deriveTitle("---\ntags: [a]\n---\n\n> **系统**: Linux\n真实标题"), "真实标题");
});

test("engine: empty title derives from content first line, body stays frontmatter-free", async () => {
  const mock = await mockServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "n1" }));
  });
  await executeSxcu(JOPLIN_LIKE(mock.base), { text: "第一行就是标题\n\n正文内容" },
    { provider: "joplin", values: { token: "tk" }, container: "" }, { title: "", tags: "" });
  const sent = JSON.parse(mock.requests[0].body);
  assert.equal(sent.title, "第一行就是标题");
  assert.ok(!sent.body.startsWith("---"), "derived title must not inject frontmatter into the body");
  assert.ok(sent.body.includes("正文内容"));
  await mock.close();
});

test("engine: explicit title wins and keeps the existing frontmatter behavior", async () => {
  const mock = await mockServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "n2" }));
  });
  await executeSxcu(JOPLIN_LIKE(mock.base), { text: "第一行\n正文" },
    { provider: "joplin", values: { token: "tk" } }, { title: "手填标题", tags: "" });
  const sent = JSON.parse(mock.requests[0].body);
  assert.equal(sent.title, "手填标题");
  assert.ok(sent.body.startsWith("---\ntitle: 手填标题"));
  await mock.close();
});

test("engine: siyuan-style path and gist-style description get the derived title", async () => {
  const mock = await mockServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    if (req.url.includes("/gists")) return res.end(JSON.stringify({ html_url: "https://gist.test/x" }));
    res.end(JSON.stringify({ data: "block1" }));
  });
  // siyuan-like: path is the doc name
  await executeSxcu({
    Name: "SiYuan", RequestMethod: "POST", RequestURL: `${mock.base}/createDocWithMd`, Body: "JSON",
    Data: '{"notebook":"nb1","path":"/{{title}}","markdown":"{{content}}"}',
    URL: "siyuan://blocks/$json:data$",
  }, { text: "文档名来自首行\n内容" }, { provider: "siyuan", values: {} }, { title: "", tags: "" });
  assert.equal(JSON.parse(mock.requests[0].body).path, "/文档名来自首行");
  // gist-like: description "{{title}} {{tags}}"
  await executeSxcu({
    Name: "Gitee", RequestMethod: "POST", RequestURL: `${mock.base}/gists`, Body: "JSON",
    Data: '{"description":"{{title}} {{tags}}","files":{"share.md":{"content":"{{content}}"}}}',
    URL: "$json:html_url$",
  }, { text: "gist 描述\n内容" }, { provider: "gitee-gist", values: {} }, { title: "", tags: "tag1" });
  assert.equal(JSON.parse(mock.requests[1].body).description, "gist 描述 tag1");
  await mock.close();
});

import test from "node:test";
import assert from "node:assert/strict";
import { faviconFromRequestURL, normalizeSxcu } from "../src/sxcu/normalize.ts";
import { Registry } from "../src/registry.ts";

test("faviconFromRequestURL: external https host → favicon; local/invalid hosts → none", () => {
  assert.equal(faviconFromRequestURL("https://paste.rs/"), "https://paste.rs/favicon.ico");
  assert.equal(faviconFromRequestURL("https://sm.ms/api/v2/upload?token=<token>"), "https://sm.ms/favicon.ico");
  assert.equal(faviconFromRequestURL("http://localhost:41184/notes?token=<token>"), undefined);
  assert.equal(faviconFromRequestURL("http://127.0.0.1:5230/api/v1/memos"), undefined);
  assert.equal(faviconFromRequestURL("http://[::1]:6806/api/notebook/lsNotebooks"), undefined);
  assert.equal(faviconFromRequestURL("ftp://example.com/x"), undefined);
  assert.equal(faviconFromRequestURL("not a url"), undefined);
});

test("normalizeSxcu exposes icon from the request URL", () => {
  const external = normalizeSxcu({ id: "paste.rs", config: { Name: "paste.rs", RequestURL: "https://paste.rs/" } });
  assert.equal(external.icon, "https://paste.rs/favicon.ico");
  const local = normalizeSxcu({ id: "joplin", config: { Name: "Joplin", RequestURL: "http://localhost:41184/notes?token=<token>" } });
  assert.equal(local.icon, undefined);
});

test("registry catalog: bundled external providers carry icons, local services do not", async () => {
  const reg = new Registry();
  await reg.init();
  const paste = reg.get("paste.rs");
  assert.ok(paste?.icon?.startsWith("https://paste.rs/"));
  const joplin = reg.get("joplin");
  assert.equal(joplin?.icon, undefined);
  const oss = reg.get("aliyun-oss");
  assert.equal(oss?.icon, undefined);
});

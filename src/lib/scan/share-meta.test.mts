import assert from "node:assert/strict";
import { test } from "node:test";

import { SITE_ORIGIN, shareMetadata } from "./share-meta.ts";

test("a shared report carries absolute og and twitter tags with the card", () => {
  const m = shareMetadata("tok-123", "vital.agency: named in 3 of 12");
  const og = m.openGraph as { title: string; description: string; url: string; images: Array<{ url: string; width: number; height: number }> };
  assert.equal(og.title, "vital.agency: named in 3 of 12");
  assert.ok(og.description.length > 10);
  assert.equal(og.url, `${SITE_ORIGIN}/scan/tok-123`);
  assert.equal(og.images[0]!.url, `${SITE_ORIGIN}/api/scan/tok-123/card`);
  assert.ok(og.images[0]!.url.startsWith("https://"));
  assert.deepEqual([og.images[0]!.width, og.images[0]!.height], [1200, 630]);
  const tw = m.twitter as { card: string; images: string[] };
  assert.equal(tw.card, "summary_large_image");
  assert.equal(tw.images[0], og.images[0]!.url);
});

test("the token is encoded in the card and page URLs", () => {
  const m = shareMetadata("a/b c", "t");
  assert.ok((m.openGraph as { url: string }).url.endsWith("/scan/a%2Fb%20c"));
});

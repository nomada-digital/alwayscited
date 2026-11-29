import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("every list of tracked prompts has a Copy control on each prompt (29 Nov 2026)", () => {
  assert.match(src("./PromptBox.tsx"), /export function CopyPrompt\(\{ text \}: \{ text: string \}\)/);
  assert.match(src("./PromptBox.tsx"), /aria-label=\{`Copy prompt: \$\{text\}`\}/);
  assert.match(src("./PromptManager.tsx"), /<CopyPrompt text=\{p\.text\} \/>/);
  assert.match(src("./ClusterEditor.tsx"), /<CopyPrompt text=\{p\.text\} \/>/);
  assert.match(src("../../app/dashboards/[client]/ai/page.tsx"), /<CopyPrompt text=\{p\.text\} \/>/);
});

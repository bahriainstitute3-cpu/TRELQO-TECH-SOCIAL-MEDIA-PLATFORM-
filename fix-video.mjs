import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const skip = ["node_modules", ".next", ".git", "backup"];

function tagEnd(s, i) {
  let depth = 0, quote = null;
  for (; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === quote && s[i - 1] !== "\\") quote = null; }
    else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return i;
  }
  return -1;
}

function walk(dir) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, item.name);
    if (item.isDirectory()) {
      if (!skip.includes(item.name)) walk(file);
    } else if (/\.(tsx|jsx)$/.test(item.name)) fix(file);
  }
}

function fix(file) {
  const original = readFileSync(file, "utf8");
  let text = original;
  const starts = [...original.matchAll(/<video(?=[\s/>])/g)].map(m => m.index);

  for (const start of starts.reverse()) {
    const end = tagEnd(text, start);
    if (end === -1) continue;
    const tag = text.slice(start, end + 1)
      .replace(/\s+(autoPlay|preload)(=(\{[^{}]*\}|"[^"]*"))?(?=[\s/>])/g, "")
      .replace(/^<video/, '<video preload="none"');
    text = text.slice(0, start) + tag + text.slice(end + 1);
  }

  if (text !== original) {
    writeFileSync(file, text);
    console.log("Fixed:", file);
  }
}

walk(".");
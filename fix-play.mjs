import { readFileSync, writeFileSync } from "node:fs";

const file = "app/page.tsx";
let code = readFileSync(file, "utf8");

const pattern = /if \(candidate === activeVideo\) void candidate\.play\(\)\.catch\(\(\) => \{\}\);\s*else candidate\.pause\(\);|if \(candidate !== activeVideo\) candidate\.pause\(\);/;

const replacement = `candidate.dataset.active = String(candidate === activeVideo);
    if (candidate !== activeVideo) candidate.pause();
    else if (candidate.paused) setTimeout(() => {
      if (candidate.dataset.active === 'true' && feedVideoVisibility.has(candidate)) void candidate.play().catch(() => {});
    }, 1000);`;

if (!code.includes("candidate.dataset.active")) {
  if (!pattern.test(code)) throw new Error("Line nahi mili");
  code = code.replace(pattern, () => replacement);
}
code = code.replace('preload="none" controls ref={videoRef}', 'preload="none" ref={videoRef}');

writeFileSync(file, code);
console.log("Ho gaya");
import { readFileSync, writeFileSync } from "node:fs";

const file = "app/page.tsx";
let code = readFileSync(file, "utf8");

function change(pattern, replacement) {
  if (!pattern.test(code)) throw new Error("Line nahi mili: " + pattern);
  code = code.replace(pattern, () => replacement);
}

// Khud play hona band, screen se bahar jate hi pause
change(
  /if \(candidate === activeVideo\) void candidate\.play\(\)\.catch\(\(\) => \{\}\);\s*else candidate\.pause\(\);/,
  "if (candidate !== activeVideo) candidate.pause();"
);

// Play button dikhao
change(
  /<video preload="none" ref=\{videoRef\}/,
  '<video preload="none" controls ref={videoRef}'
);

writeFileSync(file, code);
console.log("done ");
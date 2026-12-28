import { readFileSync, writeFileSync } from "node:fs";

const file = "app/page.tsx";
const code = readFileSync(file, "utf8");
const old = "const useCloud = !['private', 'only_me'].includes(field('visibility'));";

if (!code.includes(old)) throw new Error("Line nahi mili");

writeFileSync(file, code.replace(old,
  "const useCloud = profile?.is_private === false && !['private', 'only_me'].includes(field('visibility'));"
));
console.log("Ho gaya");
import { readFileSync, writeFileSync } from "node:fs";

const file = "app/page.tsx";
let code = readFileSync(file, "utf8");

if (code.includes("const useCloud")) throw new Error("Pehle hi lag chuka hai");
if (!code.includes("uploadToCloudinary")) throw new Error("Import line missing hai");

function change(pattern, make) {
  if (!pattern.test(code)) throw new Error("Line nahi mili: " + pattern);
  code = code.replace(pattern, make);
}

change(
  /const bucket: MediaBucket = mediaType === 'video' \? 'videos' : 'posts';/,
  (m) => `const useCloud = !['private', 'only_me'].includes(field('visibility'));\n        ${m}`
);

change(
  /const uploadMedia = preparedFiles\[index\];/,
  (m) => `${m}
            if (useCloud) {
              setMessage('Uploading...');
              mediaUrls.push(await uploadToCloudinary(uploadMedia));
              continue;
            }`
);

change(
  /if \(mediaType === 'video'\) \{(\s*)const thumbnail = await createVideoThumbnail\(preparedFiles\[0\]\);/,
  (m, space) => `if (mediaType === 'video' && useCloud) {
            thumbnailUrl = mediaUrls[0].replace('q_auto,', 'so_0,q_auto,').replace(/\\.\\w+$/, '.jpg');
          } else if (mediaType === 'video') {${space}const thumbnail = await createVideoThumbnail(preparedFiles[0]);`
);

writeFileSync(file, code);
console.log("Ho gaya");
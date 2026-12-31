const CLOUD = "vqxezmpo";
const MAX_SECONDS = 100;

function videoSeconds(file: File): Promise<number> {
  return new Promise(resolve => {
    const video = document.createElement("video");
    const src = URL.createObjectURL(file);
    const done = (seconds: number) => { URL.revokeObjectURL(src); resolve(seconds); };
    video.preload = "metadata";
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(0);
    video.src = src;
  });
}

export async function uploadMedia(file: File, userId: string) {
  const isVideo = file.type.startsWith("video/");
  const seconds = isVideo ? await videoSeconds(file) : 0;
  // Camera recordings can report Infinity; the camera already limits them to 60 seconds.
  if (Number.isFinite(seconds) && seconds > MAX_SECONDS) throw new Error("Video 100 seconds or shorter only");

  const form = new FormData();
  form.append("file", file);
  form.append("upload_preset", "trelqo_upload");
  // user ke naam ka folder, taake wahi apni file delete kar sake
  form.append("public_id", `${userId}/${crypto.randomUUID()}`);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUD}/${isVideo ? "video" : "image"}/upload`,
    { method: "POST", body: form }
  );
  if (!res.ok) {
    const problem = await res.json().catch(() => null);
    throw new Error(`Cloudinary upload failed: ${problem?.error?.message ?? res.status}`);
  }
  const data = await res.json();
  const options = isVideo ? "q_auto,w_720,c_limit" : "f_auto,q_auto,w_1080,c_limit";
  return data.secure_url.replace("/upload/", `/upload/${options}/`) as string;
}

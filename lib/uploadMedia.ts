export async function uploadMedia(file: File) {
  const isVideo = file.type.startsWith("video/");
  const maxMB = isVideo ? 40 : 10;
  if (file.size > maxMB * 1024 * 1024) throw new Error(`Max ${maxMB} MB`);

  const form = new FormData();
  form.append("file", file);
  form.append("upload_preset", "trelqo_upload");

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/vqxezmpo/${isVideo ? "video" : "image"}/upload`,
    { method: "POST", body: form }
  );
  if (!res.ok) throw new Error("Upload fail");
  const data = await res.json();
  const options = isVideo ? "q_auto,w_720,c_limit" : "f_auto,q_auto,w_1080,c_limit";
  return data.secure_url.replace("/upload/", `/upload/${options}/`) as string;
}
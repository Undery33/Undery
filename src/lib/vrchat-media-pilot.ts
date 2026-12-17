import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import manifest from "./vrchat-media-pilot.json";

type Variant = "original" | "thumbnail";
type Asset = { mime: string; size: number; sha256: string };
type Remote = Asset & { url: string };
const approved: Record<string, Record<Variant, Asset>> = manifest;
const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

// Only these pre-verified public objects have a CDN copy. Never construct a URL
// from an arbitrary request path, or automatically opt new uploads into the pilot.
function asset(id: string, group: "birthday" | "video", variant: Variant): Remote | undefined {
  if (process.env.VRCHAT_MEDIA_PILOT === "off") return;
  const record = approved[digest(group + ":" + id)]?.[variant];
  if (!record) return;
  const url = "https://media.undery.link/vrchat/pilot/v1/" + digest(id) + "/" + variant + "-" + record.sha256;
  return { ...record, url };
}

export function publicPilotFile(id: string, variant: Variant, item: { type: string; tags: string[]; mime: string }) {
  const birthday = item.type === "photo" && item.tags.includes("birthday");
  const video = item.type === "video" && !item.tags.some(tag => tag === "birthday" || tag === "birthday-art");
  if (!birthday && !video) return;
  const file = asset(id, birthday ? "birthday" : "video", variant);
  if (file?.mime === (variant === "thumbnail" ? "image/webp" : item.mime)) return file;
}

function matches(response: Response, file: Remote, range?: [number, number]) {
  const h = response.headers;
  const length = range ? range[1] - range[0] + 1 : file.size;
  return response.status === (range ? 206 : 200) && h.get("content-type") === file.mime
    && !h.has("content-encoding") && h.get("content-length") === String(length)
    && h.get("x-amz-meta-sha256") === file.sha256
    && (!range || h.get("content-range") === "bytes " + range.join("-") + "/" + file.size);
}

// Check availability before redirecting. Preserve the API's immediate HEAD and
// 206 responses for clients that don't follow redirects. Forward no cookies.
export async function servePilotFile(request: Request, file: Remote, range: [number, number] | null) {
  const part = request.method === "GET" && range ? range : undefined;
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 2500);
  try {
    const response = await fetch(file.url, {
      method: part ? "GET" : "HEAD", cache: "no-store", redirect: "error",
      signal: AbortSignal.any([request.signal, deadline.signal]),
      headers: part ? { Range: "bytes=" + part.join("-") } : {},
    });
    if (!matches(response, file, part) || (part && !response.body)) {
      await response.body?.cancel();
      return;
    }
    const headers = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    if (request.method === "GET" && !range) {
      headers.set("Location", file.url);
      return new Response(null, { status: 307, headers });
    }
    headers.set("Content-Type", file.mime);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Content-Length", String(range ? range[1] - range[0] + 1 : file.size));
    if (range) headers.set("Content-Range", "bytes " + range.join("-") + "/" + file.size);
    return new Response(part ? response.body : null, { status: range ? 206 : 200, headers });
  } catch {
    // A missing object, timeout or invalid response must leave the local copy usable.
    return;
  } finally {
    clearTimeout(timer);
  }
}

async function verifiedPhoto(file: Remote, signal: AbortSignal) {
  try {
    const response = await fetch(file.url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!matches(response, file) || !response.body) {
      await response.body?.cancel();
      return;
    }
    const photo = Buffer.alloc(file.size);
    const reader = response.body.getReader();
    let offset = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > file.size) {
        await reader.cancel();
        return;
      }
      photo.set(value, offset);
      offset += value.length;
    }
    if (offset === file.size && digest(photo) === file.sha256) return photo;
  } catch {
    return;
  }
}

// Verify the whole pilot image before yielding its first ZIP chunk. At most one
// concurrent archive holds a remote image. All others stream from local storage.
let readingPhoto = false;
export async function* birthdayOriginal(id: string, localPath: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const file = asset(id, "birthday", "original");
  if (file && !readingPhoto && file.mime.startsWith("image/") && file.size <= 32 * 1024 * 1024) {
    readingPhoto = true;
    try {
      const photo = await verifiedPhoto(file, signal);
      if (photo) {
        const step = 64 * 1024;
        for (let start = 0; start < photo.length; start += step) {
          signal.throwIfAborted();
          yield photo.subarray(start, start + step);
        }
        return;
      }
    } finally {
      readingPhoto = false;
    }
  }
  signal.throwIfAborted();
  yield* createReadStream(localPath, { signal });
}

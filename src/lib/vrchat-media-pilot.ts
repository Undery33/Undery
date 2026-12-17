import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import manifest from "./vrchat-media-pilot.json";
import { decodeRecord, uploadKey, type Variant, type Asset } from "./vrchat-s3-record";

type Remote = Asset & { url: string };
const approved: Record<string, Partial<Record<Variant, Asset>>> = manifest;
const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

// Only these pre-verified public objects have a CDN copy. Never construct a URL
// from an arbitrary request path, or automatically opt new uploads into the published list.
function asset(id: string, group: "birthday" | "video" | "gallery" | "birthday-art" | "static", variant: Variant): Remote | undefined {
  if (process.env.VRCHAT_MEDIA_PILOT === "off") return;
  const record = approved[digest(group + ":" + id)]?.[variant];
  if (!record) return;
  const url = "https://media.undery.link/vrchat/pilot/v1/" + digest(id) + "/" + variant + "-" + record.sha256;
  return { ...record, url };
}

export function publicPilotFile(id: string, variant: Variant, item: { type: string; tags: string[]; mime: string; fingerprint?: string }) {
  if (item.type !== "photo" && item.type !== "video") return;
  const birthday = item.tags.includes("birthday");
  const art = item.tags.includes("birthday-art");
  if (item.type === "video" && (birthday || art)) return;
  const stored = decodeRecord(item.fingerprint, item.type, item.mime);
  if (stored) {
    const file = stored[variant];
    return { ...file, url: "https://media.undery.link/" + uploadKey(id, variant, file) };
  }
  const group = item.type === "video" ? "video" : birthday ? "birthday" : art ? "birthday-art" : "gallery";
  const file = asset(id, group, variant);
  if (file?.mime === (variant === "thumbnail" ? "image/webp" : item.mime)) return file;
}

// Only entries present in the checked-in manifest can result in an upstream
// request. A URL, arbitrary bucket key or filesystem path cannot be supplied.
export function staticImage(path: string) {
  if (!/^\/(?:favicon\.ico|(?:_next\/static\/media|vrchat\/(?:christmas\/)?assets|valorant\/assets)\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:ico|png|webp|svg|jpg|jpeg|avif|gif))$/u.test(path)) return;
  const file = asset(path, "static", "original");
  if (file?.mime.startsWith("image/")) return file;
}

function matches(response: Response, file: Remote, range?: [number, number]) {
  const h = response.headers;
  const length = range ? range[1] - range[0] + 1 : file.size;
  return response.status === (range ? 206 : 200) && h.get("content-type") === file.mime
    && !h.has("content-encoding") && h.get("content-length") === String(length)
    && h.get("x-amz-meta-sha256") === file.sha256
    && (!range || h.get("content-range") === "bytes " + range.join("-") + "/" + file.size);
}

// Keep the browser on the site origin. Only a normalized Range may leave the
// backend. No viewer credentials go upstream and storage headers stay private.
export async function servePilotFile(request: Request, file: Remote, range: [number, number] | null) {
  const part = request.method === "GET" && range ? range : undefined;
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 8000);
  try {
    const response = await fetch(file.url, {
      method: request.method === "HEAD" ? "HEAD" : "GET", cache: "no-store", redirect: "error",
      signal: AbortSignal.any([request.signal, deadline.signal]),
      headers: { "Accept-Encoding": "identity", ...(part ? { Range: "bytes=" + part.join("-") } : {}) },
    });
    if (!matches(response, file, part) || (request.method !== "HEAD" && !response.body)) {
      await response.body?.cancel();
      return;
    }
    const headers = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    headers.set("X-Media-Source", "storage");
    headers.set("Content-Type", file.mime);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Content-Length", String(range ? range[1] - range[0] + 1 : file.size));
    if (range) headers.set("Content-Range", "bytes " + range.join("-") + "/" + file.size);
    return new Response(request.method === "HEAD" ? null : response.body, { status: range ? 206 : 200, headers });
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
      cache: "no-store", redirect: "error", headers: { "Accept-Encoding": "identity" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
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

// Serialize the verified per-photo buffers across archives. A concurrent ZIP
// must never depend on the presence of a local original after migration.
let available = Promise.resolve();
export async function* birthdayOriginal(id: string, localPath: string, signal: AbortSignal,
  uploaded: () => Promise<Remote | undefined>) {
  signal.throwIfAborted();
  const file = asset(id, "birthday", "original") ?? await uploaded();
  if (file && file.mime.startsWith("image/") && file.size <= 32 * 1024 * 1024) {
    const previous = available;
    let release!: () => void;
    available = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try {
      signal.throwIfAborted();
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
      release();
    }
  }
  signal.throwIfAborted();
  yield* createReadStream(localPath, { signal });
}

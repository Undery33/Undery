import { staticImage, servePilotFile } from "@/lib/vrchat-media-pilot";
import { byteRange } from "@/lib/vrchat-media-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The public URLs are unchanged. A 503 here is an internal instruction to
// the container proxy to use the file bundled with the same release.
export async function GET(request: Request) {
  const paths = new URL(request.url).searchParams.getAll("path");
  const file = paths.length === 1 && staticImage(paths[0]);
  const miss = () => new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  if (!file) return miss();
  const header = request.headers.get("range");
  const range = header ? byteRange(header, file.size) : null;
  if (header && !range) return new Response(null, { status: 416, headers: {
    "Content-Range": "bytes */" + file.size, "Cache-Control": "no-store",
  } });
  const response = await servePilotFile(request, file, range);
  if (!response) return miss();
  response.headers.set("Cache-Control", "public, max-age=300, must-revalidate");
  if (file.mime === "image/svg+xml") response.headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  return response;
}

export const HEAD = GET;

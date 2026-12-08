import "server-only";
import { put, get, del } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { validatePrivateGlb, PRIVATE_GLB_MAX_BYTES } from "./validate-private-glb";

const PREFIX = "member-world-glb/";
function options() {
  const token = process.env.MEMBER_WORLD_PRIVATE_BLOB_READ_WRITE_TOKEN?.trim();
  if (!token) throw new Error("PRIVATE_WORLD_STORAGE_NOT_CONFIGURED");
  return { token };
}
function checkedPath(path: string) {
  if (!/^member-world-glb\/[0-9a-f-]{36}\.glb$/.test(path)) throw new Error("INVALID_PRIVATE_ASSET_PATH");
  return path;
}
/** Server-only adapter. Callers must authorize the actor before invoking any operation. */
export async function storePrivateWorldGlb(file: File) {
  if (!file.name.toLowerCase().endsWith(".glb") || file.size > PRIVATE_GLB_MAX_BYTES) throw new Error("INVALID_GLB_FILE");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validatePrivateGlb(bytes);
  if (!validation.ok) throw new Error("INVALID_GLB:" + validation.reason);
  const pathname = PREFIX + randomUUID() + ".glb";
  await put(pathname, bytes, { ...options(), access: "private", addRandomSuffix: false, contentType: "model/gltf-binary" });
  return { pathname, sizeBytes: bytes.length };
}
export async function readPrivateWorldGlb(pathname: string) {
  return get(checkedPath(pathname), { ...options(), access: "private" });
}
export async function removePrivateWorldGlb(pathname: string) {
  await del(checkedPath(pathname), options());
}

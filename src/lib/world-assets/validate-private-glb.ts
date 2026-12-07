// Preliminary structural gate; not a substitute for full glTF validation or sandboxed decoding.
export const PRIVATE_GLB_MAX_BYTES = 4 * 1024 * 1024;
export function validatePrivateGlb(bytes: Uint8Array): { ok: true } | { ok: false; reason: string } {
  const fail = (reason: string) => ({ ok: false as const, reason });
  if (bytes.length < 20 || bytes.length > PRIVATE_GLB_MAX_BYTES) return fail("SIZE");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0,true) !== 0x46546c67 || view.getUint32(4,true) !== 2 || view.getUint32(8,true) !== bytes.length) return fail("HEADER");
  let offset = 12, json: any, binLength = 0, chunks = 0;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) return fail("CHUNK_HEADER");
    const size = view.getUint32(offset,true), type = view.getUint32(offset+4,true);
    offset += 8;
    if (size % 4 || size > bytes.length-offset) return fail("CHUNK_LENGTH");
    if (chunks === 0 && type === 0x4e4f534a) {
      if (size > 1024*1024) return fail("JSON_SIZE");
      try { json = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(offset,offset+size))); }
      catch { return fail("JSON"); }
    } else if (chunks === 1 && type === 0x004e4942) { binLength = size; }
    else return fail("CHUNK_TYPE");
    chunks++; offset += size;
  }
  if (!json || json.asset?.version !== "2.0") return fail("ASSET_VERSION");
  const stack: unknown[] = [json]; let visited = 0;
  while (stack.length) {
    const value = stack.pop();
    if (++visited > 200000) return fail("JSON_COMPLEXITY");
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (key === "uri") return fail("EXTERNAL_OR_INLINE_URI");
        if (key === "extensions" || key === "extensionsUsed" || key === "extensionsRequired") {
          const allowed = new Set(["KHR_materials_clearcoat","KHR_materials_emissive_strength","KHR_materials_unlit","KHR_texture_transform"]);
          const names = Array.isArray(child) ? child : child && typeof child === "object" ? Object.keys(child) : [];
          if (names.some(n => typeof n !== "string" || !allowed.has(n))) return fail("EXTENSION");
        }
        stack.push(child);
      }
    }
  }
  if (!Array.isArray(json.buffers) || json.buffers.length !== 1 || !Number.isSafeInteger(json.buffers[0]?.byteLength) || json.buffers[0].byteLength <= 0 || json.buffers[0].byteLength > binLength || binLength-json.buffers[0].byteLength > 3) return fail("BUFFER");
  for (const [key, limit] of Object.entries({nodes:2000, meshes:1000, accessors:4000, images:64, textures:128, materials:256, animations:64})) {
    if (json[key] !== undefined && (!Array.isArray(json[key]) || json[key].length > limit)) return fail("RESOURCE_COUNT");
  }
  return {ok:true};
}

export const MAX_CHARACTER_BYTES = 50 * 1024 * 1024;
export type CharacterInspection = { animationNames: string[]; skinCount: number; meshCount: number };
export function inspectCharacterGlb(bytes: ArrayBuffer): CharacterInspection {
  if (bytes.byteLength < 20 || bytes.byteLength > MAX_CHARACTER_BYTES) throw new Error("Invalid GLB size");
  const view = new DataView(bytes);
  if (view.getUint32(0,true) !== 0x46546c67 || view.getUint32(4,true) !== 2 || view.getUint32(8,true) !== bytes.byteLength) throw new Error("Invalid GLB header");
  const length = view.getUint32(12,true);
  if (view.getUint32(16,true) !== 0x4e4f534a || length % 4 || length > bytes.byteLength - 20 || length > 8 * 1024 * 1024) throw new Error("Invalid GLB JSON chunk");
  const doc = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(new Uint8Array(bytes,20,length)));
  if (!doc || doc.asset?.version !== "2.0" || !Array.isArray(doc.meshes) || !doc.meshes.length) throw new Error("GLB must contain a mesh");
  for (const entry of [...(doc.buffers ?? []), ...(doc.images ?? [])]) {
    if (entry.uri !== undefined) throw new Error("Character must embed all buffers and textures");
  }
  let offset = 20 + length;
  while (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) throw new Error("Truncated GLB chunk");
    const size = view.getUint32(offset,true);
    if (size % 4 || size > bytes.byteLength - offset - 8) throw new Error("Invalid GLB chunk length");
    offset += 8 + size;
  }
  return { animationNames: (doc.animations ?? []).map((a: {name?: unknown}, i: number) => typeof a.name === "string" && a.name.trim() ? a.name.slice(0,160) : `Animation ${i+1}`), skinCount: (doc.skins ?? []).length, meshCount: doc.meshes.length };
}

/**
 * Minimal glTF 2.0 binary writer (legacy FB.glb, verbatim): meshes, instanced meshes, PBR base
 * colour, alpha, PNG textures. World transforms are baked into vertices so any viewer shows exactly
 * what the camera saw. `T` is the three.js namespace; `texToPng(texture)` resolves to PNG bytes or null.
 */
export async function buildGLB(T, root, texToPng) {
  root.updateMatrixWorld(true);
  const json = { asset: { version: '2.0', generator: 'FlowBlocks 3D' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
  const chunks = []; let offset = 0;
  const pushView = (typed, target) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (offset % 4)) % 4; if (pad) { chunks.push(new Uint8Array(pad)); offset += pad; }
    chunks.push(bytes); const view = { buffer: 0, byteOffset: offset, byteLength: bytes.byteLength }; if (target) view.target = target;
    offset += bytes.byteLength; json.bufferViews.push(view); return json.bufferViews.length - 1;
  };
  const matKey = new Map(); const texIndex = new Map();
  const material = async (m) => {
    const tex = m.map || null;
    const c = m.color ? m.color : new T.Color(1, 1, 1);
    const op = typeof m.opacity === 'number' ? m.opacity : 1;
    if (op < 0.01) return -1;
    const key = `${c.getHexString()}|${op.toFixed(3)}|${tex ? tex.uuid : ''}|${m.emissive ? m.emissive.getHexString() + m.emissiveIntensity : ''}`;
    if (matKey.has(key)) return matKey.get(key);
    const mat = { pbrMetallicRoughness: { baseColorFactor: [c.r, c.g, c.b, op], metallicFactor: m.metalness || 0, roughnessFactor: typeof m.roughness === 'number' ? m.roughness : 1 }, doubleSided: m.side === T.DoubleSide };
    if (op < 0.999 || tex || m.transparent) mat.alphaMode = 'BLEND';
    if (m.emissive && m.emissiveIntensity > 0) mat.emissiveFactor = [m.emissive.r * m.emissiveIntensity, m.emissive.g * m.emissiveIntensity, m.emissive.b * m.emissiveIntensity];
    if (tex) {
      if (!texIndex.has(tex.uuid)) {
        const png = await texToPng(tex);
        if (png) {
          json.images = json.images || []; json.textures = json.textures || []; json.samplers = json.samplers || [{ magFilter: 9729, minFilter: 9987 }];
          json.images.push({ bufferView: pushView(png), mimeType: 'image/png' });
          json.textures.push({ source: json.images.length - 1, sampler: 0 });
          texIndex.set(tex.uuid, json.textures.length - 1);
        } else texIndex.set(tex.uuid, -1);
      }
      const ti = texIndex.get(tex.uuid); if (ti >= 0) mat.pbrMetallicRoughness.baseColorTexture = { index: ti };
    }
    json.materials.push(mat); matKey.set(key, json.materials.length - 1); return json.materials.length - 1;
  };
  const addGeometry = async (geo, matrix, mat, mode) => {
    const pos = geo.attributes.position; if (!pos || !pos.count) return;
    const mi = await material(mat); if (mi < 0) return;
    const n = pos.count; const P = new Float32Array(n * 3); const v = new T.Vector3();
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(matrix); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; min[0] = Math.min(min[0], v.x); min[1] = Math.min(min[1], v.y); min[2] = Math.min(min[2], v.z); max[0] = Math.max(max[0], v.x); max[1] = Math.max(max[1], v.y); max[2] = Math.max(max[2], v.z); }
    const attrs = {};
    json.accessors.push({ bufferView: pushView(P, 34962), componentType: 5126, count: n, type: 'VEC3', min, max }); attrs.POSITION = json.accessors.length - 1;
    if (geo.attributes.normal && mode === 4) {
      const nm = new T.Matrix3().getNormalMatrix(matrix); const N = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(geo.attributes.normal, i).applyMatrix3(nm).normalize(); N[i * 3] = v.x; N[i * 3 + 1] = v.y; N[i * 3 + 2] = v.z; }
      json.accessors.push({ bufferView: pushView(N, 34962), componentType: 5126, count: n, type: 'VEC3' }); attrs.NORMAL = json.accessors.length - 1;
    }
    if (geo.attributes.uv && mat.map) {
      const uv = geo.attributes.uv; const UV = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { UV[i * 2] = uv.getX(i); UV[i * 2 + 1] = 1 - uv.getY(i); }
      json.accessors.push({ bufferView: pushView(UV, 34962), componentType: 5126, count: n, type: 'VEC2' }); attrs.TEXCOORD_0 = json.accessors.length - 1;
    }
    const prim = { attributes: attrs, material: mi, mode };
    if (geo.index) { const I = new Uint32Array(geo.index.array); json.accessors.push({ bufferView: pushView(I, 34963), componentType: 5125, count: I.length, type: 'SCALAR' }); prim.indices = json.accessors.length - 1; }
    json.meshes.push({ primitives: [prim] }); json.nodes.push({ mesh: json.meshes.length - 1 }); json.scenes[0].nodes.push(json.nodes.length - 1);
  };
  const jobs = [];
  root.traverseVisible((obj) => {
    if (obj.userData && obj.userData.skipGlb) return;
    if (obj.isPoints) return;
    if (obj.isInstancedMesh) {
      const m = new T.Matrix4();
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, m); const world = obj.matrixWorld.clone().multiply(m);
        const mat = obj.material.clone(); if (obj.instanceColor) { const c = new T.Color(); obj.getColorAt(i, c); mat.color = c; }
        jobs.push([obj.geometry, world, mat, 4]);
      }
      return;
    }
    if (obj.isMesh) jobs.push([obj.geometry, obj.matrixWorld, obj.material, 4]);
    else if (obj.isLineSegments) jobs.push([obj.geometry, obj.matrixWorld, obj.material, 1]);
    else if (obj.isLineLoop) jobs.push([obj.geometry, obj.matrixWorld, obj.material, 2]);
  });
  for (const j of jobs) await addGeometry(...j);
  const pad4 = (n) => (4 - (n % 4)) % 4;
  const tail = pad4(offset); if (tail) { chunks.push(new Uint8Array(tail)); offset += tail; }
  json.buffers.push({ byteLength: offset });
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jp = pad4(jsonBytes.length); if (jp) { const b = new Uint8Array(jsonBytes.length + jp); b.set(jsonBytes); b.fill(0x20, jsonBytes.length); jsonBytes = b; }
  const total = 12 + 8 + jsonBytes.length + 8 + offset;
  const head = new DataView(new ArrayBuffer(20));
  head.setUint32(0, 0x46546C67, true); head.setUint32(4, 2, true); head.setUint32(8, total, true);
  head.setUint32(12, jsonBytes.length, true); head.setUint32(16, 0x4E4F534A, true);
  const binHead = new DataView(new ArrayBuffer(8)); binHead.setUint32(0, offset, true); binHead.setUint32(4, 0x004E4942, true);
  return new Blob([head.buffer, jsonBytes, binHead.buffer, ...chunks], { type: 'model/gltf-binary' });
}

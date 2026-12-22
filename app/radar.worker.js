// NOAA MRMS PrecipRate: gzip > GRIB2 > 16-bit PNG, 0.01° over the lower 48 states.
const STEP = 4; // output cells of 0.04°
const inflate = (data, kind) =>
  new Response(
    new Blob([data]).stream().pipeThrough(new DecompressionStream(kind)),
  ).arrayBuffer();
self.onmessage = async ({ data: url }) => {
  try {
    const r = await fetch(url);
    if (!r.ok) throw Error("NOAA radar returned " + r.status);
    self.postMessage(
      await decode(await inflate(await r.arrayBuffer(), "gzip")),
    );
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
async function decode(buffer) {
  const v = new DataView(buffer),
    b = new Uint8Array(buffer);
  const signed = (at) => (v.getUint16(at) & 0x7fff) * (b[at] & 0x80 ? -1 : 1);
  let nx, ny, north, west, R, E, D, png;
  for (let p = 16; v.getUint32(p) !== 0x37373737; p += v.getUint32(p)) {
    const s = b[p + 4];
    if (s === 3) {
      if (b[p + 71] !== 0) throw Error("Unexpected radar grid");
      nx = v.getUint32(p + 30);
      ny = v.getUint32(p + 34);
      north = v.getUint32(p + 46) / 1e6;
      west = v.getUint32(p + 50) / 1e6 - 360;
    } else if (s === 5) {
      if (v.getUint16(p + 9) !== 41 || b[p + 19] !== 16)
        throw Error("Unexpected radar packing");
      R = v.getFloat32(p + 11);
      E = signed(p + 15);
      D = signed(p + 17);
    } else if (s === 7) png = b.subarray(p + 5, p + v.getUint32(p));
  }
  const pv = new DataView(png.buffer, png.byteOffset),
    idat = [];
  for (let p = 8; p < png.length;) {
    const len = pv.getUint32(p);
    if (pv.getUint32(p + 4) === 0x49444154)
      idat.push(png.subarray(p + 8, p + 8 + len));
    p += len + 12;
  }
  const raw = new Uint8Array(await inflate(new Blob(idat), "deflate")),
    row = nx * 2;
  const ox = Math.floor(nx / STEP),
    oy = Math.floor(ny / STEP),
    sum = new Float32Array(ox * oy),
    seen = new Uint8Array(ox * oy);
  let prev = new Uint8Array(row);
  for (let y = 0; y < ny; y++) {
    const at = y * (row + 1),
      filter = raw[at],
      line = raw.subarray(at + 1, at + 1 + row);
    for (let i = 0; i < row; i++) {
      const a = i > 1 ? line[i - 2] : 0,
        up = prev[i],
        c = i > 1 ? prev[i - 2] : 0;
      if (filter === 1) line[i] += a;
      else if (filter === 2) line[i] += up;
      else if (filter === 3) line[i] += (a + up) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(up - c),
          pb = Math.abs(a - c),
          pc = Math.abs(a + up - 2 * c);
        line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
    }
    prev = line;
    const j = Math.floor(y / STEP);
    if (j >= oy) break;
    for (let x = 0; x < ox * STEP; x++) {
      const mm = (R + (line[x * 2] * 256 + line[x * 2 + 1]) * 2 ** E) / 10 ** D;
      // Negative values mark missing or uncovered cells.
      if (mm >= 0) {
        const k = j * ox + Math.floor(x / STEP);
        sum[k] += mm;
        seen[k]++;
      }
    }
  }
  const values = sum.map((s, i) =>
    seen[i] >= (STEP * STEP) / 2 ? s / seen[i] : -1,
  );
  return {
    nx: ox,
    ny: oy,
    north: north + 0.005,
    west: west - 0.005,
    step: STEP / 100,
    values,
  };
}

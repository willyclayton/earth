// Minimal GRIB2 reader for NOAA GFS fields: regular lat/lon grid, no bitmap,
// complex packing with spatial differencing (data template 5.3).
export function decode(buffer) {
  const view = new DataView(buffer),
    bytes = new Uint8Array(buffer);
  const signed = (at, n) => {
    let v = bytes[at] & 0x7f;
    for (let i = 1; i < n; i++) v = v * 256 + bytes[at + i];
    return bytes[at] & 0x80 ? -v : v;
  };
  if (view.getUint32(0) !== 0x47524942 || bytes[7] !== 2)
    throw Error("Not GRIB2");
  let nx, ny, P;
  for (let p = 16; view.getUint32(p) !== 0x37373737; p += view.getUint32(p)) {
    const section = bytes[p + 4];
    if (section === 3) {
      if (view.getUint16(p + 12) !== 0 || bytes[p + 71] !== 0)
        throw Error("Unsupported grid");
      nx = view.getUint32(p + 30);
      ny = view.getUint32(p + 34);
    } else if (section === 5) {
      if (view.getUint16(p + 9) !== 3) throw Error("Unsupported packing");
      P = {
        count: view.getUint32(p + 5),
        R: view.getFloat32(p + 11),
        E: signed(p + 15, 2),
        D: signed(p + 17, 2),
        bits: bytes[p + 19],
        missing: bytes[p + 22],
        groups: view.getUint32(p + 31),
        widthRef: bytes[p + 35],
        widthBits: bytes[p + 36],
        lengthRef: view.getUint32(p + 37),
        lengthInc: bytes[p + 41],
        lastLength: view.getUint32(p + 42),
        lengthBits: bytes[p + 46],
        order: bytes[p + 47],
        extra: bytes[p + 48],
      };
      if (P.missing) throw Error("Unsupported missing values");
    } else if (section === 6 && bytes[p + 5] !== 255) {
      throw Error("Unsupported bitmap");
    } else if (section === 7) return { nx, ny, values: unpack(p + 5, P) };
  }
  throw Error("No data section");

  function unpack(at, P) {
    const first = [];
    for (let i = 0; i < P.order; i++, at += P.extra)
      first.push(signed(at, P.extra));
    const min = signed(at, P.extra);
    let bit = (at + P.extra) * 8;
    const read = (n) => {
      let v = 0;
      while (n > 0) {
        const free = 8 - (bit & 7),
          take = Math.min(free, n);
        v =
          v * (1 << take) +
          ((bytes[bit >> 3] >> (free - take)) & ((1 << take) - 1));
        bit += take;
        n -= take;
      }
      return v;
    };
    const list = (n) => {
      const a = Array.from({ length: P.groups }, () => read(n));
      bit = (bit + 7) & ~7;
      return a;
    };
    const refs = list(P.bits),
      widths = list(P.widthBits),
      lengths = list(P.lengthBits);
    const g = new Float64Array(P.count);
    let k = 0;
    for (let i = 0; i < P.groups; i++) {
      const w = widths[i] + P.widthRef,
        n =
          i === P.groups - 1
            ? P.lastLength
            : P.lengthRef + lengths[i] * P.lengthInc;
      for (let j = 0; j < n; j++) g[k++] = refs[i] + (w ? read(w) : 0);
    }
    if (k !== P.count) throw Error("Corrupt field");
    for (let i = 0; i < P.count; i++)
      g[i] =
        i < P.order
          ? first[i]
          : P.order === 2
            ? g[i] + min + 2 * g[i - 1] - g[i - 2]
            : g[i] + min + g[i - 1];
    const scale = 2 ** P.E,
      ten = 10 ** -P.D;
    return Float32Array.from(g, (v) => (P.R + v * scale) * ten);
  }
}

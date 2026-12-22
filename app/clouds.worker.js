// NOAA GMGSI longwave infrared: hourly mosaic of the geostationary satellites.
import * as hdf5 from "jsfive";
self.onmessage = async ({ data: { url, stride } }) => {
  try {
    const r = await fetch(url);
    if (!r.ok) throw Error("NOAA satellite mosaic returned " + r.status);
    const f = new hdf5.File(await r.arrayBuffer(), "clouds.nc"),
      d = f.get("data"),
      [, rows, cols] = d.shape,
      v = d.value;
    const nx = Math.floor(cols / stride),
      ny = Math.floor(rows / stride),
      bytes = new Uint8Array(nx * ny);
    // Rows run north to south; textures start at the south.
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++)
        bytes[(ny - 1 - y) * nx + x] = v[y * stride * cols + x * stride];
    self.postMessage({ nx, ny, bytes }, [bytes.buffer]);
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};

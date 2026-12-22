import { decode } from "./grib";
self.onmessage = async ({ data: { id, url, range } }) => {
  try {
    const r = await fetch(url, { headers: { Range: "bytes=" + range } });
    if (r.status !== 206) throw Error("NOAA returned " + r.status);
    const field = decode(await r.arrayBuffer());
    self.postMessage({ id, field }, [field.values.buffer]);
  } catch (e) {
    self.postMessage({ id, error: e.message });
  }
};

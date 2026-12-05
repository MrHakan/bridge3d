// Minimal baseline TIFF reader: uncompressed strips or tiles, one sample per pixel,
// 8/16/32-bit integer or 32/64-bit float. Enough for an EMODnet WCS GeoTIFF; no deps.
export function readTiff(buf) {
  const le = buf[0] === 0x49;
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  if (u16(2) !== 42) throw new Error('Not a classic TIFF (BigTIFF is not supported)');
  const ifd = u32(4);
  const count = u16(ifd);
  const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8 };
  const tags = {};
  for (let k = 0; k < count; k++) {
    const o = ifd + 2 + k * 12;
    const tag = u16(o), type = u16(o + 2), n = u32(o + 4);
    const bytes = (SIZE[type] ?? 1) * n;
    const at = bytes <= 4 ? o + 8 : u32(o + 8);
    const read = (i) => {
      const p = at + i * (SIZE[type] ?? 1);
      switch (type) {
        case 3: return u16(p);
        case 4: return u32(p);
        case 11: return le ? buf.readFloatLE(p) : buf.readFloatBE(p);
        case 12: return le ? buf.readDoubleLE(p) : buf.readDoubleBE(p);
        case 5: return u32(p) / u32(p + 4);
        default: return buf[p];
      }
    };
    tags[tag] = type === 2 ? buf.toString('latin1', at, at + n).replace(/\0+$/, '') : Array.from({ length: n }, (_, i) => read(i));
  }
  const width = tags[256][0], height = tags[257][0];
  const bits = tags[258]?.[0] ?? 8;
  const compression = tags[259]?.[0] ?? 1;
  const format = tags[339]?.[0] ?? 1;   // 1 uint, 2 int, 3 float
  if (compression !== 1) throw new Error(`TIFF compression ${compression} is not supported`);
  if ((tags[277]?.[0] ?? 1) !== 1) throw new Error('Only one sample per pixel is supported');
  const bpp = bits / 8;
  const value = (p) => {
    if (format === 3) return bits === 32 ? (le ? buf.readFloatLE(p) : buf.readFloatBE(p)) : (le ? buf.readDoubleLE(p) : buf.readDoubleBE(p));
    if (bits === 8) return format === 2 ? buf.readInt8(p) : buf[p];
    if (bits === 16) return format === 2 ? (le ? buf.readInt16LE(p) : buf.readInt16BE(p)) : u16(p);
    return format === 2 ? (le ? buf.readInt32LE(p) : buf.readInt32BE(p)) : u32(p);
  };
  const data = new Float64Array(width * height);
  if (tags[324]) {
    const tw = tags[322][0], th = tags[323][0];
    const across = Math.ceil(width / tw);
    tags[324].forEach((off, t) => {
      const x0 = (t % across) * tw, y0 = Math.floor(t / across) * th;
      for (let y = 0; y < th && y0 + y < height; y++) {
        for (let x = 0; x < tw && x0 + x < width; x++) data[(y0 + y) * width + x0 + x] = value(off + (y * tw + x) * bpp);
      }
    });
  } else {
    const rowsPerStrip = tags[278]?.[0] ?? height;
    tags[273].forEach((off, s) => {
      for (let y = 0; y < rowsPerStrip && s * rowsPerStrip + y < height; y++) {
        for (let x = 0; x < width; x++) data[(s * rowsPerStrip + y) * width + x] = value(off + (y * width + x) * bpp);
      }
    });
  }
  // GeoTIFF: ModelPixelScale (33550) and ModelTiepoint (33922) give the top-left corner.
  const scale = tags[33550], tie = tags[33922];
  const geo = scale && tie ? { x0: tie[3] - tie[0] * scale[0], y0: tie[4] + tie[1] * scale[1], dx: scale[0], dy: scale[1] } : null;
  const nodata = tags[42113] ? Number(tags[42113]) : null;
  return { width, height, data, geo, nodata };
}

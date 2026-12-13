/**
 * GEBCO grids from the OPeNDAP text form (`GEBCO_2026.nc.ascii?elevation[j0:j1][i0:i1]`), with no
 * netCDF reader: rows of Int16 metres (negative below sea level), south to north, with the cells'
 * latitudes and longitudes after them. Returns the raster as scripts/tiff.mjs does, north row first,
 * and the bounding box of the cells' edges.
 * @returns {{width:number, height:number, data:Float32Array, bbox:number[]}} bbox [S, W, N, E]
 */
export function readGebcoAscii(text) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => /^elevation\.elevation\[\d+\]\[\d+\]/.test(l));
  if (at < 0) throw new Error('No elevation grid in the GEBCO text');
  const [, h, w] = /\[(\d+)\]\[(\d+)\]/.exec(lines[at]).map(Number);
  const data = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const cells = lines[at + 1 + j].split(',').slice(1).map(Number);
    if (cells.length !== w || cells.some(Number.isNaN)) throw new Error(`GEBCO row ${j}: ${cells.length} of ${w} cells`);
    data.set(cells, (h - 1 - j) * w);
  }
  const axis = (name) => {
    const k = lines.findIndex((l) => l.startsWith(`elevation.${name}[`));
    return lines[k + 1].split(',').map(Number);
  };
  const lat = axis('lat'), lon = axis('lon');
  if (lat.length !== h || lon.length !== w) throw new Error('GEBCO axes do not match the grid');
  const half = 1 / 480;
  return { width: w, height: h, data, bbox: [lat[0] - half, lon[0] - half, lat[h - 1] + half, lon[w - 1] + half] };
}

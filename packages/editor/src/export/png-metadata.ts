/** Append an uncompressed PNG international-text chunk to a browser-encoded PNG. */
export function addPngCopyright(png: Uint8Array, notice: string): Uint8Array {
  // Canvas always emits a zero-length IEND chunk last. Insert before it.
  const end = png.length - 12;
  const text = new TextEncoder().encode("iTXtCopyright\0\0\0\0\0" + notice);
  const output = new Uint8Array(png.length + text.length + 8);
  const fields = new DataView(output.buffer);
  output.set(png.subarray(0, end));
  fields.setUint32(end, text.length - 4);
  output.set(text, end + 4);
  // CRC-32 covers the chunk type and data, not its length.
  let crc = 0xffffffff;
  for (const byte of text) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  fields.setUint32(end + 4 + text.length, crc ^ 0xffffffff);
  output.set(png.subarray(end), end + 8 + text.length);
  return output;
}

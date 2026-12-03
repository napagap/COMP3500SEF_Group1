import { PNG } from "pngjs";
export function validSignature(value) {
  if (
    typeof value !== "string" ||
    value.length > 180000 ||
    !value.startsWith("data:image/png;base64,")
  )
    return false;
  try {
    const bytes = Buffer.from(value.slice(22), "base64");
    if (
      bytes.length < 33 ||
      bytes.readUInt32BE(16) !== 520 ||
      bytes.readUInt32BE(20) !== 170
    )
      return false;
    const image = PNG.sync.read(bytes, { checkCRC: true });
    return image.data.some((alpha, i) => i % 4 === 3 && alpha > 0);
  } catch {
    return false;
  }
}

/**
 * Dependency-free Google Takeout `.zip` extractor using the standard Web
 * `DecompressionStream("deflate-raw")` API. Reads Central Directory entries and
 * extracts `subscriptions.csv` / `watch-history.json` directly in the browser.
 */
export interface TakeoutExtractedFile {
  name: string;
  content: string;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error(
      "Your browser/WebView does not support DecompressionStream. Please extract the Takeout ZIP and import subscriptions.csv or watch-history.json directly.",
    );
  }
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  await writer.write(copy);
  await writer.close();
  const ab = await new Response(stream.readable).arrayBuffer();
  return new Uint8Array(ab);
}

export async function extractTakeoutZip(file: File): Promise<TakeoutExtractedFile[]> {
  const buf = await file.arrayBuffer();
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const decoder = new TextDecoder("utf-8");

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from tail.
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid ZIP file (could not find end-of-central-directory record).");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const results: TakeoutExtractedFile[] = [];

  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + fileNameLen));
    ptr += 46 + fileNameLen + extraLen + commentLen;

    const lower = fileName.toLowerCase();
    const isTarget =
      lower.endsWith("subscriptions.csv") || lower.endsWith("watch-history.json");
    if (!isTarget) continue;

    if (
      localHeaderOffset + 30 > bytes.length ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      continue;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    let decodedBytes: Uint8Array;
    if (method === 0) {
      decodedBytes = rawSlice;
    } else if (method === 8) {
      decodedBytes = await inflateRaw(rawSlice);
    } else {
      continue;
    }

    results.push({
      name: fileName.split("/").pop() || fileName,
      content: decoder.decode(decodedBytes),
    });
  }

  if (results.length === 0) {
    throw new Error(
      "No YouTube subscriptions.csv or watch-history.json found inside this ZIP archive.",
    );
  }
  return results;
}

export const UTF8_BOM = "\uFEFF";

function splitFirstLine(text: string): {
  line: string;
  rest: string;
  eol: string;
} {
  const lfIdx = text.indexOf("\n");
  if (lfIdx === -1) {
    const crIdx = text.indexOf("\r");
    if (crIdx === -1) {
      return { line: text, rest: "", eol: "" };
    }
    return {
      line: text.slice(0, crIdx),
      rest: text.slice(crIdx + 1),
      eol: "\r",
    };
  }

  const hasCr = lfIdx > 0 && text[lfIdx - 1] === "\r";
  const lineEnd = hasCr ? lfIdx - 1 : lfIdx;
  return {
    line: text.slice(0, lineEnd),
    rest: text.slice(lfIdx + 1),
    eol: hasCr ? "\r\n" : "\n",
  };
}

/**
 * Merge split CSV export parts into one UTF-8 BOM CSV string:
 * - Strips leading UTF-8 BOM from every part.
 * - Keeps the header row from the first non-empty part exactly once, dropping
 *   the leading line of subsequent parts only if it matches that header row.
 * - Preserves line endings without dropping or duplicating any data row.
 * - Prepends exactly one UTF-8 BOM at the beginning of the merged output.
 */
export function mergeCsvParts(parts: readonly string[]): string {
  if (!Array.isArray(parts) || parts.length === 0) {
    return "";
  }

  const cleanedParts = parts
    .map((part) => (typeof part === "string" ? part.replace(/^\uFEFF+/, "") : ""))
    .filter((part) => part.length > 0);

  if (cleanedParts.length === 0) {
    return "";
  }

  const first = cleanedParts[0];
  const { line: headerLine, eol: firstEol } = splitFirstLine(first);
  const fallbackEol = firstEol || "\n";

  let mergedBody = first;

  for (let i = 1; i < cleanedParts.length; i++) {
    const part = cleanedParts[i];
    const { line: firstLine, rest } = splitFirstLine(part);
    const chunk = firstLine === headerLine ? rest : part;

    if (chunk.length === 0) {
      continue;
    }

    if (
      mergedBody.length > 0 &&
      !mergedBody.endsWith("\n") &&
      !mergedBody.endsWith("\r") &&
      !chunk.startsWith("\n") &&
      !chunk.startsWith("\r")
    ) {
      mergedBody += fallbackEol;
    }

    mergedBody += chunk;
  }

  return `${UTF8_BOM}${mergedBody}`;
}

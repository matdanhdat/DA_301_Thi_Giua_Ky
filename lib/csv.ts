export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
}

/**
 * Parse a CSV string supporting UTF-8 BOM, CRLF/LF line endings,
 * quoted fields (commas, embedded newlines, escaped "" quotes),
 * and skipping completely blank lines.
 * Headers are trimmed; cell values are preserved without trimming.
 */
export function parseCsv(text: string): ParsedCsv {
  const cleanText = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const rawRows: string[][] = [];

  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;
  let fieldStarted = false;
  let currentFieldQuoted = false;
  let firstCellQuoted = false;

  const pushField = () => {
    if (currentRow.length === 0) {
      firstCellQuoted = currentFieldQuoted;
    }
    currentRow.push(currentField);
    currentField = "";
    fieldStarted = false;
    currentFieldQuoted = false;
  };

  const pushRow = () => {
    const isBlankLine =
      currentRow.length === 1 &&
      !firstCellQuoted &&
      currentRow[0].trim() === "";
    if (!isBlankLine) {
      rawRows.push(currentRow);
    }
    currentRow = [];
    firstCellQuoted = false;
  };

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < cleanText.length && cleanText[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (!fieldStarted && currentField === "" && ch === '"') {
      inQuotes = true;
      fieldStarted = true;
      currentFieldQuoted = true;
    } else if (ch === ",") {
      pushField();
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && i + 1 < cleanText.length && cleanText[i + 1] === "\n") {
        i++;
      }
      pushField();
      pushRow();
    } else {
      currentField += ch;
      fieldStarted = true;
    }
  }

  if (fieldStarted || currentField !== "" || currentRow.length > 0) {
    pushField();
    pushRow();
  }

  if (rawRows.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = rawRows[0].map((header) => header.trim());
  const rows: Record<string, string>[] = [];

  for (let r = 1; r < rawRows.length; r++) {
    const values = rawRows[r];
    const rowRecord: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      rowRecord[headers[c]] = values[c] ?? "";
    }
    rows.push(rowRecord);
  }

  return { headers, rows };
}

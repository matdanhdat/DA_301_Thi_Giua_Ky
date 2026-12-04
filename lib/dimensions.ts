import fs from "node:fs";
import path from "node:path";
import { parseCsv } from "./csv";

export interface Dimensions {
  branch_id: Set<string>;
  product_id: Set<string>;
  dealer_id: Set<string>;
}

let cachedDimensions: Dimensions | null = null;

function loadDimensionSet(
  fileName: "units.csv" | "items.csv" | "parties.csv",
  idColumn: "branch_id" | "product_id" | "dealer_id"
): Set<string> {
  const filePath = path.join(process.cwd(), "data_de03", fileName);
  const text = fs.readFileSync(filePath, "utf8");
  const { rows } = parseCsv(text);
  const idSet = new Set<string>();

  for (const row of rows) {
    const normalized = (row[idColumn] ?? "").trim().toUpperCase();
    if (normalized !== "") {
      idSet.add(normalized);
    }
  }

  return idSet;
}

/**
 * Load branch_id, product_id, and dealer_id lookup Sets (trimmed and uppercased)
 * from units.csv, items.csv, and parties.csv.
 */
export function loadDimensions(): Dimensions {
  if (cachedDimensions) {
    return cachedDimensions;
  }

  cachedDimensions = {
    branch_id: loadDimensionSet("units.csv", "branch_id"),
    product_id: loadDimensionSet("items.csv", "product_id"),
    dealer_id: loadDimensionSet("parties.csv", "dealer_id"),
  };

  return cachedDimensions;
}

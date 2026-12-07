import * as XLSX from "xlsx";

export type StockRow = {
  sku: string;
  article: string;
  brand: string;
  category: string;
  location: string;
  quantity: number;
};

export async function parseStockFile(
  file: File
): Promise<StockRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: "array"
  });

  const sheet = workbook.Sheets[
    workbook.SheetNames[0]
  ];

  if (!sheet) {
    throw new Error("Invalid Excel file.");
  }

  const rows = XLSX.utils.sheet_to_json<unknown[]>(
    sheet,
    {
      header: 1,
      raw: true,
      defval: ""
    }
  );

  const result = new Map<string, StockRow>();

  for (const row of rows) {
    const brand = String(row[0] ?? "")
      .trim().toUpperCase();

    const group = String(row[2] ?? "")
      .trim().toUpperCase();

    if (brand !== "APPLE") continue;

    if (
      group !== "DEVICES" &&
      group !== "DEVICE"
    ) continue;

    const category = String(row[3] ?? "").trim();
    const product = String(row[4] ?? "").trim();
    const location = String(row[9] ?? "").trim();

    const parts = product.split(" / ");
    const sku = parts.shift()?.trim() ?? "";
    const article = parts.join(" / ").trim();

    const quantity = Number(row[7]);

    if (
      !sku ||
      !article ||
      row[7] === "" ||
      !Number.isFinite(quantity)
    ) {
      throw new Error("Invalid Apple stock row: " + product);
    }

    const key = JSON.stringify([sku, location]);
    const existing = result.get(key);

    if (existing) {
      existing.quantity += quantity;
    } else {
      result.set(key, {
        sku,
        article,
        brand,
        category,
        location,
        quantity
      });
    }
  }

  if (result.size === 0) {
    throw new Error(
      "No Apple device stock found in this file."
    );
  }

  return Array.from(result.values());
}

export function getStockGroup(
  row: StockRow
): string {
  const name = (
    row.article + " " + row.category
  ).toUpperCase();

  if (name.includes("IPHONE")) return "iPhone";
  if (name.includes("IPAD")) return "iPad";
  if (name.includes("APPLE WATCH")) return "Apple Watch";
  if (name.includes("AIRPODS")) return "AirPods";

  if (
    /MACBOOK|MAC MINI|MAC STUDIO|IMAC|MAC PRO/.test(name)
  ) return "Mac";

  return "Other Apple";
}

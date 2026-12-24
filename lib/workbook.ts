type Cell = string | number;
export async function download(name: string, rows: Cell[][], example?: string[]) {
  const { Workbook } = await import("exceljs");
  const book = new Workbook();
  const sheet = book.addWorksheet("DSH");
  sheet.addRows(rows);
  if (example) {
    const row = sheet.addRow(example);
    row.height = 42;
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { italic: true, color: { argb: "FF18563C" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE6F4EB" } };
      cell.alignment = { wrapText: true, vertical: "middle" };
    });
    row.getCell(1).note = "Example only. Leave this row unchanged or delete it. Start entering products on row 3.";
  }
  sheet.columns.forEach((c, i) => {
    c.width = example && rows[0][i] === "Overview" ? 42 : 22;
  });
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF103F27" } };
  });
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".xlsx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function readSheet(file: File, maxRows = 1001) {
  if (file.size > 5_000_000) throw Error("Maximum workbook size: 5 MB");
  const { Workbook } = await import("exceljs");
  const book = new Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets[0];
  if (!sheet || sheet.rowCount > maxRows || sheet.columnCount > 60)
    throw Error("Invalid sheet or more than 1,000 rows");
  return Array.from({ length: sheet.rowCount }, (_, i) =>
    Array.from({ length: sheet.columnCount }, (_, j) => {
      const c = sheet.getCell(i + 1, j + 1);
      if (c.formula) throw Error("Use values, not formulas: " + c.address);
      return c.text.trim();
    }),
  );
}

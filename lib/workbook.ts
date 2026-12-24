type Cell = string | number;
export async function download(name: string, rows: Cell[][]) {
  const { Workbook } = await import("exceljs");
  const book = new Workbook();
  const sheet = book.addWorksheet("DSH");
  sheet.addRows(rows);
  sheet.columns.forEach((c) => {
    c.width = 22;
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

export async function readSheet(file: File) {
  if (file.size > 5_000_000) throw Error("Maximum workbook size: 5 MB");
  const { Workbook } = await import("exceljs");
  const book = new Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets[0];
  if (!sheet || sheet.rowCount > 1001 || sheet.columnCount > 60)
    throw Error("Invalid sheet or more than 1,000 rows");
  return Array.from({ length: sheet.rowCount }, (_, i) =>
    Array.from({ length: sheet.columnCount }, (_, j) => {
      const c = sheet.getCell(i + 1, j + 1);
      if (c.formula) throw Error("Use values, not formulas: " + c.address);
      return c.text.trim();
    }),
  );
}

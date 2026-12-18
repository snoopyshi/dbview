function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function rowsToCsv(columns: string[], rows: string[][]): string {
  const lines = [
    columns.map(csvField).join(","),
    ...rows.map((row) => columns.map((_, index) => csvField(row[index] ?? "")).join(",")),
  ];
  return `${lines.join("\n")}\n`;
}

export function rowsToTsv(columns: string[], rows: string[][]): string {
  const lines = [columns.join("\t"), ...rows.map((row) => columns.map((_, index) => row[index] ?? "").join("\t"))];
  return `${lines.join("\n")}\n`;
}

export function downloadTextFile(filename: string, contents: string, mime = "text/csv;charset=utf-8") {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const json = JSON.stringify(value);
    return json.startsWith('"') ? JSON.parse(json) : json;
  }
  // Stop a spreadsheet from running user text as a formula.
  return typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
}

const cell = (value: unknown) => `"${toText(value).replace(/"/g, '""')}"`;

export function toCsv(rows: Record<string, unknown>[]): string {
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return [headers.map(cell), ...rows.map((row) => headers.map((h) => cell(row[h])))]
    .map((line) => line.join(','))
    .join('\n');
}

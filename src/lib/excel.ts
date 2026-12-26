import { saveFile } from './download'
import { buildXlsx, type Sheet } from './xlsx'

/** Build an Excel workbook and offer it to the viewer. */
export function downloadExcel(filename: string, sheets: Sheet[]) {
  const bytes = buildXlsx(sheets)
  void saveFile(filename, new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
}

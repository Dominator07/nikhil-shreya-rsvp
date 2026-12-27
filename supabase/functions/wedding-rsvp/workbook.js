import { strToU8, zipSync } from 'fflate';

const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const sheetNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

function escapeXml(value) {
  return value.replaceAll(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[character]);
}

function columnName(index) {
  const letter = String.fromCharCode(65 + index % 26);
  return index < 26 ? letter : columnName(Math.floor(index / 26) - 1) + letter;
}

function sheetRow(cells, rowNumber) {
  return `<row r="${rowNumber}">${cells.map((value, index) => {
    const address = columnName(index) + rowNumber;
    return typeof value === 'number'
      ? `<c r="${address}"><v>${value}</v></c>`
      : `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  }).join('')}</row>`;
}

export function createWorkbook(responses) {
  const headers = ['Response ID', 'Submitted at (UTC)', 'Full name', 'Attendance', 'Additional guests', 'Headcount', 'Last edited at (UTC)'];
  const rows = responses.map((entry, index) => sheetRow([
    entry.id,
    new Date(entry.submitted_at).toISOString(),
    entry.full_name,
    entry.attendance === 'attending' ? 'Definitely Attending' : 'Sorry, I will have to miss this one',
    entry.additional_guests,
    entry.attendance === 'attending' ? 1 + entry.additional_guests : 0,
    entry.updated_at ? new Date(entry.updated_at).toISOString() : '',
  ], index + 2));

  const files = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${workbookType}.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${workbookType}.worksheet+xml"/>
    </Types>`,
    '_rels/.rels': `<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${officeRelationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${sheetNamespace}" xmlns:r="${officeRelationships}"><sheets><sheet name="Wedding RSVPs" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${officeRelationships}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${sheetNamespace}">
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <cols><col min="1" max="1" width="39" customWidth="1"/><col min="2" max="3" width="27" customWidth="1"/><col min="4" max="4" width="37" customWidth="1"/><col min="5" max="5" width="20" customWidth="1"/><col min="6" max="6" width="13" customWidth="1"/><col min="7" max="7" width="27" customWidth="1"/></cols>
      <sheetData>${sheetRow(headers, 1)}${rows.join('')}</sheetData>
      <autoFilter ref="A1:${columnName(headers.length - 1)}${responses.length + 1}"/>
    </worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xmlHeader + xml)])));
}

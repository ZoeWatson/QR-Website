/**
 * Space survey collector: a Google Apps Script web app bound to the response Google Sheet. The survey page (index.html) posts one response;
 * this checks it and adds it as one row of the "Responses" sheet. Download that sheet as CSV (File > Download > Comma-separated values) into
 * the folder chosen in BuildingView's Survey panel.
 *
 * The column names must match BuildingView's Survey/SurveyCsv (it finds columns by name, in any order).
 * Every cell is written as plain text, so Sheets never turns a time or an id into a date or a number.
 */

const SHEET_NAME = 'Responses';
const COLUMNS = ['ResponseId', 'SubmittedUtc', 'LocalTime', 'BuildingId', 'FloorId', 'FloorName', 'PointId', 'PointName', 'XCm', 'YCm', 'Noise', 'Busy', 'Comfort'];
const RATING_COLUMNS = ['Noise', 'Busy', 'Comfort'];
const MIN_RATING = 0;
const MAX_RATING = 100;
const ID_PATTERN = /^[0-9a-f]{32}$/;
const RESPONSE_ID_PATTERN = /^[0-9A-Za-z-]{8,64}$/;
/** The phone's clock time, e.g. 2026-12-10T14:05:09-08:00 (what BuildingView's SurveyCsv::ParseLocalTime reads). */
const LOCAL_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;
const WHOLE_NUMBER_PATTERN = /^-?\d{1,9}$/;
const MAX_NAME_LENGTH = 80;
/** How long a request waits for another one to finish writing. */
const LOCK_WAIT_MILLISECONDS = 10000;

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const row = makeRow((e && e.parameter) || {});
    lock.waitLock(LOCK_WAIT_MILLISECONDS);
    const sheet = getResponseSheet();
    const target = sheet.getRange(sheet.getLastRow() + 1, 1, 1, COLUMNS.length);
    target.setNumberFormat('@');
    target.setValues([row]);
    return reply({ ok: true });
  } catch (error) {
    return reply({ ok: false, error: String((error && error.message) || error) });
  } finally {
    lock.releaseLock();
  }
}

/** Opening the web app's address in a browser shows that it is running. */
function doGet() {
  return reply({ ok: true, service: 'space survey collector' });
}

function makeRow(parameters) {
  const text = (name) => String(parameters[name] || '').trim();
  const responseId = text('ResponseId');
  const buildingId = text('BuildingId').toLowerCase();
  const pointId = text('PointId').toLowerCase();
  const floorId = text('FloorId').toLowerCase();
  const localTime = text('LocalTime');
  if (!RESPONSE_ID_PATTERN.test(responseId)) throw new Error('bad ResponseId');
  if (!ID_PATTERN.test(buildingId)) throw new Error('bad BuildingId');
  if (!ID_PATTERN.test(pointId)) throw new Error('bad PointId');
  if (floorId !== '' && !ID_PATTERN.test(floorId)) throw new Error('bad FloorId');
  if (!LOCAL_TIME_PATTERN.test(localTime)) throw new Error('bad LocalTime');

  const values = {
    ResponseId: responseId,
    SubmittedUtc: new Date().toISOString(),
    LocalTime: localTime,
    BuildingId: buildingId,
    FloorId: floorId,
    FloorName: safeText(text('FloorName')),
    PointId: pointId,
    PointName: safeText(text('PointName')),
    XCm: WHOLE_NUMBER_PATTERN.test(text('XCm')) ? text('XCm') : '',
    YCm: WHOLE_NUMBER_PATTERN.test(text('YCm')) ? text('YCm') : ''
  };
  for (const column of RATING_COLUMNS) {
    const rating = Number(text(column));
    if (text(column) === '' || !Number.isFinite(rating) || rating < MIN_RATING || rating > MAX_RATING) {
      throw new Error('bad ' + column);
    }
    values[column] = String(Math.round(rating));
  }
  return COLUMNS.map((column) => values[column]);
}

/** A name cut to length; one that starts like a formula gets a leading apostrophe, which Sheets shows and exports as plain text without it. */
function safeText(value) {
  const cut = value.slice(0, MAX_NAME_LENGTH);
  return /^[=+\-@]/.test(cut) ? "'" + cut : cut;
}

/** The Responses sheet, made with its header row the first time. */
function getResponseSheet() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(SHEET_NAME) || spreadsheet.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    const header = sheet.getRange(1, 1, 1, COLUMNS.length);
    header.setNumberFormat('@');
    header.setValues([COLUMNS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function reply(object) {
  return ContentService.createTextOutput(JSON.stringify(object)).setMimeType(ContentService.MimeType.JSON);
}

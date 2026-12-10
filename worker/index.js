/**
 * Space survey collector: a Cloudflare Worker with a D1 (SQLite) database bound as DB.
 *
 *   POST /responses       One response from the survey page (form-encoded). Anyone may send one; every field is checked. A response id already
 *                         stored is ignored (a retry is not counted twice).
 *   GET  /responses.csv   Every response as CSV, for BuildingView's Survey panel. Needs "Authorization: Bearer <READ_TOKEN>".
 *                         ?building=<id> keeps one building's rows.
 *   GET  /                Shows that the worker is running.
 *
 * Settings (wrangler.toml [vars] or the dashboard): ALLOWED_ORIGINS, the pages allowed to send responses (comma separated);
 * secret READ_TOKEN, the key that reads them.
 *
 * The CSV column names must match BuildingView's Survey/SurveyCsv (it finds columns by name, in any order).
 */

export const COLUMNS = ['ResponseId', 'SubmittedUtc', 'LocalTime', 'BuildingId', 'FloorId', 'FloorName', 'PointId', 'PointName', 'XCm', 'YCm', 'Noise', 'Busy', 'Comfort'];
const RATING_COLUMNS = ['Noise', 'Busy', 'Comfort'];
const MIN_RATING = 0;
const MAX_RATING = 100;
const ID_PATTERN = /^[0-9a-f]{32}$/;
const RESPONSE_ID_PATTERN = /^[0-9A-Za-z-]{8,64}$/;
/** The phone's clock time, e.g. 2026-12-10T14:05:09-08:00 (what BuildingView's SurveyCsv::ParseLocalTime reads). */
const LOCAL_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;
const WHOLE_NUMBER_PATTERN = /^-?\d{1,9}$/;
const MAX_NAME_LENGTH = 80;
/** A response is well under 1 KB; anything much bigger is not from the survey page. */
const MAX_BODY_BYTES = 4096;

/** The database's column for each CSV column. */
const DATABASE_COLUMNS = {
	ResponseId: 'response_id', SubmittedUtc: 'submitted_utc', LocalTime: 'local_time', BuildingId: 'building_id', FloorId: 'floor_id', FloorName: 'floor_name',
	PointId: 'point_id', PointName: 'point_name', XCm: 'x_cm', YCm: 'y_cm', Noise: 'noise', Busy: 'busy', Comfort: 'comfort'
};

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const cors = corsHeaders(request, env);
		try {
			if (request.method === 'OPTIONS') {
				return new Response(null, { status: 204, headers: cors });
			}
			if (url.pathname === '/responses' && request.method === 'POST') {
				return await addResponse(request, env, cors);
			}
			if (url.pathname === '/responses.csv' && request.method === 'GET') {
				return await listResponses(request, env, url);
			}
			if (url.pathname === '/' && request.method === 'GET') {
				return json({ ok: true, service: 'space survey collector' }, 200, cors);
			}
			return json({ ok: false, error: 'not found' }, 404, cors);
		} catch (error) {
			return json({ ok: false, error: 'server error' }, 500, cors);
		}
	}
};

function allowedOrigins(env) {
	return String(env.ALLOWED_ORIGINS || '').split(',').map((origin) => origin.trim()).filter((origin) => origin !== '');
}

/** Lets the survey page read the answer to its POST. Other sites get no CORS headers. */
function corsHeaders(request, env) {
	const origin = request.headers.get('Origin');
	if (origin === null || !allowedOrigins(env).includes(origin)) {
		return {};
	}
	return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' };
}

async function addResponse(request, env, cors) {
	// A browser always names the page that sends; a page that is not the survey's may not add responses.
	const origin = request.headers.get('Origin');
	if (origin !== null && !allowedOrigins(env).includes(origin)) {
		return json({ ok: false, error: 'origin not allowed' }, 403, cors);
	}
	const declaredLength = Number(request.headers.get('Content-Length') || '0');
	if (declaredLength > MAX_BODY_BYTES) {
		return json({ ok: false, error: 'too large' }, 413, cors);
	}
	const body = await request.text();
	if (body.length > MAX_BODY_BYTES) {
		return json({ ok: false, error: 'too large' }, 413, cors);
	}
	let row;
	try {
		row = makeRow(new URLSearchParams(body), new Date());
	} catch (error) {
		return json({ ok: false, error: error.message }, 400, cors);
	}
	const columns = COLUMNS.map((column) => DATABASE_COLUMNS[column]);
	const result = await env.DB.prepare('INSERT OR IGNORE INTO responses (' + columns.join(', ') + ') VALUES (' + columns.map(() => '?').join(', ') + ')')
		.bind(...COLUMNS.map((column) => row[column]))
		.run();
	const duplicate = !!(result && result.meta && result.meta.changes === 0);
	return json({ ok: true, duplicate: duplicate }, 200, cors);
}

/** Checks one response and makes its row (null for an empty optional number). Throws with the first field that is wrong. */
export function makeRow(parameters, now) {
	const text = (name) => String(parameters.get(name) || '').trim();
	const row = {
		ResponseId: text('ResponseId'),
		SubmittedUtc: now.toISOString(),
		LocalTime: text('LocalTime'),
		BuildingId: text('BuildingId').toLowerCase(),
		FloorId: text('FloorId').toLowerCase(),
		FloorName: text('FloorName').slice(0, MAX_NAME_LENGTH),
		PointId: text('PointId').toLowerCase(),
		PointName: text('PointName').slice(0, MAX_NAME_LENGTH),
		XCm: WHOLE_NUMBER_PATTERN.test(text('XCm')) ? Number(text('XCm')) : null,
		YCm: WHOLE_NUMBER_PATTERN.test(text('YCm')) ? Number(text('YCm')) : null
	};
	if (!RESPONSE_ID_PATTERN.test(row.ResponseId)) throw new Error('bad ResponseId');
	if (!ID_PATTERN.test(row.BuildingId)) throw new Error('bad BuildingId');
	if (!ID_PATTERN.test(row.PointId)) throw new Error('bad PointId');
	if (row.FloorId !== '' && !ID_PATTERN.test(row.FloorId)) throw new Error('bad FloorId');
	if (!LOCAL_TIME_PATTERN.test(row.LocalTime)) throw new Error('bad LocalTime');
	for (const column of RATING_COLUMNS) {
		const value = text(column);
		const rating = Number(value);
		if (value === '' || !Number.isFinite(rating) || rating < MIN_RATING || rating > MAX_RATING) {
			throw new Error('bad ' + column);
		}
		row[column] = Math.round(rating);
	}
	return row;
}

async function listResponses(request, env, url) {
	if (!env.READ_TOKEN) {
		return text('The read key (READ_TOKEN) is not set on the worker.', 503);
	}
	const header = request.headers.get('Authorization') || '';
	const given = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
	if (!sameSecret(given, env.READ_TOKEN)) {
		return text('Wrong or missing read key.', 401, { 'WWW-Authenticate': 'Bearer' });
	}
	const building = (url.searchParams.get('building') || '').toLowerCase();
	if (building !== '' && !ID_PATTERN.test(building)) {
		return text('bad building', 400);
	}
	const select = 'SELECT ' + COLUMNS.map((column) => DATABASE_COLUMNS[column] + ' AS ' + column).join(', ') + ' FROM responses';
	const statement = building === ''
		? env.DB.prepare(select + ' ORDER BY submitted_utc, response_id')
		: env.DB.prepare(select + ' WHERE building_id = ? ORDER BY submitted_utc, response_id').bind(building);
	const { results } = await statement.all();
	const day = new Date().toISOString().slice(0, 10);
	return new Response(toCsv(results || []), {
		status: 200,
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': 'attachment; filename="survey-responses-' + day + '.csv"',
			'Cache-Control': 'no-store'
		}
	});
}

/** RFC 4180: a header row, then a row per response; a field with a comma, quote or line break is quoted. */
export function toCsv(rows) {
	const lines = [COLUMNS.join(',')];
	for (const row of rows) {
		lines.push(COLUMNS.map((column) => csvField(row[column])).join(','));
	}
	return lines.join('\r\n') + '\r\n';
}

function csvField(value) {
	let field = value === null || value === undefined ? '' : String(value);
	// A spreadsheet would run a name that starts like a formula; the apostrophe makes it plain text there.
	if (/^[=+\-@]/.test(field) && !/^-?\d+$/.test(field)) {
		field = "'" + field;
	}
	return /[",\r\n]/.test(field) ? '"' + field.replace(/"/g, '""') + '"' : field;
}

/** Compares two keys in time that does not depend on where they differ. */
export function sameSecret(given, expected) {
	const encoder = new TextEncoder();
	const a = encoder.encode(given);
	const b = encoder.encode(String(expected));
	let difference = a.length ^ b.length;
	for (let index = 0; index < b.length; ++index) {
		difference |= (index < a.length ? a[index] : 0) ^ b[index];
	}
	return difference === 0 && a.length > 0;
}

function json(object, status, headers) {
	return new Response(JSON.stringify(object), { status: status, headers: Object.assign({ 'Content-Type': 'application/json' }, headers) });
}

function text(message, status, headers) {
	return new Response(message + '\n', { status: status, headers: Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, headers || {}) });
}

// The survey form. The QR code's address names the place (see BuildingView's Survey/SurveyUrlRules):
//   b = building id, p = point id, f = floor id (32 hex digits each), n = point name, fn = floor name, x / y = the point in whole centimetres.
// The answers go to the survey worker in config.js (worker/index.js, a Cloudflare Worker), which stores them in its D1 database.
// The field names are the CSV column names of BuildingView's Survey/SurveyCsv and worker/index.js.
(function () {
	'use strict';

	/** The three questions, 0 to 100, with the words at each end (the same words as BuildingView's heat map legend). */
	const QUESTIONS = [
		{ column: 'Noise', label: 'How noisy is it here?', low: 'Silent', high: 'Very loud' },
		{ column: 'Busy', label: 'How busy is it here?', low: 'Empty', high: 'Packed' },
		{ column: 'Comfort', label: 'How comfortable is it here?', low: 'Very uncomfortable', high: 'Very comfortable' }
	];
	const ID_PATTERN = /^[0-9a-f]{32}$/i;
	const WHOLE_NUMBER_PATTERN = /^-?\d{1,9}$/;
	/** Same limit as BuildingView's SurveyPointRules::MaxNameLength, with room for a floor name. */
	const MAX_NAME_LENGTH = 80;

	const params = new URLSearchParams(window.location.search);
	const place = {
		buildingId: (params.get('b') || '').toLowerCase(),
		pointId: (params.get('p') || '').toLowerCase(),
		floorId: (params.get('f') || '').toLowerCase(),
		pointName: (params.get('n') || '').trim().slice(0, MAX_NAME_LENGTH),
		floorName: (params.get('fn') || '').trim().slice(0, MAX_NAME_LENGTH),
		x: params.get('x') || '',
		y: params.get('y') || ''
	};
	const submitUrl = ((window.SURVEY_CONFIG && window.SURVEY_CONFIG.submitUrl) || '').trim();

	function show(id) {
		for (const section of document.querySelectorAll('main > section')) {
			section.hidden = section.id !== id;
		}
	}

	if (!ID_PATTERN.test(place.buildingId) || !ID_PATTERN.test(place.pointId)) {
		show('no-place');
		return;
	}
	if (!submitUrl) {
		show('not-set-up');
		return;
	}

	/** A random id for this response: a response sent twice (a retry) is counted once by BuildingView. */
	function makeResponseId() {
		if (window.crypto && typeof window.crypto.randomUUID === 'function') {
			return window.crypto.randomUUID();
		}
		const bytes = new Uint8Array(16);
		window.crypto.getRandomValues(bytes);
		return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
	}

	/** The phone's clock time with its offset from UTC, e.g. 2026-12-10T14:05:09-08:00 (BuildingView's filters use the clock time). */
	function localTimeWithOffset(date) {
		const pad = (value) => String(value).padStart(2, '0');
		const offsetMinutes = -date.getTimezoneOffset();
		const sign = offsetMinutes >= 0 ? '+' : '-';
		const absolute = Math.abs(offsetMinutes);
		return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
			+ 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
			+ sign + pad(Math.floor(absolute / 60)) + ':' + pad(absolute % 60);
	}

	const responseId = makeResponseId();
	const answered = new Set();
	const form = document.getElementById('survey-form');
	const questionList = document.getElementById('questions');
	const template = document.getElementById('question-template');
	const formError = document.getElementById('form-error');
	const sendButton = document.getElementById('send');

	document.getElementById('point-name').textContent = place.pointName || 'This place';
	document.getElementById('floor-name').textContent = place.floorName ? ' · ' + place.floorName : '';

	QUESTIONS.forEach((question, index) => {
		const fieldset = template.content.firstElementChild.cloneNode(true);
		const id = 'question-' + question.column.toLowerCase();
		const legend = fieldset.querySelector('legend');
		const slider = fieldset.querySelector('input');
		const output = fieldset.querySelector('output');
		legend.id = id + '-label';
		legend.textContent = (index + 1) + '. ' + question.label;
		slider.id = id;
		slider.name = question.column;
		slider.setAttribute('aria-labelledby', legend.id);
		output.htmlFor = id;
		fieldset.querySelector('.low').textContent = '0 = ' + question.low;
		fieldset.querySelector('.high').textContent = '100 = ' + question.high;

		const describe = () => {
			if (!answered.has(question.column)) {
				output.textContent = 'Not answered yet';
				slider.setAttribute('aria-valuetext', 'Not answered yet. 0 is ' + question.low + ', 100 is ' + question.high);
				fieldset.classList.remove('answered');
				return;
			}
			output.textContent = slider.value;
			slider.setAttribute('aria-valuetext', slider.value + ' out of 100 (0 is ' + question.low + ', 100 is ' + question.high + ')');
			fieldset.classList.add('answered');
		};
		// Touching the slider answers it, even if it is left in the middle.
		const markAnswered = () => {
			answered.add(question.column);
			describe();
		};
		slider.addEventListener('input', markAnswered);
		slider.addEventListener('change', markAnswered);
		slider.addEventListener('pointerdown', markAnswered);
		slider.addEventListener('keydown', (event) => {
			if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End' || event.key === 'PageUp' || event.key === 'PageDown') {
				markAnswered();
			}
		});
		describe();
		questionList.appendChild(fieldset);
	});

	function showError(text) {
		formError.textContent = text;
		formError.hidden = false;
	}

	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		formError.hidden = true;
		const missing = QUESTIONS.filter((question) => !answered.has(question.column));
		if (missing.length > 0) {
			showError('Please move the slider for: ' + missing.map((question) => question.label).join(' '));
			document.getElementById('question-' + missing[0].column.toLowerCase()).focus();
			return;
		}

		const body = new URLSearchParams({
			ResponseId: responseId,
			LocalTime: localTimeWithOffset(new Date()),
			BuildingId: place.buildingId,
			FloorId: ID_PATTERN.test(place.floorId) ? place.floorId : '',
			FloorName: place.floorName,
			PointId: place.pointId,
			PointName: place.pointName,
			XCm: WHOLE_NUMBER_PATTERN.test(place.x) ? place.x : '',
			YCm: WHOLE_NUMBER_PATTERN.test(place.y) ? place.y : ''
		});
		for (const question of QUESTIONS) {
			body.set(question.column, form.elements[question.column].value);
		}

		sendButton.disabled = true;
		sendButton.textContent = 'Sending…';
		try {
			// A form-encoded POST is a "simple" request (no preflight); the worker allows this page's origin to read its answer.
			const response = await fetch(submitUrl, { method: 'POST', body: body });
			const result = await response.json();
			if (!result || result.ok !== true) {
				throw new Error(result && result.error ? result.error : 'The survey did not accept the answers.');
			}
			show('thanks');
		} catch (error) {
			showError('Your answers could not be sent (' + error.message + '). Check your connection and press Send again.');
			sendButton.disabled = false;
			sendButton.textContent = 'Send';
		}
	});

	show('survey');
})();

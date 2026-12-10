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

	let responseId = makeResponseId();
	const answered = new Set();
	const form = document.getElementById('survey-form');
	const questionList = document.getElementById('questions');
	const template = document.getElementById('question-template');
	const sendButton = document.getElementById('send');
	const popup = document.getElementById('popup');
	const popupTitle = document.getElementById('popup-title');
	const popupText = document.getElementById('popup-text');
	/** Pop-up kinds. The title starts with a symbol so the result is never shown by colour alone. */
	const POPUP_SENT = { className: 'success', symbol: '✓ ' };
	const POPUP_PROBLEM = { className: 'error', symbol: '! ' };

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
		slider.addEventListener('reset-answer', describe);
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

	/** Shows the result of pressing Send over the form. onClose runs when the person closes it (OK or Escape). */
	function showPopup(kind, title, text, onClose) {
		popup.className = 'popup ' + kind.className;
		popupTitle.textContent = kind.symbol + title;
		popupText.textContent = text;
		popup.onclose = onClose || null;
		if (typeof popup.showModal === 'function') {
			popup.showModal();
		} else {
			popup.setAttribute('open', '');
		}
	}

	/** After a response is sent the sliders start again, with a new response id, so the same page can send another (a test, or the next person). */
	function resetForm() {
		answered.clear();
		responseId = makeResponseId();
		for (const slider of form.querySelectorAll('input[type="range"]')) {
			slider.value = slider.defaultValue;
			slider.dispatchEvent(new Event('reset-answer'));
		}
	}

	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		const missing = QUESTIONS.filter((question) => !answered.has(question.column));
		if (missing.length > 0) {
			showPopup(POPUP_PROBLEM, 'Not sent yet', 'Please move the slider for: ' + missing.map((question) => question.label).join(' '), () => {
				document.getElementById('question-' + missing[0].column.toLowerCase()).focus();
			});
			return;
		}
		if (!submitUrl) {
			showPopup(POPUP_PROBLEM, 'Not connected', 'This survey has no response store yet, so nothing was saved. If you run this survey, see the README for setting up the survey worker.');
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
			let response;
			try {
				response = await fetch(submitUrl, { method: 'POST', body: body });
			} catch (networkError) {
				showPopup(POPUP_PROBLEM, 'Not connected', 'The survey could not be reached, so nothing was saved. Check your connection and press Send again.');
				return;
			}
			let result = null;
			try {
				result = await response.json();
			} catch (parseError) {
				result = null;
			}
			if (!result || result.ok !== true) {
				const reason = result && result.error ? result.error : 'HTTP ' + response.status;
				showPopup(POPUP_PROBLEM, 'Not saved', 'The survey did not accept the answers (' + reason + '). Press Send to try again.');
				return;
			}
			showPopup(POPUP_SENT, 'Data sent!', 'Your answers were saved. Thank you!');
			resetForm();
		} finally {
			sendButton.disabled = false;
			sendButton.textContent = 'Send';
		}
	});

	show('survey');
})();

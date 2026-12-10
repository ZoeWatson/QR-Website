# QR Website: space survey

The page a BuildingView survey QR code opens. It asks three questions about the spot where the code is posted, each on a 0 to 100 slider:

| Question | 0 | 100 |
|---|---|---|
| How noisy is it here? | Silent | Very loud |
| How busy is it here? | Empty | Packed |
| How comfortable is it here? | Very uncomfortable | Very comfortable |

The answers, the time on the phone's clock and the place go to a Google Sheet through a small Google Apps Script (`apps-script/Code.gs`).
Download the sheet as CSV into a folder and BuildingView's Survey panel reads it to draw the heat map.

Live page: https://zoewatson.github.io/QR-Website/ (GitHub Pages, `main` branch, root folder).

## Files

| File | What |
|---|---|
| `index.html`, `style.css`, `app.js` | The form. `app.js` reads the place from the address and sends the answers. |
| `config.js` | The address of the Apps Script web app (`scriptUrl`). Empty until the sheet is set up. |
| `apps-script/Code.gs` | The script that checks a response and adds it to the sheet. It is not run by GitHub: paste it into the sheet's Apps Script editor. |

## The address a QR code opens

BuildingView makes it (`Survey/SurveyUrlRules`):

`https://zoewatson.github.io/QR-Website/?b=<building id>&p=<point id>&f=<floor id>&n=<point name>&fn=<floor name>&x=<x cm>&y=<y cm>`

The ids are 32 hexadecimal digits. Without `b` and `p` the page says there is nothing to rate.

## Set up the response sheet (once)

1. Make a new Google Sheet (any name), signed in with the account that should own the responses.
2. In the sheet: **Extensions > Apps Script**. Replace everything in `Code.gs` with `apps-script/Code.gs` from this repository and save.
3. **Deploy > New deployment**, type **Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy, and allow the permissions it asks for
   (it only edits this spreadsheet).
4. Copy the **Web app URL** (it ends in `/exec`). Open it in a browser: it should show `{"ok":true,...}`.
5. Put that URL in `config.js` (`scriptUrl: 'https://script.google.com/macros/s/.../exec'`), commit and push. GitHub Pages updates in a minute or two.
6. Test: in BuildingView's Survey panel select a point, **Copy link**, open it on a phone or in a browser, answer and send. A row appears in the
   sheet's **Responses** tab (the script makes the tab and its header row the first time).

After changing `Code.gs`, use **Deploy > Manage deployments > Edit > Version: New version** so the URL stays the same.

## Get the responses into BuildingView

1. In the sheet, open the **Responses** tab, then **File > Download > Comma-separated values (.csv)**.
2. Save the file into the responses folder chosen in BuildingView's Survey panel (**Choose folder...**), then press **Read again**.

Every `.csv` in the folder is read. Rows for other buildings are skipped, and a response that is in two files (an older and a newer download) is counted
once, so you can keep old downloads or replace them.

## What is stored

Each row: a random response id, the time the sheet received it (UTC), the phone's local time with its UTC offset, the building, floor and point ids and names,
the point's position in centimetres, and the three ratings. No name, e-mail or IP address is stored.

The web app accepts responses from anyone who has a code's address; it checks the format of every field but cannot tell a real visitor from a
repeated submission.

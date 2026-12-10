# QR Website: space survey

The page a BuildingView survey QR code opens. It asks three questions about the spot where the code is posted, each on a 0 to 100 slider:

| Question | 0 | 100 |
|---|---|---|
| How noisy is it here? | Silent | Very loud |
| How busy is it here? | Empty | Packed |
| How comfortable is it here? | Very uncomfortable | Very comfortable |

The answers, the time on the phone's clock and the place go to a small **Cloudflare Worker** (`worker/index.js`), which stores them in a **D1** database
(Cloudflare's SQLite). Anyone with a code can add a response; only someone with the secret **read key** can download them, as CSV, for BuildingView's
Survey panel.

Live page: https://zoewatson.github.io/QR-Website/ (GitHub Pages, `main` branch, root folder).

## Files

| File | What |
|---|---|
| `index.html`, `style.css`, `app.js` | The form. `app.js` reads the place from the address and sends the answers. |
| `config.js` | The worker's `/responses` address (`submitUrl`). Empty until the worker is set up. |
| `worker/index.js` | The worker: checks and stores a response (`POST /responses`), hands out the CSV to the read key (`GET /responses.csv`). |
| `worker/schema.sql` | The database table. |
| `wrangler.toml` | Settings for deploying with Cloudflare's `wrangler` tool (not needed for the dashboard route). |
| `download-responses.ps1` | Downloads the CSV into BuildingView's responses folder. |

## The address a QR code opens

BuildingView makes it (`Survey/SurveyUrlRules`):

`https://zoewatson.github.io/QR-Website/?b=<building id>&p=<point id>&f=<floor id>&n=<point name>&fn=<floor name>&x=<x cm>&y=<y cm>`

The ids are 32 hexadecimal digits. Without `b` and `p` the page says there is nothing to rate.

Pressing **Send** always answers in a pop-up over the form: "Data sent!" when the worker saved the answers, "Not connected" when `submitUrl` is empty or the
worker cannot be reached, "Not saved" when the worker refused them, "Not sent yet" when a slider was not moved. After "Data sent!" the sliders start again.

## Set up the survey worker (once)

You need a Cloudflare account (the free plan is enough). Either route works; the dashboard one needs nothing installed.

**Make a read key** first: a long random string that unlocks the responses. In PowerShell:

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })
```

Keep it somewhere safe (a password manager). Anyone with it can read every response.

### In the Cloudflare dashboard

1. **Storage & Databases > D1 > Create database**, named `space-survey`. Open it, go to **Console**, paste all of `worker/schema.sql` and run it.
2. **Workers & Pages > Create > Create Worker**, named `space-survey`, deploy the starter, then **Edit code**: replace everything with `worker/index.js` and **Deploy**.
3. In the worker's **Settings > Bindings**, add a **D1 database** binding: variable name `DB`, database `space-survey`.
4. In **Settings > Variables and Secrets**, add:
   - a **Text** variable `ALLOWED_ORIGINS` = `https://zoewatson.github.io`
   - a **Secret** `READ_TOKEN` = your read key
5. Note the worker's address (**Settings > Domains & Routes**, like `https://space-survey.<your subdomain>.workers.dev`). Opening it in a browser shows
   `{"ok":true,...}`.

### Or with wrangler (needs Node.js)

```powershell
npx wrangler login
npx wrangler d1 create space-survey          # put the printed database_id in wrangler.toml
npx wrangler d1 execute space-survey --remote --file worker/schema.sql
npx wrangler secret put READ_TOKEN           # paste the read key
npx wrangler deploy
```

### Connect the page

Put the worker's address with `/responses` on the end in `config.js` (`submitUrl: 'https://space-survey.<your subdomain>.workers.dev/responses'`), commit and push.
GitHub Pages updates in a minute or two. Test: in BuildingView's Survey panel select a point, **Copy link**, open it on a phone, answer and send.

## Get the responses into BuildingView

```powershell
./download-responses.ps1 -WorkerUrl https://space-survey.<your subdomain>.workers.dev -Folder "<the responses folder chosen in the Survey panel>"
```

It asks for the read key (or reads the `SURVEY_READ_TOKEN` environment variable) and saves `survey-responses.csv` in the folder, every response each time.
Then press **Read again** in the Survey panel. Add `-Building <id>` to download one building's responses only.

BuildingView reads every `.csv` in the folder, skips rows of other buildings and counts a response that is in two files once.

## What is stored

Each row: a random response id, the time the worker received it (UTC), the phone's local time with its UTC offset, the building, floor and point ids and names,
the point's position in centimetres, and the three ratings. No name, e-mail or IP address is stored (Cloudflare itself sees visitors' IP addresses, as any web
host does).

Responses are only accepted from the page addresses in `ALLOWED_ORIGINS`, every field is checked, and a response id already stored is ignored. Someone could
still send made-up answers from outside a browser; the worker cannot tell those from real visits.

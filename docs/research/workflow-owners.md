# Clipverse workflow ownership

Each URL below has one primary owner. A screen may link to another owner's task. The [historical review](workflow-inventory.md) records the first design and its migration risks. This map describes the running Express router and the desktop shell. Check it with `node test/workflow-contract.js` and `python test/navigation-e2e.py`. The latter runs an isolated browser with fixture data and no outside network. It does not publish or evaluate the quality of any clips.

## Navigation

The primary bar contains Start, Mijn clips, Live volgen and Wachtrij. Meer contains Opnames zoeken, Kalender, Resultaten, Editor, Instellingen, Sjablonen, Muziekmontage and Logo toevoegen. The CLAUGH profile link opens the same settings. The editor has a dedicated exit to Mijn clips. The create view borrows the same quickImport element as Start. The old mine and projects paths resolve to library. An unknown hash returns to Start.

## Background work

| Owner | Trigger | State, deduplication and recovery |
| --- | --- | --- |
| W08 | queue.js and app.js read compact state | One in-flight read per window, a single trailing invalidation after edits, separate local clocks. 2 s when busy, 8 s when idle, 15 s hidden, error backoff. |
| W03–W06 | five.js, live-channels.js and desktop tray | Visible studio polls the summary every 8 s. Only the live view requests review pages. Poster generation defers to active work. The native tray reads status every 15 s. Reading a badge does not start capture. |
| W04, W14 | server.js startManaged | One production minute loop for group, metrics and a conditional trend refresh at most every 30 minutes. The recorder owns stream ingestion and closed segments. Analysis runs in the queue. Live context and missed ranges have separate lifetimes. |
| W05 | batch.js and archive-service.js | The current request owns its timer. Visibility and archive status are separate from a deliberate analysis start. Coverage keys include source identity and analysis pass. |
| W09 | editor, live-context and proxies | Editor saves and restores individual revisions. Source extensions use retained windows. Proxy creation has its own in-flight registry. Preview media pause on leaving the view. |
| W10–W11 | media, creative-process, ingest and delivery | FFmpeg, local model and downloader children have separate stop and storage checks. Controlled scratch files stay separate from a saved export or delivery. File reveal requires an explicit action. |
| W12–W13 | planner.js, publish.js and planner service | Reminder reads every 15 s in a visible page. planList and planAlerts are read-only POST actions. A post-write refresh follows a pending reminder read. The separate 5 s server tick limits remote work to one polling pass and checks due local items. Navigation never grants publishing permission. |
| W14 | five.js | Visible metric summary every minute with one pending read, cached data and online recovery. No new external search on a page switch. |
| W15 | finish.js, app.js, update-restart.js, launcher.js and desktop | Hardware read on settings entry and every 5 s while visible. Version check on opening and every visible minute. Managed restarts drain work or explicitly interrupt with a recovery checkpoint. The launcher owns the service instance. |

### Non-menu entries and boundaries

- Motion is an embedded project under Sjablonen. Its two same-origin timeline variants stay in the same modal. The direct static /motion/index.html link remains compatible. The studio pauses the other timeline and closes on leaving Sjablonen.
- OBS replay, the local folder picker, launcher shortcuts, the tray, script adapters and the account callback are distinct inputs. The local source path never needs account access.
- The /api/publishing/:action dispatcher includes account operations, review and submission as well as plan actions. Viewing plans stays separate from editing, approving, moving or cancelling them. /api/delivery/:id/:action acts on local files. /api/live-review/:id/:action owns the explicit decision on a review.
- Multipart or route middleware can appear more than once for the same path prefix. The contract only counts final method and path registrations. Express static assets, implicit HEAD and non-HTTP child processes are excluded from the count. The map is a coverage check, not a claim that every external provider was exercised.

## Endpoint owners

### W01 · Import

Open **Start**. One quickImport form follows Start and Create. Link recognition and saved links use separate records. OBS and local uploads feed the same import service. State is held in source, discovery, import options.

- `GET /api/discovery`
- `POST /api/discovery/import`
- `POST /api/discovery/inspect`
- `POST /api/discovery/save`
- `POST /api/sources`
- `POST /api/urls/generate`
- `POST /api/urls/inspect`
- `POST /api/urls/recognize`

### W02 · Moment selection

Open **Start → Zelf instellen**. Select one source and an analysis pass. A reference scan, a manual draft and a batch have different semantics. State is held in source, job, review evidence.

- `GET /api/remake/recent`
- `POST /api/comedy-batch`
- `POST /api/platform-batch`
- `POST /api/remake/draft`
- `POST /api/remake/match`
- `POST /api/sources/:id/analyze`
- `POST /api/sources/:id/draft`

### W03 · Individual monitoring

Open **Live volgen**. Manual recordings, chat evidence and per-session stop share the monitor registry. A stopped alias must not end another subscription. State is held in monitor and active capture lease.

- `POST /api/monitors`
- `POST /api/monitors/:id/chat`
- `POST /api/monitors/:id/stop`

### W04 · Followed channels

Open **Live volgen → Mijn streamers**. The group form owns additions. The tray and badge read the same group. The browser draft survives navigation. State is held in live-five and monitor IDs.

- `GET /api/live-five`
- `POST /api/live-five`

### W05 · Find recordings

Open **Meer → Opnames zoeken**. One archive service owns coverage, gap recovery and copies. New upload discovery reuses normal imports. State is held in radar scan, job and source IDs.

- `GET /api/radar/coverage`
- `GET /api/radar/missed`
- `POST /api/radar`
- `POST /api/radar/compare`
- `POST /api/radar/copy`
- `POST /api/radar/preview`
- `POST /api/radar/stop`
- `POST /api/radar/youtube`

### W06 · Review moments

Open **Live volgen and Mijn clips**. Review cards stay attached to the live source. Saving copies the selected decision into an editable clip. Inspection is explicit. State is held in live-review and saved clip.

- `GET /api/live-review`
- `GET /api/live-review/:id/poster`
- `POST /api/live-review/:id/:action`
- `POST /api/live-review/:id/inspect`

### W07 · Library

Open **Mijn clips**. Legacy mine and projects hashes redirect inside the same view. Visibility, trash and purge remain separate decisions. State is held in source, clip, trash and visibility.

- `DELETE /api/clips/:id`
- `GET /api/sources/:id/thumbnail`
- `POST /api/clips/:id/duplicate`
- `POST /api/clips/:id/favorite`
- `POST /api/clips/:id/purge`
- `POST /api/clips/:id/rename`
- `POST /api/clips/purge`
- `POST /api/clips/restore`
- `POST /api/clips/trash`
- `POST /api/mine/purge`
- `POST /api/mine/visibility`

### W08 · Queue

Open **Wachtrij**. Start and the queue share compact state. The selected job links to its own result group. A retry or cancel is a user action. State is held in job, checkpoints and queue order.

- `GET /api/jobs/:id/history`
- `GET /api/jobs/:id/selection`
- `GET /api/state`
- `POST /api/jobs/:id/breaks`
- `POST /api/jobs/:id/cancel`
- `POST /api/jobs/:id/order`
- `POST /api/jobs/:id/retry`

### W09 · Editing

Open **Meer → Editor**. Quick edits, history, retained footage and original comparisons converge on one clip revision. Use Mijn clips to leave the full editor. State is held in clip, version, live-context and transcript.

- `GET /api/clips/:id/frame-times`
- `GET /api/clips/:id/name-evidence`
- `GET /api/clips/:id/versions`
- `GET /api/clips/:id/versions/:revision`
- `GET /api/live-context/:sourceId`
- `GET /api/sources/:id/frame`
- `GET /api/sources/:id/video`
- `GET /api/sources/:id/waveform`
- `PATCH /api/clips/:id`
- `POST /api/clips/:id/opening`
- `POST /api/clips/:id/pause-review`
- `POST /api/clips/:id/recut`
- `POST /api/clips/:id/story-source`
- `POST /api/clips/:id/sync-words`
- `POST /api/clips/:id/transcribe`
- `POST /api/clips/:id/versions`
- `POST /api/clips/:id/versions/:revision/restore`
- `POST /api/live-context/:sourceId`
- `POST /api/sources/:id/browser-copy`

### W10 · Styles and extra tools

Open **Meer → Sjablonen, Muziekmontage, Logo toevoegen**. Motion lives in the templates dialog. Two embedded timelines keep their project formats. Only one plays. Specialist renders retain independent assets. State is held in preset, style, music, logo, render and project.

- `GET /api/cinematic/music`
- `GET /api/cinematic/music/:id`
- `GET /api/cinematic/renders`
- `GET /api/cinematic/renders/:id/:asset`
- `GET /api/short-presets`
- `GET /api/watermark/renders/:id/:asset`
- `POST /api/cinematic/music`
- `POST /api/cinematic/music/:id/analyze`
- `POST /api/cinematic/renders`
- `POST /api/cinematic/suggest`
- `POST /api/clips/:id/style-preview`
- `POST /api/reference`
- `POST /api/watermark/logo`
- `POST /api/watermark/renders`
- `POST /api/watermark/renders/:id/project`

### W11 · Export and local files

Open **Editor and Mijn clips**. Proof, revision-bound files, bulk downloads and platform variants have separate output identities. Delivery history preserves the chosen revision. State is held in clip revision, export, proof, download and delivery-file.

- `GET /api/clips/:id/:asset`
- `GET /api/clips/:id/montagecheck`
- `GET /api/clips/:id/montagecheck/:key/:file`
- `GET /api/clips/:id/proof`
- `GET /api/clips/:id/youtube-copy`
- `GET /api/delivery/:id/download`
- `GET /api/delivery/:id/history/:job`
- `GET /api/downloads`
- `GET /api/preflight/:id`
- `GET /api/sources/:id/download`
- `POST /api/clips/:id/export`
- `POST /api/clips/:id/montagecheck`
- `POST /api/clips/:id/platform-pair`
- `POST /api/clips/:id/preview`
- `POST /api/delivery/:id/:action`
- `POST /api/downloads`
- `POST /api/preflight/:id`

### W12 · Calendar

Open **Meer → Kalender**. A single calendar combines dated and undated tasks. Plan reads use planList and planAlerts. Changes go through the planner under W13. State is held in calendarEdit, planDraft and submission.

- `GET /api/calendar`
- `GET /api/calendar/:id/preview`
- `GET /api/story/planner`
- `POST /api/calendar/edit`

### W13 · Accounts and publishing

Open **Instellingen and publishing dialog**. One authenticated dispatcher handles accounts, draft, preparation, review, confirmation, status and cancellation. The OAuth return is distinct. A read does not grant posting permission. State is held in account, submission and planner records.

- `GET /oauth/:p`
- `POST /api/clips/:id/postiz-media`
- `POST /api/publishing/:action`

### W14 · Analytics

Open **Meer → Resultaten**. Separate platform observations, local evidence, blind review, public trends and feedback. Keep measurement time and source identity. State is held in evidence, goals, learning, trial, five and feedback.

- `GET /api/evidence`
- `GET /api/evidence/replay/:clipId/:stamp`
- `GET /api/five`
- `GET /api/goals`
- `GET /api/learning`
- `GET /api/shorts-feed`
- `GET /api/viral`
- `GET /api/viral/twitch/test`
- `POST /api/blind-review/opening`
- `POST /api/blind-review/save`
- `POST /api/blind-review/start`
- `POST /api/evidence/attach`
- `POST /api/evidence/like-timing`
- `POST /api/evidence/review`
- `POST /api/evidence/snapshot`
- `POST /api/five`
- `POST /api/five/feedback`
- `POST /api/goals`
- `POST /api/learning`
- `POST /api/radar/feedback`
- `POST /api/shorts-feed`

### W15 · Studio service

Open **Meer → Instellingen**. One desktop launcher and local service. Shared settings control resource budgets. Managed restart resumes from a completed checkpoint. State is held in settings, installation and running instance.

- `GET /api/hardware`
- `GET /api/studio-version`
- `GET /api/update-restart`
- `POST /api/update-restart`
- `PUT /api/settings`

### SHELL · Shell and old bookmarks

Open **Desktop**. Static script adapters, site icon and the 15 supported direct paths. The two library aliases and create share existing surfaces. State is held in view hash and navigation history.

- `GET /batch`
- `GET /calendar`
- `GET /cinematic`
- `GET /create`
- `GET /edit`
- `GET /favicon.ico`
- `GET /home`
- `GET /insights`
- `GET /library`
- `GET /live`
- `GET /mine`
- `GET /name-review.js`
- `GET /projects`
- `GET /queue`
- `GET /settings`
- `GET /story-title.js`
- `GET /studio-captions.js`
- `GET /templates`
- `GET /title-reference.js`
- `GET /watermark`

# Companion protocol (v1)

A **companion** is another browser extension (a ratings tracker, a watch log...) that shows its own ratings, statuses and
favorites in the Better Crunchyroll lists view. Both extensions stay independent: they only exchange messages with
`chrome.runtime.sendMessage(extensionId, message)`, and the browser tells each side who sent a message (`sender.id`).

Better Crunchyroll's id is pinned by the `key` of its manifest: **`adnnfdahfhaedcemnnigjpfpmjhcabin`** (Chrome, also when
loaded unpacked).

## 1. Hello (companion → Better Crunchyroll)

Send it whenever your background starts. Better Crunchyroll remembers you, then asks the user in its view
("Autoriser / Refuser"). Nothing is sent to a companion the user did not allow, and only one companion is active at a time.

```json
{
  "type": "bcr:hello",
  "protocol": 1,
  "name": "My tracker",
  "statuses": [{ "value": "watching", "label": "En cours" }]
}
```

`name`: 1 to 40 characters, shown to the user. `statuses`: up to 20, shown in the status menus (empty: no statuses).
Answer: `{ "ok": true, "approved": true | false | null }` (`null`: the user has not decided yet).

## 2. Requests (Better Crunchyroll → companion)

Listen with `chrome.runtime.onMessageExternal` and **check `sender.id`** is Better Crunchyroll's id.

### `bcr:lookup`: state of the shows on screen

```json
{ "type": "bcr:lookup", "protocol": 1, "seriesIds": ["GRDV0019R", "G4PH0WXVJ"] }
```

Answer with the shows you know (leave the others out):

```json
{ "ok": true, "result": { "GRDV0019R": { "rating": 4, "status": "watching", "favorite": false } } }
```

### `bcr:update`: the user rated a show, changed its status or favorite

```json
{
  "type": "bcr:update",
  "protocol": 1,
  "series": {
    "seriesId": "GRDV0019R",
    "title": "...",
    "url": "https://www.crunchyroll.com/fr/series/GRDV0019R/...",
    "posterUrl": "https://...",
    "description": "...",
    "categories": ["Action"],
    "year": 2019,
    "rating": 4.8
  },
  "patch": { "rating": 5 }
}
```

`series` carries what you need to create the show on your side. `patch` holds only the changed fields:
`rating` (1 to 5, or `null` to clear), `status` (one of your values, or `null`), `favorite` (boolean).
Answer with the show's new state: `{ "ok": true, "result": { "rating": 5, "status": null, "favorite": false } }`.

### Errors

`{ "ok": false, "error": "Short message for the user" }`. Better Crunchyroll shows it and keeps working without ratings.

## Data and trust

- A companion only receives what is listed above: Crunchyroll series ids, titles and public metadata of the shows on
  screen. Never the Crunchyroll session, never the user's lists or history.
- Better Crunchyroll validates every answer (shape, rating range) and ignores anything else.
- `protocol` changes when a message changes in a way older companions would misread.

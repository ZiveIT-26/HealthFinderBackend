[← Back to README](../README.md)

# HealthFinder API

Base URL: `http://localhost:3000`

`GET /` is public. All `/chat`, `/shared-memory`, and `/alert` endpoints, as
well as `POST /auth/logout`, require a backend access token in the `Bearer`
authorization scheme:

```http
Authorization: Bearer <access-token>
```

## Google authentication

The Flutter app must obtain a Google ID token and exchange it with the backend:

```http
POST /auth/google
Content-Type: application/json

{
  "idToken": "google-id-token"
}
```

The backend verifies the Google token audience and signature, creates or
updates the local user, and returns a random backend access token. Only a
SHA-256 hash of the token is stored in the database. Its 90-day inactivity
expiration is extended whenever it is used:

```json
{
  "accessToken": "backend-access-token",
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "displayName": "User",
    "avatarUrl": "https://..."
  }
}
```

### Logout

`POST /auth/logout` revokes the current access token. Include it in the
`Authorization` header as shown above. After logout, it cannot be used again.

### Development test authentication

For local API testing without a Google ID token, set
`TEST_AUTH_ENABLED=true` in the backend environment and call:

```http
POST /auth/test-login
```

This creates or reuses a deterministic test user and returns the same
`{ accessToken, user }` response shape. The endpoint returns `403` unless test
authentication is enabled, and is always blocked when `NODE_ENV=production`.

## Health check

`GET /`

Returns:

```text
Hello World!
```

## Start or continue a chat

`POST /chat`

Headers:

```http
Content-Type: application/json
Authorization: Bearer <access-token>
```

Request:

```json
{
  "prompt": "I have had a headache for three days. Find me a doctor.",
  "sessionId": "optional-existing-session-id",
  "location": {
    "lat": 48.7164,
    "lon": 21.2611
  }
}
```

`location` is optional. When it is sent, it becomes the chat's location, as if
the user had answered a `location_request` with their current position (see
[Location requests](#location-requests)). Invalid coordinates are ignored.
Valid ranges are latitude `-90..90` and longitude `-180..180`.

Response `200`:

```json
{
  "streamId": "uuid",
  "sessionId": "uuid"
}
```

Use the returned `streamId` to open the response stream. Keep `sessionId` for
follow-up messages.

If `prompt` is missing or empty, the API returns `400`.

## Stream the assistant response

`GET /chat/stream/:streamId`

Headers:

```http
Accept: text/event-stream
Authorization: Bearer <access-token>
```

The response is **Server-Sent Events (SSE)**. Each event is a JSON object in a
`data:` line:

```text
data: {"type":"token","text":"Hello"}

```

Possible payloads:

| Payload | Fields |
| --- | --- |
| Token message | `{ "type": "token", "text": "..." }` |
| Doctors list | `{ "type": "doctors_list", "doctors": [...] }` |
| Heartbeat | `{ "type": "heartbeat", "timestamp": "ISO-8601" }` |
| Session title | `{ "type": "title", "sessionId": "uuid", "title": "..." }` |
| Location request | `{ "type": "location_request", "requestId": "uuid", "reason": "optional text" }` |
| Error | `{ "type": "error", "message": "..." }` |

Doctor objects contain:

```json
{
  "name": "Doctor name",
  "speciality": "Speciality",
  "address": "Address",
  "url": "https://...",
  "phone": "optional string or null",
  "email": "optional string or null",
  "additionalInfo": "optional string or null"
}
```

The stream closes when the response is complete. A stream ID is consumed after
the first request; do not retry the same stream ID.

The HTTP stream does not emit debug events. Assistant text is delivered as
multiple `token` events; doctor results, when available, are delivered in a
separate `doctors_list` event.

## Location requests

The assistant may need to know where to search for doctors. It then pauses the
response and asks the app: the stream sends

```text
data: {"type":"location_request","requestId":"uuid","reason":"To find doctors near you"}

```

`reason` is optional. `"change": true` is added when the user asked to search
somewhere else: the app should then show the choice again, even if it
remembers one for this chat.

The app asks the user whether to use their current position or their home
address, and answers with `POST /chat/location`. The stream stays open and
continues after the answer. Without an answer within 2 minutes, the assistant
continues without a location.

`POST /chat/location`

Headers:

```http
Content-Type: application/json
Authorization: Bearer <backend-jwt>
```

Request, the user shared a location:

```json
{
  "requestId": "uuid from the event",
  "source": "current",
  "location": { "lat": 48.7164, "lon": 21.2611, "label": "Košice - Staré Mesto" }
}
```

`source` is `"current"` (the device's position) or `"home"` (the home address
saved in the app). `label` is optional: a place name for the assistant, for
example from reverse geocoding on the device.

Request, the user declined:

```json
{ "requestId": "uuid from the event", "source": "declined" }
```

Responses:

- `204`: the stream continues.
- `400`: invalid `source` or coordinates.
- `404`: no such request for this user (already answered or timed out).

The location is kept in the server's memory for the current response only and
is not saved to the database. The model only sees the label, never the
coordinates; facility searches use the coordinates to sort by distance. Every
new message asks again, so a moving user is not searched from an old point.
Asking the user once per chat is the app's job: it may remember the user's
choice and answer the next requests by itself with a fresh position.
The assistant does not ask in an emergency.

## Frontend example

```js
const start = await fetch(`${API_URL}/chat`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ prompt }),
});

const { streamId, sessionId } = await start.json();
const events = new EventSource(`${API_URL}/chat/stream/${streamId}`);

events.onmessage = ({ data }) => {
  const chunk = JSON.parse(data);
  // chunk.type === "token": append chunk.text
  // chunk.type === "doctors_list": render chunk.doctors
  // chunk.type === "heartbeat": ignore
  // chunk.type === "location_request": ask the user, then POST /chat/location
  // chunk.type === "error": show an error
};

events.onerror = () => events.close();
```

For a follow-up message, send the returned `sessionId`:

```js
await fetch(`${API_URL}/chat`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ prompt: "What about cardiology?", sessionId }),
});
```

## Chat history

`GET /chat/history/:sessionId`

Returns the saved messages in chronological order. Assistant messages that
contain doctor results include a `payload` object:

```json
[
  {
    "role": "user",
    "content": "Find me a neurologist.",
    "payload": null
  },
  {
    "role": "assistant",
    "content": "I found neurologists near you.",
    "payload": {
      "type": "doctors_list",
      "doctors": [
        {
          "name": "Doctor name",
          "speciality": "Speciality",
          "address": "Address",
          "url": "https://...",
          "phone": null,
          "email": null,
          "additionalInfo": null
        }
      ]
    }
  }
]
```

The session must belong to the authenticated user.

## Chat sessions

`GET /chat/sessions`

Returns all sessions belonging to the authenticated user, newest first,
without chat histories:

```json
[
  {
    "id": "uuid",
    "title": "Headache consultation",
    "createdAt": "2026-11-23T18:30:00.000Z"
  }
]
```

`DELETE /chat/sessions/:id` deletes one session and its messages. The session
must belong to the authenticated user. It returns `200` with an empty body.

`DELETE /chat/sessions` deletes all sessions belonging to the authenticated
user. It returns `200` with an empty body.

## Disease alerts

`GET /alert/disease`

Returns stored alerts for the server's current and previous ISO calendar weeks,
with current-week alerts first:

```http
GET /alert/disease
Authorization: Bearer <backend-access-token>
```

Response `200`:

```json
[
  {
    "alert_id": "acute_respiratory_illnesses_kosice_1_2026_48",
    "type": "disease_incidence_increase",
    "severity": "high",
    "geographic_area": "Okres Košice I",
    "indicator": "Akútne respiračné ochorenia",
    "measurements": {
      "current_incidence": 123.4,
      "percentage_change": 30.2,
      "unit": "cases_per_100000"
    },
    "reporting_period": {
      "previous_week": { "year": 2026, "week": 47 },
      "current_week": { "year": 2026, "week": 48 }
    },
    "threshold": {
      "operator": ">",
      "value": 25,
      "unit": "percent",
      "policy": "healthfinder_provisional"
    },
    "source": "UVZ_SR"
  }
]
```

Alerts cover acute respiratory illnesses and influenza-like illnesses in the
five districts of the Košice Region. An alert is generated when the weekly
report's comparison with the previous week for a district and indicator is
greater than 25%. The `current_incidence` measurement is cases per 100,000
people under the care of reporting physicians. The threshold and `high` severity
are provisional HealthFinder policy, not an official public-health severity
classification.

Data is parsed from weekly reports published by the Public Health Authority of
the Slovak Republic (`UVZ_SR`).

At startup and weekly, the backend searches for the newest valid report,
starting with the server's current ISO week and searching back through the
previous year if needed. Alerts are stored once per report week. This endpoint
looks up the server's current and previous ISO year/week; it does not fall back
to older reports when publication is delayed. Each alert's `reporting_period`
identifies its report week. An empty array means no qualifying alerts were
stored for either week.

## Shared memories

All shared-memory endpoints operate only on the authenticated user's memories.

`GET /shared-memory` returns the user's saved memories:

```json
[
  {
    "id": "1",
    "content": "Prefers appointments near home."
  }
]
```

`DELETE /shared-memory/:memoryId` deletes one of the user's memories and
returns `200` with an empty body.

`DELETE /shared-memory` deletes all of the authenticated user's memories and
returns `200` with an empty body.

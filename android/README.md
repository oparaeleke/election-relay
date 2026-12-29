# Election Relay

Dual-mode Android field kit for a 48-hour election window.

- **Broadcast** records CameraX video at the chosen quality: 480p, 540p, 720p, or 1080p, with the capture rate locked at 20 fps. 540p uses the 720p encoder at a 540p bitrate, because CameraX has no 960×540 size. Every 2.0 seconds the current file closes and the next one opens without rebinding the camera. The MP4 is transmuxed to MPEG-TS and deleted. The `.ts` file stays in internal storage until S3 returns HTTP 200. The polling unit on a broadcast is the one GPS finds within 200 m of the phone, inside the registered ward. The camera can be the rear phone camera, the front phone camera, a USB body camera, or a USB drone. The drone is the second external camera. Switch source before going live, or while live. Set `DESK_URL` to the website origin. Control can turn GPS location off for `all`, a state, a ward, or one polling unit. The most specific switch wins. When it is off, the phone keeps the polling unit chosen at registration and does not wait for a GPS hit. An empty `DESK_URL` leaves GPS on.
- **Upload** uses an OkHttp client with 30s connect, write, and read timeouts and a 50-socket pool. Each segment asks a Lambda for a presigned URL, then PUTs the bytes. Failures wait 2s, 4s, 8s, and 16s, five attempts total. After that the file stays on disk and is tried again as a new burst once a minute.
- **Telemetry** publishes battery, temperature, and recent S3 write latencies to AWS IoT Core every 10 seconds.
- **Receiver** shows two independent Media3 players. Load control is 2500 / 5000 / 1000 / 1500 ms. Every media request sends `X-Device-Id` and `X-Active-Streams`. Moderated chat is polled from `chat_feed.json` every 2 seconds.

## Open

Open the `android` directory in Android Studio (Ladybug or newer, JDK 17). Let it create `local.properties`. Set the `buildConfigField` values in `app/build.gradle.kts`:

| Field | Used for |
| --- | --- |
| `COGNITO_REGION` | User pool and identity pool region |
| `COGNITO_USER_POOL_ID` | Sent as client metadata to the custom-auth triggers |
| `COGNITO_CLIENT_ID` | Public app client with custom auth enabled, no secret |
| `COGNITO_IDENTITY_POOL_ID` | Unauthenticated role that can `iot:Connect` and `iot:Publish` |
| `IOT_ENDPOINT` | ATS endpoint host, no scheme |
| `PRESIGN_URL` | HTTPS Lambda that returns `{ "url": "<s3 presign>" }` |
| `REGISTER_DEVICE_URL` | HTTPS `POST /register-device` on API Gateway |
| `PRIMARY_HLS` / `SECONDARY_HLS` | CloudFront HLS playlists |
| `CHAT_FEED_URL` | CloudFront URL of `chat_feed.json` |
| `JURISDICTION_REGISTRY_BASE_URL` | CDN origin that serves `state_01.json` … `state_37.json` |

A new email first calls Cognito `SignUp`. The app ships only `assets/jurisdictions/state_indices.json`. Choosing a state downloads `${JURISDICTION_REGISTRY_BASE_URL}/state_XX.json` on `Dispatchers.IO` and decodes that one INEC tree with `Json.decodeFromStream`. The state is committed in one Room transaction, in 5,000-row batches. If the stream fails, the transaction rolls back and nothing from that attempt is kept. Success sets `is_state_XX_cached` and unlocks LGA, ward, and polling unit. Global viewer and receiver mode use the same index and the same one-state download. Choosing a polling unit loads `/roster/<delimitation>`, which lists cameras that uploaded in the last 20 seconds. Choosing a camera releases the player and opens `…/live/<delimitation>/<deviceId>/primary.m3u8`. A second camera can open the other window. A missing coordinate is filled from a grid anchored at 9.0820 N, 8.6753 E. Selecting a unit asks Geocoder for `"[pu], [ward] Ward, [lga], [state] State, Nigeria"` and overwrites that point when a fix comes back. The national id is the delimitation string (`01/01/01/005`). After the id token, `POST /register-device` sends `userId`, `deviceId`, `deviceHardware`, `requestedMode` (`BROADCAST` or `RECEIVER`), `targetWardId` (`State/LGA/Ward`), `latitude`, and `longitude`.

Broadcast mode watches `FusedLocationProviderClient` at high accuracy. The phone may feed any polling unit in the registered ward. Inside 200 m of one of those centroids, recording unlocks and the segment JSON carries that `pollingUnitId`. Walking to another unit in the same ward changes the id without rebinding the camera. Leaving the ward stops the recorder and holds the screen on a lockout until the phone is back inside.

On the broadcast phone, allow unrestricted battery use when prompted. The ingest service is a camera, microphone, and location foreground service and holds a partial wake lock capped at 48 hours. Recording pauses if the battery reaches 45°C or a thermal zone reaches 70°C; uploads continue, and recording resumes after it cools.

Presign JSON may use `url` or `uploadUrl`. The PUT is `video/mp2t`. A segment is removed only after status 200.

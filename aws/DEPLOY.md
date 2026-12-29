# Election Relay on AWS

This stack is the control plane the Android app already calls. Nothing in the phone has to change except the `buildConfigField` values.

## What gets created

| Piece | Why it exists |
| --- | --- |
| Cognito user pool | Email sign-up, then a 6-digit custom-auth sign-in |
| Three auth Lambdas | `defineAuthChallenge`, `createAuthChallenge`, `verifyAuthChallengeResponse`. All functions use `nodejs22.x` |
| SES identity | Sends both the sign-up confirmation and the sign-in code |
| HTTP API | `POST /register-device` and `POST /presign` require the Cognito id token. `GET /roster/*` is only reachable through CloudFront |
| S3 + CloudFront | MPEG-TS segments, per-camera HLS playlists, chat JSON, and `state_XX.json` |
| Playlist Lambda | Each uploaded `.ts` rewrites only that camera's `live/<unit>/<device>/primary.m3u8` |
| Roster Lambda | `GET /roster/<unit>` lists cameras that uploaded in the last 20 seconds. CloudFront caches it for 1 second |
| DynamoDB | Device registry, plus a presence row per live camera. Presence rows expire after a day with no uploads |
| Cognito identity pool | Unauthenticated role whose only rights are MQTT connect and publish |
| IoT Core | The phone publishes vitals to `election/relay/<deviceId>/vitals` |

A broadcast phone cannot get a presigned URL until `POST /register-device` has stored that hardware id, the mode is `BROADCAST`, and the `pollingUnitId` sits inside the registered ward (`01/01/01/005` under ward `01/01/01`).

One polling unit can take 100 cameras at once. Each camera writes `segments/<unit>/<deviceId>/seg_00000001.ts` and its own playlist. Viewers never share a playlist, so cameras do not overwrite each other. Twenty thousand viewers of that unit hit CloudFront. Playlists, chat, and the roster are cached for one second, and the MPEG-TS slices are cached for a day, so S3 sees about one origin read per edge per second instead of one read per phone.

Idle cost is the point of the shape. There is no NAT, no cache cluster, no provisioned concurrency, and no always-on writer. DynamoDB is on-demand. S3 lifecycle deletes segments and playlists after one day. Presence rows carry `expiresAt` and DynamoDB TTL removes them. With no cameras and no viewers the request meters stay at zero. The first terabyte of CloudFront egress each month is free. After that, Nigeria egress is about $0.11 per GB, which is the bill once a unit is actually being watched.

Receiver mode and global viewer both ask for a polling unit, then a camera from `/roster/<unit>`. A second camera is optional and opens the second window. The old single file `live/index.m3u8` is not written.

## Before you apply

1. Terraform 1.5 or newer, and AWS credentials that can create the resources above. CloudFront and IAM must be allowed.
2. The stack defaults to `eu-west-2` (London). AWS IoT Core is not in Cape Town: `iot.af-south-1.amazonaws.com` does not exist, and apply fails with `no such host`. Do not use the Lagos Local Zone. Do not use `us-east-1`. The phone region must match London.
3. Pick the From address, for example `relay@yourdomain.org`. SES has to be allowed to send as that address.
4. If the account is still in the SES sandbox, open the inbox you will sign up with and be ready to click the verification mail. Production access is required before a real election, because the sandbox can only mail verified recipients and the daily quota is small.

## Deploy

```bash
cd aws
terraform init
terraform apply -var ses_from_email=relay@yourdomain.org
```

The provider calls STS in `us-east-1` (`sts_region`) and creates resources in `eu-west-2`.

Every Lambda uses `nodejs22.x`. That is the newest runtime the AWS provider on your machine will accept. Its schema stops at `nodejs22.x`, so `nodejs24.x` fails apply before AWS is called. Node.js 20 ended support on 30 April 2026. Node.js 22 on Lambda is supported until 30 April 2027. The function code does not change.

When `terraform version` and `terraform providers` show `hashicorp/aws` 6.21 or newer, apply again with `-var lambda_runtime=nodejs24.x`. Do not set that until the provider list includes `nodejs24.x`. Node.js 24 is supported until April 2028. Node.js 26 is only a preview, so it is not used.

`apply` takes about 10 minutes, almost all of it CloudFront. When it finishes:

```bash
terraform output android_build_config
```

Open the mailbox for `ses_from_email` and confirm the SES identity. Until that link is clicked, Cognito cannot send the sign-up code and the custom-auth Lambda cannot send the sign-in code.

## Point the phone at it

Replace the matching lines in `android/app/build.gradle.kts` with `terraform output android_build_config`. The names already match `RelayConfig`. Rebuild the app. Do not put a client secret on the app client; the stack creates it without one.

`IOT_ENDPOINT` is the hostname only. The app adds nothing in front of it.

## Jurisdiction files

The bucket root is the registry. The phone requests `https://<cloudfront>/state_01.json`. `state_01.json` (a one-unit Abia sample) is uploaded by Terraform so the first selection works. The real shards are not in this repo. Upload them with the same names the phone builds:

```bash
BUCKET=$(terraform output -raw media_bucket)
aws s3 cp ./state_02.json "s3://$BUCKET/state_02.json" --content-type application/json
# or a whole directory of state_01.json … state_37.json
aws s3 sync ./jurisdictions "s3://$BUCKET/" --exclude "*" --include "state_*.json" --content-type application/json
```

Files belong at the bucket root, not under a prefix. CloudFront does not cache `*.json` for long.

## How a broadcast is admitted

1. The app calls Cognito `SignUp` with the email. Cognito mails its own 6-digit confirmation code.
2. After `ConfirmSignUp`, the app starts `CUSTOM_AUTH`. `createAuthChallenge` mails a second 6-digit code through SES. A wrong answer can be retried twice; the same code is reused so a second mail is not sent. The third miss fails the session.
3. The app sends the id token to `POST /register-device` with `userId`, `deviceId`, `deviceHardware`, `requestedMode`, `targetWardId`, `latitude`, and `longitude`. The Lambda ignores a `pk` that does not equal `USER#<token sub>`.
4. Each 2-second file is `seg_00000001.ts`. `POST /presign` checks the registry, then returns `{ "url" }` for `s3://<bucket>/segments/<pollingUnitId>/seg_00000001.ts`. The PUT is signed for `Content-Type: video/mp2t` and expires in 300 seconds.
5. The object-created event appends that segment to `live/<pollingUnitId>/<deviceId>/primary.m3u8` (the last 8 slices, about 16 seconds) and refreshes the camera's presence row. It does not touch any other camera or a national playlist.

Chat for the plain receiver is `chat/chat_feed.json`. Replace that object to change the ticker. The player expects:

```json
{ "messages": [ { "id": "1", "author": "desk", "text": "Polls are open.", "at": 0 } ] }
```

Global viewer reads `chat/<delimitation>/chat.json` beside the unit playlist. Drop a file there per unit if that window needs its own ticker.

## Checks

Sign-up and sign-in are easiest on a device. The registry and the edge can be checked from a shell.

```bash
# national chat, after CloudFront is deployed
curl -fsS "$(terraform output -raw chat_feed_url)"

# sample state shard
BASE=$(terraform output -raw jurisdiction_registry_base_url)
curl -fsS "$BASE/state_01.json" | head
```

CloudWatch log groups have the same names as the functions: `election-relay-create-auth`, `election-relay-register-device`, `election-relay-presign`, `election-relay-playlist`.

A presign call without a `DEVICE#` row returns 403. That is the intended closed default.

## On election day

- Move SES out of the sandbox a few days before. Cognito and the sign-in Lambda both stop if the account is still sandboxed and the volunteer address was never verified.
- Leave API throttling where the stack set it (2,000 requests/second, burst 5,000). Raise the account Lambda concurrency if more than a few thousand phones will upload at once. Each phone asks for a URL about every 2 seconds, and only after it is inside its ward.
- Segments expire after 3 days. Playlists do not. That covers a 48-hour window without keeping every slice.
- MQTT is QoS 0 and the identity pool cannot read S3 or DynamoDB. A stolen unauthenticated identity can only publish vitals on `election/relay/*/vitals`.
- CloudFront does not cache `.m3u8` or `.json`. Segment files use the normal optimized cache.

## Tear down

```bash
terraform destroy -var ses_from_email=relay@yourdomain.org
```

Empty the media bucket first if destroy stops on it. `aws s3 rm "s3://$BUCKET" --recursive` then run destroy again.

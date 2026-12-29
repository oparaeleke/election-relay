# Election Relay — production setup

Two systems. The phones and the video live on AWS in Cape Town. The website, the wallets, the staff panel, and the permission to upload live on the desk. Do the desk first, then AWS, then point AWS at the desk. If you reverse that, phones can be given upload URLs with no wallet check.

Video bytes never sit on the desk. The desk only says yes or no, then records the charge.

## What each side owns

| System | Where | Owns |
| --- | --- | --- |
| Desk | Vercel functions in Frankfurt, Neon Postgres in Europe | Accounts, members, wallets, the ledger, memberships, reseller codes, sponsorship escrow, prices, the daily ceiling, staff |
| Phone plane | Terraform in `aws/`, region `af-south-1` | Cognito, device registry, S3, CloudFront, presign, playlists |
| Paystack | Their dashboard | Naira in and cash-out. The desk is the only webhook |

The website and the phones share one Neon database. A member, a video row, a wallet, and a sponsorship are the same record on both. The website does not sign in with Cognito. Phones do. Cognito is copied into `members` so the two logins can meet on the email.

## What you need before the first command

- An AWS account that can create IAM, Lambda, API Gateway, S3, CloudFront, Cognito, SES, DynamoDB, and IoT in **af-south-1**. CloudFront takes most of the apply.
- A domain you control, and an address such as `relay@yourdomain.org` for SES.
- A Neon project in Europe. Neon has no Cape Town. Use `aws-eu-central-1` if it is offered. Copy the **pooled** connection string. The host contains `-pooler`.
- A Paystack account. Stay on test keys until a real top-up and a real cash-out of ₦100 both succeed.
- Terraform 1.5 or newer, the AWS CLI, and Node.js 22 or newer on the machine that builds the desk.
- The jurisdiction files `state_01.json` through `state_37.json`. Terraform uploads a one-unit sample only.
- Two long random strings you keep. One is `COGNITO_SYNC_SECRET`. The other is `BETTER_AUTH_SECRET`. They are not the same value.

## 1. Neon

Create the project in Europe and copy the pooled URL. Add `?sslmode=require` if the string does not already have it.

Use the **Launch** plan for a live test. There is no monthly minimum. Compute is $0.106 per CU-hour and storage is $0.35 per GB-month. Scale to zero after 5 minutes, so a quiet month is about **$1** of storage. Leave a small compute size awake only for the voting window. The free plan stops at 100 CU-hours and 1 GB. Do not use it on election day.

The desk caps its pool at 5 connections. A phone is cleared for up to a minute at a time, not once per 2-second slice. That is what keeps election day off a per-slice query bill.

## 2. Desk on Vercel

`vercel.json` only sets the install command. It does **not** choose a region. In the Vercel project settings, put the functions in **Frankfurt** (`fra1`), next to Neon. Do not pin them to Cape Town. The desk answers wallet checks. It does not hold video, and Cape Town functions cost more while sitting farther from the database.

Pro is **$20 a month**, which includes $20 of usage credit. A quiet month is still about $20. One busy unit does not cover that. About fifty units that are actually filming do.

Do not send the video through the Vercel domain. Phones upload to S3 in Cape Town. Viewers watch through CloudFront. Past the included 1 TB, Vercel transfer is about $0.15 per GB, so one 720p viewer for 10 hours is about 9 GB and about **$1.35** on top of the $1 CloudFront already costs. That cuts the viewing margin roughly in half.

A recording started in the website browser is written to the desk disk. That disk is not durable on Vercel, and it is not sealed or locked. Election video is captured on the phones only.

Set these environment variables **before the first deploy**, for Production, Preview, and the build:

```text
DATABASE_URL=postgresql://...-pooler.../neondb?sslmode=require
BETTER_AUTH_SECRET=the-second-long-random-string
BETTER_AUTH_URL=https://<desk-origin>
PAYSTACK_SECRET_KEY=sk_test_...
COGNITO_SYNC_SECRET=the-long-random-string
COGNITO_REGION=eu-west-2
COGNITO_USER_POOL_ID=
COGNITO_CLIENT_ID=
FACEBOOK_CLIENT_ID=
FACEBOOK_CLIENT_SECRET=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

`BETTER_AUTH_URL` is the public origin with no trailing slash. `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` stay empty until Terraform finishes. Fill them in and redeploy. The desk cannot check a phone token until both are set.

`npm run build` runs `npm run db:migrate`. That is the only thing that applies `migrations/*.sql` to Neon. Neon does not migrate itself on the first request. `DATABASE_URL` must be present **during the build**. If it is missing, the log says `[migrate] DATABASE_URL not set — skipping` and the site will then fail on missing tables. Set the variable and deploy again.

An empty `DATABASE_URL` is worse than a failed build. The desk then uses a private file database that AWS cannot see. Do not deploy that.

Do not set `VITE_AUTH_ENABLED=false` on any address the public can open. That flag turns the visitor into the local staff user.

Leave the build command as `npm run build`. Do not add a second migrate step.

`npm install` must land on **Vite 8.4.4 or newer**. Versions 8.3.0 through 8.3.6 are a critical hole in the development server. Check with `node -p "require('vite/package.json').version"`. If an older `node_modules` is kept, delete it and install again.

### Who is staff

The website sign-in is Better Auth. Email, X, and the other shared buttons stay as they are. Google and Facebook talk to those companies directly. In Google Cloud, create an OAuth client and set the redirect to `https://<desk-origin>/api/auth/callback/google` (local preview also needs `http://127.0.0.1:8081/api/auth/callback/google`). Put the client id and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. In the Meta app, turn on Facebook Login and set `https://<desk-origin>/api/auth/callback/facebook` (local: `http://127.0.0.1:8081/api/auth/callback/facebook`). Put those in `FACEBOOK_CLIENT_ID` and `FACEBOOK_CLIENT_SECRET`. Restart after either pair is set. Until a pair is set, that button stays on the page and names the missing values. Phones use Cognito, not this login.

The `staff` table starts empty. The first signed-in person who opens the desk becomes the owner, with `owner`, `rates`, `disputes`, `staff`, `locks`, and `notify`. Open the site yourself and sign in before you publish the address. Anyone who gets there first becomes the owner.

After that, Control invites a person by email and chooses privileges. The invite becomes real the next time that email opens the desk. Privileges:

| Privilege | What it opens |
| --- | --- |
| `rates` | The per-minute multiplier, the naira rate, the keep-longer multiplier, the daily ceiling |
| `locks` | The national lock, hierarchy enforcement, and GPS on or off for a place |
| `notify` | Who hears a new sponsorship |
| `staff` | Invites, the member list, the dashboard, and reseller-code suspension |
| `disputes` | A disputed bond and the delivery trail |
| `owner` | All of the above |

### Routes AWS and Paystack call

Lambda calls these with the header `x-relay-sync-secret`. A wrong or missing secret is rejected.

- `POST /api/cognito-sync`
- `POST /api/may-upload`

Phones call `POST /api/phone` with the Cognito ID token. That is the wallet, the profile, membership, sponsorships, groups, and share links.

Paystack calls `POST /api/paystack`.

Share links are public and do not play the video. `/v/<token>` is one video, `/l/<token>` is a list, `/c/<token>` is a list of lists. Each page tells the visitor to install the app. Watching still spends a wallet.

## 3. Paystack

1. Webhook URL: `https://<desk-origin>/api/paystack`
2. Events: `charge.success`, plus transfer success and transfer failure.
3. Leave the test secret in place until a test top-up lands in `ledger` with reason `topup` and a second delivery of the same event does not credit it again.

Cash-out pays only cleared naira, and only while Paystack's naira balance covers every wallet plus every open sponsorship. A wallet top-up is uncleared for 2 days, so a cash-out of a fresh top-up is refused. A reseller credit is marked cleared when the membership payment succeeds, because that money has already been collected, and it can be withdrawn without waiting the 2 days.

## 4. Phone plane

```bash
cd aws
terraform init
terraform apply \
  -var aws_region=eu-west-2 \
  -var ses_from_email=relay@yourdomain.org \
  -var desk_url=https://<desk-origin> \
  -var cognito_sync_secret=the-long-random-string
```

`desk_url` has no trailing slash. If it is empty, presign skips the wallet check. Do not apply a live stack that way.

London is the phone-plane region. AWS IoT Core has no Cape Town endpoint, so `terraform apply` in `af-south-1` stops on `lookup iot.af-south-1.amazonaws.com: no such host`. Do not use `us-east-1`. The Lagos Local Zone cannot hold this stack. Video upload to London is slower than Cape Town would have been, and it is the region where Cognito, S3, and IoT all exist.

Every Lambda uses `nodejs22.x`. The provider that produced `got nodejs24.x` does not list that runtime, and changing `versions.tf` does not replace a provider already downloaded under `.terraform`. Node.js 22 is supported on Lambda until 30 April 2027. Node.js 20 is already unsupported. After `terraform providers` shows `hashicorp/aws` 6.21 or newer, apply with `-var lambda_runtime=nodejs24.x`. The function code does not change.

`versions.tf` sets `sts_region = "us-east-1"`. Resources stay in `af-south-1`. Without that line, apply calls STS in Cape Town and returns `InvalidClientTokenId` even though `aws sts get-caller-identity` succeeds. On a copy that does not have the line yet, add `sts_region = "us-east-1"` inside `provider "aws"` and apply again.

```bash
terraform output android_build_config
```

Paste those lines over the matching `buildConfigField` lines in `android/app/build.gradle.kts`. `COGNITO_REGION` must be `eu-west-2`. Rebuild the app. Point the iOS app at the same pool, the same region, the same API, and the same desk origin before you ship it. The Terraform output is the Android file only.

Put the pool id and client id into `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` on Vercel, then redeploy. The desk verifies the phone's ID token against Cape Town.

Open the SES mailbox and click the verification link. Request SES production access several days before an election. A sandbox can mail only verified recipients, so volunteers do not get codes.

Leave Lambda out of a VPC. A NAT gateway is about $32 a month even when nobody visits. There is no provisioned concurrency. DynamoDB is on-demand. With no cameras and no viewers the request meters stay at zero.

## 5. Jurisdiction files

The phone asks CloudFront for `state_01.json` at the bucket root. PowerShell does not expand `$BUCKET` inside double quotes the way bash does. On Windows use:

```powershell
cd aws
$BUCKET = terraform output -raw media_bucket
aws s3 sync ..\public\jurisdictions "s3://$BUCKET/" --exclude "*" --include "state_*.json" --content-type application/json
aws s3 ls "s3://$BUCKET/state_"
```

On bash:

```bash
cd aws
BUCKET=$(terraform output -raw media_bucket)
aws s3 sync ../public/jurisdictions "s3://$BUCKET/" --exclude "*" --include "state_*.json" --content-type application/json
aws s3 ls "s3://$BUCKET/state_"
```

You should see `state_01.json` through `state_37.json` at the bucket root, not under a folder, and not as the literal name `%BUCKET%`.

## 6. Prove it before you take money

1. Sign in on the website yourself. Confirm you are the only row in `staff`, and that the privileges include `owner`.
2. Sign up on a phone. Confirm both codes. In Neon, that email has a `members` row and a `cognito_sub`.
3. Put less than one minute of naira in the wallet. The upload must stop, and `POST /presign` must return 402.
4. Raise the wallet. One minute writes a `ledger` debit, and `day_cogs.usd_micros` moves by the Cape Town cost.
5. A Paystack test top-up credits once. A replay does not.
6. A cash-out of that fresh top-up is refused.
7. Buy the cheapest membership on test keys only after the top-up test is clean. Confirm `members.plan` and `membership_until` about two years out.

## 7. What to set before election day

- SES is out of the sandbox.
- `desk_url` is the live origin. An empty value makes presign skip the wallet.
- The ceiling is the AWS loss you can fund. The default **$500** is about a thousand 720p camera-hours. It is a pilot, not a national election. Staff with `rates` change it. Staff cannot delete a clip.
- API Gateway stays at 2,000 requests per second, burst 5,000. Raise the account Lambda concurrency if thousands of phones upload at once.
- Turn Neon scale-to-zero off only for the voting window. Keep Vercel in Frankfurt. Confirm a phone upload never requests the Vercel domain for the bytes.
- **Hierarchy enforcement** stays off until election day. It is under Control, next to the national lock, and it needs the `locks` privilege. When it is on, the map sends a member only the people inside the area their membership covers. Points outside that area are not in the response. Staff still see the whole map.
- The website broadcast page always uses the polling-unit drill-down. Phones find the broadcast polling unit by GPS unless you turn GPS location off for that place.

### Membership

Onboarding is a two-year membership, not a one-time fee. Paying again replaces the level and adds two years to any time still left. Coverage is what the map will obey when hierarchy is on.

| Level | Price | Coverage |
| --- | ---: | --- |
| Basic Activation | ₦3,000 | The member's LGA |
| Next Level | ₦10,000 | The member's state |
| Elevated Unicorn | ₦25,000 | The member's geo-zone |
| People's Favorite | ₦50,000 | Their zone plus one other zone |
| Tier 1 | ₦100,000 | The whole country, and reseller codes |
| Tier 1 Citizens Extra | ₦500,000 | The whole country, priority support, and reseller codes |
| Presidential, PAs and Levels | ₦1,000,000 | The whole country, the highest priority support, and reseller codes |

Only the last three can issue reseller codes. Five active codes each. A code is 4 to 12 letters or numbers. The issuer cannot use their own code, and one person counts once.

The platform sets aside 25% of the list price. The issuer chooses how much of that 25 the buyer keeps, from 0 to 25. The rest is credited to the issuer's wallet when Paystack confirms the payment. At 10, the buyer pays 10% less and the issuer receives 15% of the list price. The platform's share of the list price, before Paystack's fee, is 75% in every split. Paystack's fee is charged on the amount the buyer actually pays, which is larger when the buyer keeps less of the 25%.

Staff with the `staff` privilege set the non-performing rule. The default is 3 different people in 30 days. A code younger than the window is not judged. A code older than the window that missed the number can be suspended, one at a time or all at once. Suspend stops the discount. Restore turns it back on.

### How long a clip is kept

`videos.retain_until` is the source of truth. A new clip is kept 30 days. The uploader, or a person who has watched it, can move that date to 90, 180, or 365 days from the recording. The charge is the keep-longer multiplier times the original upload cost. The multiplier defaults to **3** and is changed on Control by someone with `rates`. A later date is charged again. A date that is already covered is refused and is not charged. Staff cannot delete a clip before `retain_until`.

Extending writes `video_retentions` and sets `retain_until`. In Cape Town the bytes must be copied to `held/{videoId}/` and the object-lock retain-until set to the same timestamp before day 30, or the `segments/` lifecycle deletes them. `held/` expires after 366 days. That lifecycle is the ceiling, not a second authority.

### Groups

Creating a user group is ₦3,000. Joining one, with the secret word, is ₦500. A name already in use is refused.

Only the creator can send a group broadcast. A text is **₦50**. A video is stored once. The creator pays the upload from the picture that actually arrived, then a purse of at least **₦100**. Each minute a member watches draws the viewing rate out of the purse. When the purse is empty, playback stops. Unwatched purse can be taken back.

Any member can write on the text board. Text only, no video, no notice to the group. The charge is **₦5**.

## Tear down

Object lock refuses a delete until the retain-until date. A clip that was extended cannot be removed early by emptying the bucket.

```bash
aws s3 rm "s3://$BUCKET" --recursive
terraform destroy \
  -var aws_region=eu-west-2 \
  -var ses_from_email=relay@yourdomain.org \
  -var desk_url=https://<desk-origin> \
  -var cognito_sync_secret=the-long-random-string
```

Delete the Vercel project and the Neon project only after you have exported anything you still need. Destroying AWS does not delete the desk database.

# Returns

Planning figures, not a forecast. About **176,846** polling units (INEC, 2023). A camera-day is **10 hours**. The rate is **₦1,600 per dollar**. Paystack is about **1.5% plus ₦100**. Confirm the cap in the dashboard. Membership fees and reseller credits are not in the per-minute tables below.

## What the software charges now

The card is the Cape Town review. One minute is stored in millionths of a dollar. The multiplier defaults to **3**, so the user pays about three times AWS.

| Quality | AWS cost of one minute | User pays per minute | Per 10 hours |
| --- | ---: | ---: | ---: |
| 480p upload | $0.000325 | about ₦1.56 | about ₦940 |
| 540p upload | $0.000427 | about ₦2.05 | about ₦1,230 |
| 720p upload | $0.000588 | about ₦2.82 | about ₦1,690 |
| 1080p upload | $0.001095 | about ₦5.26 | about ₦3,150 |
| 480p viewing | $0.000578 | about ₦2.77 | about ₦1,660 |
| 540p viewing | $0.001089 | about ₦5.23 | about ₦3,140 |
| 720p viewing | $0.001650 | about ₦7.92 | about ₦4,750 |
| 1080p viewing | $0.003710 | about ₦17.81 | about ₦10,700 |

Upload cost is S3 at about $0.027 per GB for 30 days, plus a PUT every 2 seconds. Viewing is CloudFront to Africa at $0.11 per GB. A 720p viewer for 10 hours costs AWS about **$1** and the user about **₦4,750**.

Gross margin on that card is about **65% after AWS and Paystack**. It is not the profit. These are outside it:

| Left out | What it does to the result |
|---|---|
| Neon | About $1 in a quiet month, about $20 if you leave a small size awake, tens of dollars on election day |
| Vercel Pro | About $20 every month the desk stays on the plan, whether or not anyone films |
| SES | Sandbox is free and useless. Production is cents per code, until a national sign-up |
| Cash-out | Paystack's transfer fee comes off the withdrawal, not off the per-minute price |
| Membership | Separate from the per-minute card. After the 25% reseller set-aside, 75% of the list price remains before Paystack's fee on the amount the buyer paid |
| Tax | Not in the 65% |
| Adverts and generator power | Not in the 65% |

One 720p camera plus five viewers for 10 hours leaves about **$11** after AWS and Paystack. Neon plus Vercel for that month is about **$40** if both stay awake, so a single unit does not cover the desk. About fifty such units do. The per-minute margin stays about 65% as long as the video never touches Vercel.

## Group messages

Only the creator of a user group can send a broadcast. Members are not charged to read or watch a broadcast. The text board is separate: any member pays **₦5** to post, and nobody is notified.

A broadcast text is **₦50**. The AWS cost of one row is a fraction of a kobo. The ₦50 is a tariff, not a cloud bill. That ₦50 also pays for a notice to every member.

One thousand board posts are ₦5,000 of revenue and well under ₦1 of storage.

A video is stored **once**. It is not uploaded again for each member. The creator pays two things:

1. The upload, at the same Cape Town rate as a camera, from the picture that actually arrived. A claimed 480p that is really 1080p is billed as 1080p.
2. A purse, at least **₦100**, taken from the wallet up front. Each minute a member watches draws the viewing rate for that quality out of the purse. At 720p that is about **₦7.92 a minute per watcher**. Twenty members watching one minute costs about **₦158** of purse, plus about **₦2.82** to upload that minute. The platform keeps about 65% of those video charges after AWS. When the purse is empty, playback stops. The creator can take back whatever was not watched.

Do not send the bytes through Vercel. The website holds a short message, capped at 40 MB, so a group note can be tested. A live group video belongs as one object in the Cape Town bucket, prefix `groups/`, with no 30-day lock. CloudFront still bills every watcher. The purse is what pays that bill.

The old card charged ₦1,280 a minute to film 720p. That is no longer the default. Do not put it back unless a pilot shows people still pay.

## One polling unit

720p, 10 hours, every minute paid. "Left" is after AWS and about 1.5% Paystack. It is not after Neon, Vercel, SES, membership, power, or tax.

| Cameras at the unit | Who pays | Charged | AWS invoice | Left |
| --- | --- | ---: | ---: | ---: |
| 1 | Uploader only | about $1.06 | $0.35 | about $0.70 |
| 1 | Uploader + 5 viewers | about $16 | $5 | about $11 |
| 1 | Uploader + 20 viewers | about $61 | $20 | about $40 |
| 10 | 10 uploaders, no viewers | about $11 | $3.50 | about $7 |
| 20 | 20 uploaders, no viewers | about $21 | $7 | about $14 |

Twenty cameras on one unit still share one audience. Extra cameras earn nothing unless those people are paying to film.

## A pilot, a state, the country

One 720p camera per unit, uploaders pay, nobody watching.

| Scale | Polling units | Charged if every unit pays | AWS invoice |
| --- | ---: | ---: | ---: |
| One unit | 1 | about $1 | $0.35 |
| Pilot | 50 | about $53 | $18 |
| Small state | 1,000 | about $1,060 | $350 |
| National | 176,846 | about $187,000 | about $62,000 |

Viewers add about **$1 per viewer per camera per day** at 720p. Fifty viewers on each of 1,000 cameras is about **$50,000** of egress. That is the bill that matters. Storage is not.

National storage of one 720p day at every unit is about 1.6 million GB. At Cape Town's $0.027 per GB that is about **$43,000** if you keep the month. The 30-day lock is why. Do not lock a rehearsal. A paid extension moves that clip to `held/` and can keep it up to a year. Price that storage again before you promise the year.

## Before the first paid unit

1. Apply in `af-south-1` and confirm the phone region matches. `COGNITO_REGION` on the desk and `DESK_URL` on the phone are the same pair.
2. Run 50 units, one camera, two hours, five test viewers. Compare the CloudFront gigabytes with `day_cogs`.
3. Leave the multiplier at 3 unless the pilot shows people still pay more.
4. Set the ceiling to the loss you can fund. $500 is a pilot, not election day.
5. Confirm Vite is 8.4.4 or newer before anyone else installs the desk.
6. Confirm the build log says the migrations were applied, not skipped.
7. Confirm you are the owner before the address is public.
8. Turn Neon scale-to-zero off only for the voting window. Keep Vercel in Frankfurt. Confirm a phone upload never requests the Vercel domain for the bytes.

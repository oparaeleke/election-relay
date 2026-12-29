# Election Relay — deploy from GitHub

Edition: London. Phone plane region is `eu-west-2` only. If the apply commands in this file still say `af-south-1`, close it and download again. This copy does not apply in Cape Town.

This is the same production system as [SETUP.md](SETUP.md). The prices, the membership table, the reseller split, and the return figures stay in that file. This file is only the path where the code lives on GitHub and a push is what ships the desk.

Do the desk first, then AWS, then point AWS at the desk. If you reverse that, phones can be given upload URLs with no wallet check.

## What a push does

| Push or click | What runs | What it must not do |
| --- | --- | --- |
| Push to `main` | Vercel builds the desk and applies `migrations/*.sql` to Neon | It does not apply Terraform and it does not ship the phone apps |
| Pull request | Nothing, until you deliberately turn previews on | A preview must not use the production database |
| GitHub Action "phone plane", started by you and approved | Terraform in `eu-west-2` (London) | It does not run on an ordinary push |

Video bytes never sit on GitHub or on Vercel. Phones upload to S3 in London (`eu-west-2`). Viewers watch through CloudFront. AWS IoT Core has no Cape Town endpoint, so the phone plane cannot be applied in `af-south-1`.

## 1. The repository

Create a **private** repository on GitHub. The account that owns it should be the company account, not a personal login you might lose.

Commit from a clean tree. The `.gitignore` in this project keeps out `node_modules/`, `.env`, `.vercel/`, and Terraform state. Check the first commit before you push:

- No `.env` file.
- No `aws/*.tfstate`.
- No `node_modules/`.
- `migrations/` is present. Without those files the build has nothing to apply.
- `vercel.json` and `vite.config.ts` are present. The Vite config already sets Nitro's Vercel preset. Do not remove it.

```bash
git init
git add .
git status
git commit -m "Initial desk and phone plane"
git branch -M main
git remote add origin git@github.com:<org>/election-relay.git
git push -u origin main
```

If `git status` lists a secret or a state file, stop and fix `.gitignore` before the push. GitHub keeps a deleted secret in history. Rotating it later is the only fix.

Protect `main` after the first deploy: require a pull request, and do not force-push. A force-push does not roll the database back. Migrations already applied stay applied.

## 2. Neon, then Vercel connected to GitHub

Create the Neon project in Europe before you import the repo. Neon has no Cape Town and it does not need to be in London. Use `aws-eu-central-1` (Frankfurt) if it is offered, next to the Vercel functions. Copy the **pooled** connection string. The host contains `-pooler`. Add `?sslmode=require` if it is missing.

Use the Launch plan. Storage is about $0.35 per GB-month and compute is $0.106 per CU-hour, scaling to zero after 5 minutes. A quiet month is about $1. The free plan stops at 100 CU-hours. Do not use it on election day.

In Vercel: Add New, Project, Import Git Repository, and choose this repo.

- Production branch: `main`.
- Framework preset: leave Vercel's detection. If it asks you to pick one and none fits, choose Other.
- Build command: `npm run build`. Do not add a second migrate step. The build already runs `db:migrate`.
- Install command: leave the one in `vercel.json` (`npm install --omit=dev`). Vite and Nitro are production dependencies, so the build still has them.
- Output directory: **leave it empty**. Nitro writes the Vercel build output itself. Setting `dist` here breaks the deploy.
- Function region: **Frankfurt** (`fra1`), in Project, Settings, Functions. `vercel.json` does not set the region. Leave the functions in Frankfurt, next to Neon. Do not pin them to London or Cape Town. The desk answers wallet checks. It does not hold video.

Set the environment variables **before** you click Deploy, and set them on **Production** only. Do not copy them onto Preview.

```text
DATABASE_URL=postgresql://...-pooler.../neondb?sslmode=require
BETTER_AUTH_SECRET=a-long-random-string
PAYSTACK_SECRET_KEY=sk_test_...
COGNITO_SYNC_SECRET=a-different-long-random-string
COGNITO_REGION=eu-west-2
COGNITO_USER_POOL_ID=
COGNITO_CLIENT_ID=
```

Leave `BETTER_AUTH_URL` empty for this first deploy. You do not know the public origin until Vercel finishes. `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` stay empty until the phone plane exists.

`DATABASE_URL` must be available to the **build**, not only to the running function. Vercel does that when the variable is set on the environment you are deploying. The build log must contain a line from `[migrate]`, either `applied` or `up to date`. If it says `DATABASE_URL not set — skipping`, the deploy did not touch Neon. Fix the variable and use Deployments, Redeploy. Neon does not apply these files on the first page view.

An empty `DATABASE_URL` is worse than a failed build. The desk then uses a private file database that AWS cannot see.

Do not set `VITE_AUTH_ENABLED=false` on a public project. That flag turns the visitor into the local staff user.

### The address and the auth secret

When the first deployment is Ready, the origin is either `https://<project>.vercel.app` or your custom domain. Attach the domain in Vercel and wait until the certificate is valid. Then set, on Production only:

```text
BETTER_AUTH_URL=https://<that-origin>
```

No trailing slash. Redeploy. Changing an environment variable does nothing until a new deployment runs. You do not need an empty commit. Redeploy from the Vercel deployment list.

`BETTER_AUTH_SECRET` must stay the same for the life of the site. If you change it, every signed-in person is signed out. Do not put either secret in the GitHub repository.

### Previews

Leave Preview deployments off until you want them. If you turn them on, do not give Preview the production `DATABASE_URL` or the production Paystack secret. A pull-request build runs `db:migrate` against whatever database that environment has. A preview that shares production will migrate production, and the first person who opens that preview while `staff` is empty becomes the owner.

A separate Neon branch is the only safe preview database. Give that branch its own `DATABASE_URL`. Leave `BETTER_AUTH_URL` unset on Preview so sign-in uses the preview host rather than the production origin.

### Who is staff

The website sign-in is Better Auth. Google and X are the public buttons. Phones use Cognito, not this login.

The `staff` table starts empty. The first signed-in person who opens the desk becomes the owner. Open the production URL yourself and sign in before you send the address to anyone. Then invite the others from Control. The invite becomes real the next time that email opens the desk.

Privileges are `rates`, `locks`, `notify`, `staff`, `disputes`, and `owner`. `owner` includes the rest. The detail is in [SETUP.md](SETUP.md).

## 3. Paystack

The webhook is on the desk, not on GitHub.

1. URL: `https://<desk-origin>/api/paystack`
2. Events: `charge.success`, plus transfer success and transfer failure.
3. Keep the test secret until a test top-up lands in `ledger` with reason `topup` and a second delivery of the same event does not credit it again.

A fresh top-up cannot be cashed out for 2 days. A reseller credit is marked cleared when the membership payment succeeds, because that money is already collected, and it can be withdrawn without waiting.

When you switch to live keys, change `PAYSTACK_SECRET_KEY` on Vercel Production and redeploy. Update the webhook in the Paystack live dashboard to the same path. Test keys and live keys are different dashboards. A webhook saved only on the test dashboard does not fire for live charges.

## 4. The phone plane, started from GitHub

Terraform state is not in Git. There is no remote backend in `aws/versions.tf` yet. An Action that applies with empty local state will try to create a second copy of the stack. Do not add that Action until the state has a home.

### First apply, from your machine

Clone the repo and apply once, so you can see the errors yourself.

```bash
git clone git@github.com:<org>/election-relay.git
cd election-relay/aws
terraform init
terraform apply \
  -var aws_region=eu-west-2 \
  -var ses_from_email=relay@yourdomain.org \
  -var desk_url=https://<desk-origin> \
  -var cognito_sync_secret=the-same-value-as-on-vercel
```

`desk_url` has no trailing slash. If it is empty, presign skips the wallet check. Do not apply a live stack that way.

London is the phone-plane region. AWS IoT Core is not sold in Cape Town, so `iot.af-south-1.amazonaws.com` does not resolve and apply cannot finish there. Do not use `us-east-1`. The Lagos Local Zone cannot hold this stack. Point the phones at `eu-west-2`.

Every Lambda uses `nodejs22.x`. Provider 5.x rejects `nodejs24.x` with `expected runtime to be one of [... nodejs22.x], got nodejs24.x`. Node.js 22 is supported on Lambda until 30 April 2027. When `terraform providers` shows `hashicorp/aws` 6.21 or newer, apply with `-var lambda_runtime=nodejs24.x`. Node.js 20 ended support on 30 April 2026.

Then:

```bash
terraform output android_build_config
```

Paste those lines over the matching `buildConfigField` lines in `android/app/build.gradle.kts`, commit, and push. That push redeploys the desk only. It does not rebuild the phone. You still compile and ship the Android and iOS binaries yourself. Point iOS at the same pool, region, API, and desk origin. The Terraform output is the Android file only.

Put the pool id and client id into `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` on Vercel Production, and redeploy. The desk cannot check a phone token until both are set.

Open the SES mailbox and click the verification link. Request SES production access several days before an election. A sandbox can mail only verified recipients.

Leave Lambda out of a VPC. A NAT gateway is about $32 a month even when nobody visits.

### Move the state, then GitHub may apply

The first apply already created two things. Do not create them again.

| Already created by `terraform apply` in `aws/` | Name |
| --- | --- |
| Media bucket (video, playlists, jurisdiction files) | `election-relay-<account id>` |
| Device table | `election-relay-devices` |

GitHub cannot apply until state lives in a **second** bucket and a **second** table. Those two are not in the first Terraform. The media bucket has object lock and a lifecycle that deletes segments. Never store Terraform state in it.

Create the second pair in London. From the repo root, in the same Command Prompt where `aws sts get-caller-identity` prints your Arn:

```bat
cd aws\bootstrap
terraform init
terraform apply
terraform output backend_block
```

`apply` asks you to type `yes`. It creates:

- a private S3 bucket `election-relay-tfstate-<account id>` in `eu-west-2`, versioning on, AES256, all public access blocked
- a DynamoDB table `election-relay-tflock` in `eu-west-2`, on-demand, partition key `LockID` (string)

Copy the `backend_block` output into `aws/versions.tf`, inside the `terraform { }` block, under `required_providers`. It looks like this, with your account id in the bucket name:

```hcl
backend "s3" {
  bucket         = "election-relay-tfstate-123456789012"
  key            = "phone-plane/terraform.tfstate"
  region         = "eu-west-2"
  dynamodb_table = "election-relay-tflock"
  encrypt        = true
}
```

If `terraform` in `aws\bootstrap` is inconvenient, the same two resources from Command Prompt are:

```bat
for /f %i in ('aws sts get-caller-identity --query Account --output text') do set ACCOUNT=%i
set STATE_BUCKET=election-relay-tfstate-%ACCOUNT%
aws s3api create-bucket --bucket %STATE_BUCKET% --region eu-west-2 --create-bucket-configuration LocationConstraint=eu-west-2
aws s3api put-public-access-block --bucket %STATE_BUCKET% --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-versioning --bucket %STATE_BUCKET% --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket %STATE_BUCKET% --server-side-encryption-configuration "{\"Rules\":[{\"ApplyServerSideEncryptionByDefault\":{\"SSEAlgorithm\":\"AES256\"}}]}"
aws dynamodb create-table --table-name election-relay-tflock --attribute-definitions AttributeName=LockID,AttributeType=S --key-schema AttributeName=LockID,KeyType=HASH --billing-mode PAY_PER_REQUEST --region eu-west-2
echo %STATE_BUCKET%
```

Use that echoed bucket name in the backend block. `LocationConstraint` is required in London. Leave it out only for `us-east-1`, which this stack does not use.

From the machine that already applied the phone plane, migrate once:

```bat
cd ..
terraform init -migrate-state
```

If you are still inside `aws\bootstrap`, that `cd ..` returns you to `aws\`. Type `yes` when Terraform offers to copy the local state into the new bucket. After that, `aws\terraform.tfstate` is a leftover. Do not commit it. Later applies must use the S3 copy, or they will diverge.

`aws\bootstrap\terraform.tfstate` is also local and must not be committed. It only records the state bucket and the lock table. Leave that directory alone after the one apply.

Create a GitHub Environment named `production` on the repository. Require a reviewer. Store these as Environment secrets, not as repository variables:

- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `DESK_URL` which is `https://<desk-origin>` with no trailing slash
- `COGNITO_SYNC_SECRET` the same value as on Vercel
- `SES_FROM_EMAIL`

The AWS key needs rights to apply this stack and nothing else. Prefer a role assumed with GitHub's OIDC provider over a long-lived key, and delete the key when the role works. The trust is `token.actions.githubusercontent.com`, limited to `repo:<org>/election-relay:environment:production`.

Add `.github/workflows/phone-plane.yml`:

```yaml
name: phone-plane
on:
  workflow_dispatch:
    inputs:
      action:
        description: plan only, unless you mean to change London
        type: choice
        options:
          - plan
          - apply
jobs:
  terraform:
    runs-on: ubuntu-latest
    environment: production
    defaults:
      run:
        working-directory: aws
    steps:
      - uses: actions/checkout@v4
      - uses: hashicorp/setup-terraform@v3
        with:
          terraform_version: "1.9.8"
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          aws-access-key-id: ${{ secrets.AWS_ACCESS_KEY_ID }}
          aws-secret-access-key: ${{ secrets.AWS_SECRET_ACCESS_KEY }}
          aws-region: eu-west-2
      - run: terraform init
      - run: |
          terraform plan -input=false \
            -var aws_region=eu-west-2 \
            -var ses_from_email=${{ secrets.SES_FROM_EMAIL }} \
            -var desk_url=${{ secrets.DESK_URL }} \
            -var cognito_sync_secret=${{ secrets.COGNITO_SYNC_SECRET }}
      - if: inputs.action == 'apply'
        run: |
          terraform apply -input=false -auto-approve \
            -var aws_region=eu-west-2 \
            -var ses_from_email=${{ secrets.SES_FROM_EMAIL }} \
            -var desk_url=${{ secrets.DESK_URL }} \
            -var cognito_sync_secret=${{ secrets.COGNITO_SYNC_SECRET }}
```

Run it from Actions, phone-plane, Run workflow. Choose `plan` the first time and read the plan. Choose `apply` only when the plan is the change you expect. The environment reviewer is the gate. A push to `main` does not start this workflow. The workflow reads state from the London bucket. It does not create that bucket.

Jurisdiction files for the phones are a separate upload into the **media** bucket, not the state bucket. The first apply already puts a one-unit `state_01.json` at the bucket root from `aws/assets`. The phone then requests `https://<cloudfront>/state_01.json` through `state_37.json`. Those full files are not in `public/jurisdictions` (that folder is the desk drill-down). Put `state_01.json` through `state_37.json` in `aws\jurisdictions` and, in Command Prompt:

```bat
cd aws
for /f %i in ('terraform output -raw media_bucket') do set BUCKET=%i
aws s3 sync .\jurisdictions "s3://%BUCKET%/" --exclude "*" --include "state_*.json" --content-type application/json --region eu-west-2
aws s3 ls "s3://%BUCKET%/state_" --region eu-west-2
```

`%BUCKET%` must already be set. If the URL still contains the characters `%BUCKET%`, the `for` line did not run. You should see `state_01.json` through `state_37.json` at the bucket root, not inside a folder. The command is also in [SETUP.md](SETUP.md).

## 5. Prove it after the GitHub deploy

1. The Vercel build log applied migrations or said they were up to date.
2. You are the only row in `staff`, and the privileges include `owner`.
3. A phone sign-up writes `members.cognito_sub` in Neon.
4. A wallet with less than one minute of naira is refused by `POST /presign` with 402.
5. A Paystack test top-up credits once. A replay does not. A cash-out of that fresh top-up is refused.
6. The phone's `DESK_URL` is the same origin as `BETTER_AUTH_URL` and as Terraform's `desk_url`.

## 6. What you still do by hand on election day

GitHub does not flip these. They are rows in Neon, edited on Control.

- Hierarchy enforcement stays off until election day. When it is on, a member's map shows only the area their two-year membership covers. Staff still see the whole map.
- The daily ceiling stays at the loss you can fund. The default $500 is a pilot.
- SES must already be out of the sandbox.
- Neon scale-to-zero stays on in a quiet month and comes off only for the voting window.

Membership levels, the 0–25 reseller split, the 30-day hold, and the paid extension to a year behave as [SETUP.md](SETUP.md) describes. Deploying from GitHub does not change them.

## Tear down

Destroy from the same place that holds the state. If the state is in S3, run the phone-plane workflow only after you have changed it to `terraform destroy`, or run destroy on a machine that has just done `terraform init`. Do not delete the state bucket first.

Object lock refuses a delete until the retain-until date. Destroying the AWS stack does not delete Neon or the Vercel project. Delete those only after you have exported what you still need.

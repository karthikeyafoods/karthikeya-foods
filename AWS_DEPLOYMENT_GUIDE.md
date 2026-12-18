# AWS deployment guide

Status: **prepared, not deployed.** No AWS resource has been created, nothing has been bought and no DNS record has been changed. Every step below needs the owner's approval and is done by the owner (or with the owner watching) in the AWS and GoDaddy consoles.

The application is one Docker image (`Dockerfile`) plus a PostgreSQL database. It already runs on Railway (see `docs/environments.md`); AWS is the preferred long-term host.

## 1. Two ways to run it

| | A. Lightsail (recommended for launch) | B. App Runner + RDS (growth) |
|---|---|---|
| Web server | Lightsail Linux instance running the Docker image | App Runner service running the image from ECR |
| Database | Lightsail managed PostgreSQL | RDS for PostgreSQL (db.t4g.micro or small), private |
| Deploys | SSH: pull the new image and restart (section 6) | `.github/workflows/deploy-aws.yml` (manual, with approval) |
| Scaling | Resize the instance by hand | Automatic, per request |
| Effort | Lowest | More pieces (VPC, connector, IAM) |
| Price certainty | Fixed monthly bundles | Usage based; one cost (NAT) not confirmed, see section 8 |

Both use the same image, migrations, health check and backups. Start with A; move to B when traffic or the team needs it. Migrations are additive, so moving later is a database copy (`npm run db:backup` / `db:restore`), not a rewrite.

## 2. Region

Asia Pacific (Mumbai), `ap-south-1`: closest to customers and stores in Andhra Pradesh and Telangana.

## 3. Database and TLS

- Keep the database **private**: no public access in option B; in option A, allow only the Lightsail instance.
- Turn on encryption at rest where the plan offers it (Lightsail's standard database plan does not include encryption; check the plan before choosing).
- The app verifies the database certificate when `DATABASE_CA_FILE` is set:
  - Build the image with `--build-arg DB_CA_BUNDLE_URL=https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem` (the deploy workflow does this).
  - Set `DATABASE_CA_FILE=/app/certs/db-ca.pem`.
  - Do **not** put `sslmode=` in `DATABASE_URL` at the same time; the app refuses that combination because it would weaken verification.
  - The same rule applies to the migration runner and to `pg_dump`/`pg_restore` (`PGSSLMODE=verify-full`).
- Backups: automated daily backups with 7+ days of point-in-time restore, plus a monthly `npm run db:backup` copy kept in a separate S3 bucket (or off AWS) and a monthly `npm run db:drill`.

## 4. Settings and secrets

Set these per environment. Secrets go in **AWS Secrets Manager** (option B, referenced from App Runner) or in the instance's protected environment file (option A, readable only by root). Never commit them and never paste them into chat or tickets.

| Name | Secret? | Notes |
|---|---|---|
| `APP_ENV` | no | `staging` or `production` |
| `SITE_URL` | no | `https://karthikeyafoods.com` (production) |
| `DATABASE_URL` | yes | `postgres://user:password@host:5432/db` |
| `DATABASE_CA_FILE` | no | `/app/certs/db-ca.pem` |
| `AUTH_SECRET` | yes | 32+ random characters, different per environment |
| `CRON_SECRET` | yes | 24+ random characters |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | yes | Live keys only in production |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | key yes | Email sender on karthikeyafoods.com once the domain is verified |
| `STAFF_MFA` | no | Leave unset (on) in staging and production |
| `APP_RELEASE` | no | Set by the deploy (commit SHA) so `/api/health` shows the release |
| `NEXT_PUBLIC_MEDIA_BASE_URL` | no | Build argument; where product photos are served |

## 5. Product photos (S3)

1. Create a private S3 bucket in `ap-south-1`, e.g. `karthikeyafoods-media`, with Block Public Access on.
2. Put a CloudFront distribution in front of it, with origin access control, so only CloudFront can read the bucket.
3. Upload photos under `products/…`. In Staff → Products, enter the key (`products/palli-karam-100.jpg`) or a full `https://` address.
4. Build with `NEXT_PUBLIC_MEDIA_BASE_URL=https://<distribution>.cloudfront.net` (or `https://media.karthikeyafoods.com`; see section 7).

Until then, photos can be files under `/public` or any `https://` address.

## 6. Deploying

### Option A: Lightsail

1. Create the instance (Ubuntu LTS, Mumbai) and the managed PostgreSQL database in the same region. Attach a static IP to the instance.
2. Install Docker, copy the environment file to `/etc/karthikeya-foods.env` (mode 600) and log in to ECR (or build on the instance from a checked-out release tag).
3. Run: `docker run -d --name kf --restart unless-stopped --env-file /etc/karthikeya-foods.env -p 127.0.0.1:3000:3000 <image>:<tag>`. The container applies migrations on start (one at a time, with a lock).
4. Put Caddy or nginx in front for HTTPS on ports 80 and 443 (Caddy obtains the certificate automatically once DNS points at the static IP).
5. Check: `curl -fsS https://karthikeyafoods.com/api/health`.

**Rollback:** `docker rm -f kf` and start the previous tag. Migrations are additive, so older code runs on the newer database.

### Option B: App Runner

One-time setup by the owner:

1. An ECR repository `karthikeya-foods`.
2. RDS PostgreSQL in private subnets, plus an App Runner VPC connector to reach it. With a VPC connector, outbound traffic (Razorpay, Resend) leaves through the VPC, so it needs a NAT gateway: see the cost note in section 8.
3. An App Runner service per environment, running image `karthikeya-foods:staging` or `:production`, port 3000, health check path `/api/health`, auto-deploy **off**, secrets from Secrets Manager.
4. An IAM role for GitHub OIDC that may push to ECR and call `apprunner:StartDeployment` and `apprunner:DescribeService` on these services only.
5. In GitHub: environments `staging` and `production` (with required reviewers on production), and the variables `AWS_REGION`, `AWS_DEPLOY_ROLE_ARN`, `ECR_REPOSITORY`, `APPRUNNER_SERVICE_ARN` and optionally `MEDIA_BASE_URL`.

Each release: Actions → **Deploy to AWS** → choose the environment → Run. The workflow builds and pushes this commit, moves the environment tag, starts a deployment, waits, and checks `/api/health`. It never runs on its own.

**Rollback:** run the workflow again with `image_tag` set to the previous commit SHA.

## 7. Domain: GoDaddy DNS

Keep the domain registered at GoDaddy; only DNS records change. Lower the TTL to 600 seconds a day before switching. Write down the existing records first, especially email (MX, SPF, DKIM): **do not delete them.**

| Record | Name | Value | For |
|---|---|---|---|
| A | `@` | Lightsail static IP | Option A, root domain |
| CNAME | `www` | `karthikeyafoods.com` | Option A |
| CNAME | `www` | App Runner default domain | Option B. App Runner also gives 2–3 CNAME records to prove ownership; add them as given |
| Forwarding | `@` → `https://www.karthikeyafoods.com` | GoDaddy domain forwarding | Option B. GoDaddy cannot CNAME the root domain, so forward the root to `www` |
| CNAME | `staging` | staging host | Staging |
| CNAME | `media` | CloudFront domain | Optional photo domain. Needs an ACM certificate in us-east-1 for CloudFront |
| TXT / CNAME | as Resend shows | Resend values | Email sending (SPF/DKIM) |

After DNS has switched, set `SITE_URL` to the final address and check sign-in, checkout (test mode first) and email.

## 8. Monthly cost estimate (USD, Mumbai)

These are **list prices read from AWS's official Price List files and pricing pages on 2026-12-18**. AWS changes prices; check the [AWS Pricing Calculator](https://calculator.aws/) before deciding. Amounts exclude GST: AWS accounts in India are billed in rupees with GST, so check the invoice terms. Nothing is free unless stated, and free-tier allowances are not assumed.

**Assumptions:** one production environment; a modest launch (a few hundred orders a month); about 5 GB of database; 2 GB of logs a month; 5 GB of photos; staging switched off when not in use.

### Confirmed prices used

| Item | Price | Source |
|---|---|---|
| App Runner active vCPU | $0.068096 per vCPU-hour | Price List AWSAppRunner ap-south-1 |
| App Runner memory (active or provisioned) | $0.007448 per GB-hour | same |
| Lightsail Linux instance | $5 (0.5 GB), $7 (1 GB), $12 (2 GB) a month, IPv4 included | aws.amazon.com/lightsail/pricing |
| Lightsail managed PostgreSQL | $15 a month standard (1 GB, 40 GB); $30 high availability | same |
| Public IPv4 address | $0.005 per hour | aws.amazon.com/vpc/pricing |
| Application Load Balancer | $0.0239 per hour + $0.008 per LCU-hour | Price List AWSELB ap-south-1 |
| Secrets Manager | $0.40 per secret a month; $0.05 per 10,000 calls | Price List AWSSecretsManager ap-south-1 |
| ECR storage | $0.10 per GB-month | Price List AmazonECR ap-south-1 |
| CloudWatch Logs ingestion | $0.67 per GB (Mumbai Price List entry; confirm the log type) | Price List AmazonCloudWatch ap-south-1 |
| Data transfer out | first 100 GB a month free across AWS | aws.amazon.com/ec2/pricing/on-demand |

### Not confirmed (look up before deciding)

RDS PostgreSQL instance hours, RDS storage and backup storage, S3 Standard storage, CloudFront, NAT gateway, Fargate, EventBridge Scheduler in Mumbai, and data transfer beyond 100 GB. These were not readable from official pages in this session, so they are **not** estimated here.

### Option A: Lightsail

| Item | Monthly |
|---|---|
| Instance, 2 GB ($12 bundle; 1 GB is too small for a Next.js build plus runtime headroom) | $12.00 |
| Managed PostgreSQL, standard | $15.00 |
| S3 + CloudFront for photos | not confirmed (small at 5 GB) |
| **Total known** | **about $27 + photo storage** |

### Option B: App Runner + RDS

| Item | Monthly |
|---|---|
| App Runner 0.5 vCPU / 1 GB: memory 1 GB × 730 h × $0.007448 | $5.44 |
| App Runner vCPU active about 8 h a day: 0.5 × 240 h × $0.068096 | $8.17 |
| Secrets Manager, about 8 secrets | $3.20 |
| ECR, about 3 GB of images | $0.30 |
| CloudWatch Logs, 2 GB | $1.34 |
| RDS db.t4g.micro + 20 GB storage + backups | not confirmed |
| NAT gateway (needed for outbound calls with a VPC connector) + its public IPv4 ($3.65) | NAT not confirmed; often the largest single item for a small site |
| **Total known** | **about $18 + RDS + NAT** |

Staging doubles the per-environment items unless it is paused. App Runner can pause a service, which stops its charges while paused.

**Recommendation:** launch on option A. It has fixed prices, the fewest moving parts and no NAT charge. Revisit option B when traffic is steady or several staff need zero-downtime deploys.

## 9. Scheduler and monitoring

- **Scheduler:** background jobs (emails, expiring holds, payment checks) run when `/api/cron/tick` is called with `Authorization: Bearer $CRON_SECRET`, every minute.
  - Option A: a cron entry on the instance: `* * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://karthikeyafoods.com/api/cron/tick`.
  - Option B: EventBridge Scheduler with an API destination (price not confirmed, above), or keep the free external scheduler from `docs/environments.md`.
- **Health:** `/api/health` returns 503 when the database is unreachable or behind. With the cron secret it also lists stuck jobs and reconciliation problems; signed-in staff see the same under Staff → Settings.
- **Alerts:** an uptime check on `/api/health` (free tools are in `docs/environments.md`) plus an AWS Budgets alert at the monthly amount the owner chooses.

## 10. Before the first production deploy

Work through `PRODUCTION_READINESS_CHECKLIST.md`. In particular: owner approval, live payment keys, the verified email domain, a successful restore drill against the new database, and DNS changes made during a quiet hour with the old host still running until the new one is healthy.

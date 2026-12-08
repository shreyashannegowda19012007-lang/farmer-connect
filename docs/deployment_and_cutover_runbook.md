# Farmer Connect — Staging Deployment & Vendor Cutover Runbook

This runbook governs AWS Mumbai (`ap-south-1`) infrastructure provisioning, GitHub Actions staging deployments, ordered sandbox-to-live vendor cutover, mobile store builds, and Day-0 launch verification for **Farmer Connect**.

---

## 1. Pre-Flight Accounts & GitHub Environment Setup

Before running Terraform or `deploy-staging.yml`, confirm the following prerequisites:

1. **AWS Account (`ap-south-1` Mumbai)**:
   - IAM OIDC identity provider configured for GitHub Actions (`id-token: write`) assuming `AWS_DEPLOY_ROLE_ARN` with permissions for ECR push, ECS task definition registration, `ecs:RunTask`, `ecs:DescribeTasks`, `ecs:UpdateService`, and `ecs:DescribeServices`.
   - **AWS ACM Certificate** issued in `ap-south-1` for your API domain (e.g., `staging-api.farmerconnect.in` / `api.farmerconnect.in`).
2. **GitHub Repository (`staging` Environment)**:
   - **Secrets**:
     - `AWS_DEPLOY_ROLE_ARN` — IAM role ARN assumed by `.github/workflows/deploy-staging.yml`.
     - `STAGING_PRIVATE_SUBNETS` — Comma-separated private subnet IDs from `module.vpc.private_subnet_ids` (used by the one-off Fargate migration task).
     - `STAGING_ECS_SG` — Security group ID from `module.vpc.ecs_sg_id`.
   - **Variables**:
     - `STAGING_API_HOST` (optional but recommended) — Hostname (without `https://`, e.g., `staging-api.farmerconnect.in`) used by `deploy-staging.yml` to verify `GET /api/health/ready` after rollout.
3. **Domain & DNS**: Route 53 (or external DNS) CNAME/ALIAS pointing your API domain to the ALB DNS output (`alb_dns_name`), and frontend SPA domain pointing to CloudFront / Nginx / static host.

---

## 2. AWS Staging & Production Provisioning (Terraform — `ap-south-1`)

Terraform modules live under `infra/terraform/modules/{vpc,rds,redis,storage,ecs,monitoring}` and environment stacks under `infra/terraform/environments/{staging,production}`.

### 2.1 Staging Provisioning (`infra/terraform/environments/staging/`)
```bash
cd infra/terraform/environments/staging
cp terraform.tfvars.example terraform.tfvars
# Populate: aws_region, environment, acm_certificate_arn, cors_origins, alert_email, multi_az, monthly_budget_usd

terraform init
terraform fmt -check -recursive ../../
terraform validate
terraform plan -out=tfplan
terraform apply tfplan
```

Key staging Terraform outputs (`outputs.tf`):
- `alb_dns_name`
- `ecr_repository_url` (`farmer-connect-staging-api`)
- `rds_endpoint` (`farmer-connect-staging-pg16`)
- `redis_endpoint` (`farmer-connect-staging-redis7`)
- `media_cdn_domain`
- `kyc_bucket_name` (`farmer-connect-staging-kyc-private`)

### 2.2 Production Provisioning (`infra/terraform/environments/production/`)
```bash
cd infra/terraform/environments/production
cp terraform.tfvars.example terraform.tfvars
# Populate: db_instance_class, db_read_replica_enabled, db_read_replica_instance_class,
# redis_node_type, acm_certificate_arn, cors_origins, alert_email, monthly_budget_usd

terraform init
terraform fmt -check -recursive ../../
terraform validate
terraform plan -out=tfplan
terraform apply tfplan
```

Key production differences: Multi-AZ RDS (`backup_retention_period = 35`), optional PostgreSQL Read Replica (`db_read_replica_enabled = true`), 2-node ElastiCache Redis 7 with `automatic_failover_enabled = true`, ECS API autoscaling (`min = 2`, `max = 12`), and isolated BullMQ Worker autoscaling (`min = 2`, `max = 6`). See `infra/terraform/FINOPS_AND_SCALING.md` for scaling and reserved-capacity thresholds.

### 2.3 One-Time PostGIS Extension Initialization
Before running Prisma migrations against a newly provisioned RDS PostgreSQL 16 database, connect from inside the VPC (bastion / SSM session) as the RDS admin (`fcadmin` stored in AWS Secrets Manager `*-rds-credentials`) and enable extensions:
```sql
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
```

---

## 3. Secrets Manager & Environment Variable Matrix

All runtime configuration is validated in `server/src/config/env.ts` and documented in `server/.env.example`. Never bake secrets into Docker images; inject sensitive values via AWS Secrets Manager (`secrets` block in ECS task definition) and non-sensitive flags via task `environment`.

### 3.1 Core Database, Redis & Auth
| Variable | Staging / Sandbox | Production (Live) | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | `production` | `production` | Disables `POST /api/payments/:id/simulate` (`403`) & enforces 32+ char `JWT_SECRET` |
| `PORT` | `3001` | `3001` | Bound to `0.0.0.0` in `server/src/index.ts` |
| `TRUST_PROXY` | `true` | `true` | Required behind AWS ALB |
| `API_PUBLIC_URL` | `https://staging-api.farmerconnect.in` | `https://api.farmerconnect.in` | Used in media/signed URLs & OpenAPI server URL |
| `CORS_ORIGINS` | `https://staging.farmerconnect.in` | `https://app.farmerconnect.in,https://admin.farmerconnect.in` | Comma-separated allowlist; wildcard `*` rejected |
| `DATABASE_URL` | Secrets Manager RDS URI | Secrets Manager RDS URI | `postgresql://...?schema=public&sslmode=require` |
| `DIRECT_URL` | Same as `DATABASE_URL` | Same as `DATABASE_URL` | Used by Prisma CLI migrations |
| `DATABASE_READ_REPLICA_URL` | `""` | Secrets Manager Replica URI | Optional `postgresql://...` URI for `prismaRead` |
| `REDIS_URL` | `rediss://<redis_endpoint>:6379` | `rediss://<redis_endpoint>:6379` | TLS enabled in `modules/redis` |
| `JWT_SECRET` | 32+ random chars (Secrets Manager) | 32+ random chars (Secrets Manager) | Startup fails (`exit 1`) if < 32 chars in `production` |
| `JWT_REFRESH_SECRET` | Distinct 32+ random chars | Distinct 32+ random chars | Keep distinct from `JWT_SECRET` |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` | `15m` / `30d` | `15m` / `30d` | Token lifetimes |
| `DISABLE_WORKERS` | `false` (API/Worker) or `true` on API-only tasks | `false` on `worker-svc`, `true` on `api-svc` | Run BullMQ workers on dedicated ECS worker service in production |
| `ENABLE_API_DOCS` | `true` | `false` | Serves `/api/docs` & `/api/openapi.json` |
| `LOG_LEVEL` | `info` | `info` | Pino structured JSON logging |

### 3.2 Vendor & Feature Configuration (`server/src/config/env.ts`)
| Domain | Variables | Sandbox / Test | Production (Live) |
| --- | --- | --- | --- |
| **OTP & SMS** | `OTP_PROVIDER`, `SMS_PROVIDER`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | `mock` | `msg91` + Secrets Manager key & DLT template ID |
| **Storage & CDN** | `STORAGE_PROVIDER`, `AWS_REGION`, `S3_PUBLIC_BUCKET`, `S3_PRIVATE_KYC_BUCKET`, `CLOUDFRONT_DOMAIN` | `s3` (staging buckets) or `local` | `s3`, `ap-south-1`, CloudFront domain + private KYC bucket |
| **KYC** | `KYC_PROVIDER`, `KYC_API_KEY`, `KYC_API_BASE_URL`, `REQUIRE_VERIFIED_FARMER_TO_PUBLISH` | `sandbox`, `false` | `external` + Digio/Karza credentials, `true` |
| **Maps & Corridor** | `MAPS_PROVIDER`, `GOOGLE_MAPS_API_KEY`, `MAPBOX_ACCESS_TOKEN`, `OLA_MAPS_API_KEY`, `OSRM_BASE_URL`, `ROUTE_CACHE_TTL_SECONDS`, `RESERVATION_TTL_MINUTES`, `HANDOVER_OTP_TTL_MINUTES` | `mock` (or `google`/`ola_maps` test key) | `ola_maps` / `mapbox` / `osrm` / `google` (`3600`, `15`, `1440`) |
| **Logistics & FinOps** | `LOGISTICS_PROVIDER`, `LOGISTICS_API_KEY`, `LOGISTICS_WEBHOOK_SECRET`, `MONTHLY_FINOPS_BUDGET_USD` | `mock`, test secret, `150` | `porter` / `delhivery` / `shadowfax` + secrets, `300` |
| **Payments & GST** | `PAYMENT_PROVIDER`, `RAZORPAY_MODE`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PLATFORM_COMMISSION_BPS`, `GST_ON_COMMISSION_BPS`, `LATE_CANCEL_FEE_BPS`, `NO_SHOW_FEE_BPS`, `PLATFORM_LEGAL_NAME`, `PLATFORM_GSTIN`, `PLATFORM_STATE` | `razorpay`, `test` (or `mock`), `500`, `1800`, `1000`, `2500` | `razorpay`, `live` + live keys & webhook secret, verified GSTIN |
| **Push / WA / Email / Voice** | `FCM_ENABLED`, `FCM_PROJECT_ID`, `FCM_SERVER_KEY`, `WHATSAPP_PROVIDER`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `EMAIL_PROVIDER`, `EMAIL_FROM`, `VOICE_PROVIDER`, `EXOTEL_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_VIRTUAL_NUMBER` | `false` / `mock` | `true` + FCM credentials, `meta` WA, `ses` email, `exotel` voice |
| **AI & Observability** | `AI_VISION_PROVIDER`, `AI_LLM_PROVIDER`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `SENTRY_DSN` | `fallback` | `gemini` or `openai` + Sentry DSN |

### 3.3 Frontend Build Environment (`.env.example`)
- `VITE_API_BASE_URL` — Public HTTPS API URL including `/api` (e.g., `https://api.farmerconnect.in/api`). Supplied at Vite build time (`npm run build` or Docker build `--build-arg VITE_API_BASE_URL=...` in root `Dockerfile`).

---

## 4. Staging Deployment Pipeline & Rollback

### 4.1 Deploying Staging via GitHub Actions
1. Ensure CI (`.github/workflows/ci.yml`) is green on `main`.
2. In GitHub Actions, trigger **Deploy Staging (AWS Mumbai)** (`.github/workflows/deploy-staging.yml`) via `workflow_dispatch`. Leave `image_tag` blank to use the immutable commit SHA (`$GITHUB_SHA`) — required because ECR `image_tag_mutability = "IMMUTABLE"`.
3. The workflow executes in order:
   1. OIDC login to `ap-south-1` and ECR login.
   2. `docker build` from `./server` (`server/Dockerfile`) and `docker push` with the immutable tag.
   3. Registers a new `farmer-connect-staging-api` ECS task definition revision pointing container `api` to the newly pushed image URI.
   4. Runs a one-off Fargate task with `["npx", "prisma", "migrate", "deploy"]`, waits for `tasks-stopped`, and aborts if `exitCode != 0`.
   5. Updates both `farmer-connect-staging-api-svc` and `farmer-connect-staging-worker-svc` to the new task definition revision and runs `aws ecs wait services-stable`.
   6. If `vars.STAGING_API_HOST` is set, verifies `GET https://$STAGING_API_HOST/api/health/ready`.

### 4.2 Rollback Procedure
- **Application / Container Rollback**:
  ```bash
  # Find the previous healthy revision number (e.g. :41)
  aws ecs update-service --cluster farmer-connect-staging-cluster --service farmer-connect-staging-api-svc --task-definition farmer-connect-staging-api:<PREV_REV>
  aws ecs update-service --cluster farmer-connect-staging-cluster --service farmer-connect-staging-worker-svc --task-definition farmer-connect-staging-api:<PREV_REV>
  aws ecs wait services-stable --cluster farmer-connect-staging-cluster --services farmer-connect-staging-api-svc farmer-connect-staging-worker-svc
  ```
- **Database Rollback**: Do not run destructive SQL down-migrations blindly in production. Restore RDS Point-In-Time Recovery (PITR) snapshot as documented in `docs/phase6_security_signoff.md`.

---

## 5. Ordered Sandbox-to-Live Vendor Cutover Playbook

Execute vendor cutover in the sequence below on staging first, verify each integration, then promote to production.

- **Step A — Payments & Escrow (`Razorpay Route`)**:
  1. Complete Razorpay Route KYC & Linked Account onboarding for pilot farmers (`RAZORPAY_MODE=test` first, then `live`).
  2. Configure webhook URL `https://<api-domain>/api/webhooks/razorpay` in Razorpay Dashboard with events `payment.captured`, `payment.failed`, `refund.processed`, and transfer/payout events; store the webhook secret in `RAZORPAY_WEBHOOK_SECRET`.
  3. Set `PAYMENT_PROVIDER=razorpay` and `RAZORPAY_MODE=live`; verify `GET /api/payments/config` reports live mode and `POST /api/payments/:id/simulate` returns `403`.
- **Step B — Phone OTP & Transactional SMS (`MSG91 + DLT`)**:
  1. Register Principal Entity, Headers, and OTP/Order SMS templates on India DLT and sync with MSG91.
  2. Set `OTP_PROVIDER=msg91`, `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, and `MSG91_TEMPLATE_ID`. Test `/api/auth/otp/request` and `/api/auth/otp/verify` end-to-end on a real `+91` handset.
- **Step C — Multi-Channel Messaging & Masked Calling (`Meta WhatsApp`, `FCM`, `SES`, `Exotel`)**:
  1. Upload `FCM_PROJECT_ID` / `FCM_SERVER_KEY` and set `FCM_ENABLED=true`.
  2. Verify SES domain DKIM/SPF for `EMAIL_FROM` and set `EMAIL_PROVIDER=ses`.
  3. Configure Meta Cloud API (`WHATSAPP_PROVIDER=meta`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`) with EN/HI/KN approved templates.
  4. Configure Exotel (`VOICE_PROVIDER=exotel`, `EXOTEL_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_VIRTUAL_NUMBER`) and test `/api/orders/:id/masked-call` (verify 5/hr rate cap and zero raw phone exposure).
- **Step D — Media & Private KYC Storage (`S3 + CloudFront OAC`)**:
  1. Set `STORAGE_PROVIDER=s3`, `AWS_REGION=ap-south-1`, `S3_PUBLIC_BUCKET`, `S3_PRIVATE_KYC_BUCKET`, and `CLOUDFRONT_DOMAIN`.
  2. Confirm ECS task IAM role has `s3:PutObject`/`s3:GetObject` on both buckets, `block_public_acls = true` remains enforced on KYC bucket, and Admin KYC downloads resolve via 300s pre-signed URLs (`KYC_DOCUMENT_VIEWED` logged in audit logs).
- **Step E — External Farmer KYC (`Digio / Karza`)**:
  1. Set `KYC_PROVIDER=external`, `KYC_API_KEY`, `KYC_API_BASE_URL`, and `REQUIRE_VERIFIED_FARMER_TO_PUBLISH=true`.
  2. Verify pending farmers are blocked from publishing live produce until KYC approval.
- **Step F — Pluggable Cost-Optimized Maps (`Ola Maps / Mapbox / OSRM / Google`)**:
  1. Configure provider keys (`OLA_MAPS_API_KEY`, `MAPBOX_ACCESS_TOKEN`, `OSRM_BASE_URL`, or `GOOGLE_MAPS_API_KEY`) and set `MAPS_PROVIDER`.
  2. Verify route cache hits (`ROUTE_CACHE_TTL_SECONDS=3600`) and provider telemetry in `/admin/scale` (`MapsUsageLog`).
- **Step G — Logistics Delivery Webhooks (`Porter / Delhivery / Shadowfax`)**:
  1. Register `https://<api-domain>/api/webhooks/logistics/:provider` with the logistics partner and set `LOGISTICS_PROVIDER`, `LOGISTICS_API_KEY`, and `LOGISTICS_WEBHOOK_SECRET`.
  2. Send a signed test webhook and confirm live GPS updates appear in `GET /api/orders/:orderId/shipment`.
- **Step H — Live AI Providers & Evaluation Gate (`Gemini / OpenAI`)**:
  1. Set `AI_VISION_PROVIDER` and `AI_LLM_PROVIDER` (`gemini` or `openai`) with `GEMINI_API_KEY` / `OPENAI_API_KEY`.
  2. Run `cd server && npm run ai:evaluate` against staging/pre-prod data and confirm `allPassed: true` before removing fallback/simulation notices.
- **Step I — Observability, FinOps & Scheduled Workers**:
  1. Set `SENTRY_DSN`, confirm SNS email subscription for CloudWatch & AWS Budgets (`monitoring` module), and ensure `farmer-connect-*-worker-svc` is running with `DISABLE_WORKERS=false` so BullMQ reservation expiry, scheduled payouts, daily 02:30 IST pilot KPI snapshots, and daily reconciliation run continuously.

---

## 6. Flutter Mobile Store Builds & Submission (`farmer_app` & `traveller_app`)

Both mobile apps share identical `--dart-define` keys in `lib/core/app_config.dart`:
`APP_ENV`, `API_BASE_URL`, and optional `SENTRY_DSN`.

### 6.1 Android Play Store Release (`AAB`)
1. Copy `android/key.properties.example` to `android/key.properties` in each app (`mobile/farmer_app/android/` and `mobile/traveller_app/android/`), referencing your upload `.jks` keystore (`farmer-connect-upload.jks` / `traveller-connect-upload.jks`). Never commit `key.properties` or `.jks` files.
2. Build release App Bundles:
```bash
# Farmer App (applicationId: in.farmerconnect.farmer)
cd mobile/farmer_app
flutter pub get
flutter build appbundle --release \
  --dart-define=APP_ENV=prod \
  --dart-define=API_BASE_URL=https://api.farmerconnect.in/api \
  --dart-define=SENTRY_DSN=https://example@sentry.io/1

# Traveller App (applicationId: in.farmerconnect.traveller)
cd mobile/traveller_app
flutter pub get
flutter build appbundle --release \
  --dart-define=APP_ENV=prod \
  --dart-define=API_BASE_URL=https://api.farmerconnect.in/api \
  --dart-define=SENTRY_DSN=https://example@sentry.io/2
```
3. Upload Play Data Safety disclosures and store copy from `mobile/*/store/android_release_config.md` and `mobile/*/store/store_listing_en_hi_kn.md`.

### 6.2 iOS App Store Release (`IPA`, macOS + Xcode)
> **Note**: Currently only `android/` Gradle runners are checked into `mobile/farmer_app` and `mobile/traveller_app`. On a macOS release runner, scaffold iOS (`flutter create --platforms=ios --org in.farmerconnect .`) without overwriting `lib/` or `test/`, then apply the `Info.plist` usage descriptions (`NSLocationWhenInUseUsageDescription`, `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`) and `PrivacyInfo.xcprivacy` declarations documented in `mobile/*/store/ios_privacy_and_plist.md`.

```bash
flutter build ipa --release \
  --dart-define=APP_ENV=prod \
  --dart-define=API_BASE_URL=https://api.farmerconnect.in/api
```

### 6.3 Mandatory DPDP & Store Deletion Compliance
Both web (`/account/privacy`) and both Flutter apps (`PrivacyAccountScreen`) expose consent management (`consentVersion = dpdp-2026-v1`), full JSON data export (`GET /api/users/me/data-export`), and in-app account deletion (`POST /api/users/me/delete-account` with `409` active-obligations guard) required by Google Play, Apple App Store, and India DPDP Act rules.

---

## 7. Day-0 Corridor Go-Live Smoke Checklist

Run immediately after production rollout and before opening corridor traffic:
- [ ] `GET https://<api-domain>/api/health` returns `200 { "status": "ok" }`.
- [ ] `GET https://<api-domain>/api/health/ready` returns `200` (PostgreSQL + PostGIS + Redis healthy).
- [ ] `GET https://<api-domain>/api/payments/config` confirms `provider: "razorpay"` and `mode: "live"` (no simulation mode).
- [ ] `POST https://<api-domain>/api/payments/00000000-0000-0000-0000-000000000000/simulate` returns `403`.
- [ ] `GET https://<api-domain>/api/corridors` returns active Bengaluru–Mysuru `NH275` corridor and expected launch stage (`CLOSED_BETA` or `OPEN_CORRIDOR`).
- [ ] Private KYC S3 bucket blocks anonymous HTTP access (`403`/`404`) and Admin KYC view emits `KYC_DOCUMENT_VIEWED` audit log.
- [ ] Test ₹1 / minimum-unit Razorpay Route checkout + webhook + refund/reconciliation (`POST /api/admin/reconciliation/run`) returns `MATCHED` with `0` paise discrepancy.
- [ ] CloudWatch alarms (`alb-5xx-high`, `rds-cpu-high`, `redis-memory-high`) and AWS Budgets SNS email subscription are confirmed (`Confirmed` status).

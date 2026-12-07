# Phase 6 Production Security Sign-Off & Disaster Recovery Runbook

## 1. Automated Security Gate Verification (`npm run security:check`)
The programmatic launch gate in `server/scripts/security-check.ts` executes continuously in CI and locally against PostgreSQL + Redis + Express:
- **Environment & Secret Hygiene**: Rejects missing/short `JWT_SECRET` (`< 32` chars in production), missing `JWT_REFRESH_SECRET`, or wildcard `CORS_ORIGINS=*` at server startup (`validateEnv()`).
- **HTTP Hardening Headers**: Confirms Helmet enforcement of `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy`, and production `Strict-Transport-Security`.
- **Credential & Hash Non-Leakage**: Audits `/api/auth/me`, `/api/users/me/data-export`, `/api/orders/:id`, and `/api/orders/:id/masked-call` payloads to ensure `passwordHash`, `tokenHash`, `codeHash`, `pickupOtpHash`, raw phone numbers, and provider secrets are absent.
- **Private Storage Isolation**: Verifies `/uploads/public/*` path traversal cannot reach `private-kyc` documents; KYC files remain accessible only to Admins via 300-second signed URLs (every view logged to immutable `AuditLog`).
- **Payment Simulation Guard**: Confirms `POST /api/payments/:id/simulate` is blocked (`403`) whenever `PAYMENT_PROVIDER=razorpay` and `RAZORPAY_MODE=live`.
- **Account Suspension & Erasure Lockout**: Verifies `isSuspended` (`403 ACCOUNT_SUSPENDED`) and `deletedAt`/`anonymizedAt` (`401 ACCOUNT_DELETED`) reject access tokens, refresh tokens, logins, and Socket.IO handshakes immediately.

---

## 2. AWS RDS PostgreSQL PITR Disaster Recovery Drill SOP
1. **Verify Continuous WAL Archiving**: In AWS Mumbai (`ap-south-1`), confirm automated backups (`backup_retention_period >= 7`) and Multi-AZ readiness in `infra/terraform/`.
2. **Quarterly Restore Drill**:
   - Launch a point-in-time restored RDS instance from timestamp `T - 1h`: `aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier farmer-connect-prod --target-db-instance-identifier farmer-connect-dr-drill --restore-time <ISO_UTC>`.
   - Run verification against the restored DB: `npx prisma migrate status` and trigger `ReconciliationService.runDailyReconciliation('DR_DRILL')` to confirm **0 paise discrepancy**.
   - Record RTO (target `< 30m`) and RPO (`<= 5m`), then terminate the temporary DR instance cleanly.

---

## 3. Secrets Rotation Playbook (90-Day Schedule)
| Secret / Key | Rotation Method | Zero-Downtime Strategy |
| --- | --- | --- |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | Secrets Manager version update + ECS rolling deploy | Short `15m` access TTL; revoke refresh family on compromise detection |
| `RAZORPAY_KEY_SECRET` & `RAZORPAY_WEBHOOK_SECRET` | Generate secondary secret in Razorpay Dashboard, deploy config, revoke old secret | Verify `x-razorpay-signature` cleanly after rollout |
| `MSG91_AUTH_KEY` / `WHATSAPP_TOKEN` / `EXOTEL_API_TOKEN` | Rotate API key via vendor portal -> update AWS Secrets Manager -> redeploy ECS task | Monitor `NotificationLog` `FAILED` rate & masked call alerts |
| AWS IAM / S3 Access | Prefer IAM Task Roles on ECS Fargate (no long-lived static AWS keys in `.env`) | Audit CloudTrail S3 private KYC reads weekly |

---

## 4. Regulatory & Compliance Readiness Tracker
- **DPDP Act (India)**: Versioned user consent recorded on registration (`consentAcceptedAt`, `consentVersion`), full self-service data access export (`GET /api/users/me/data-export`), and transactional PII anonymization (`POST /api/users/me/delete-account`) preserving 8-year statutory GST/Escrow/Audit records.
- **Razorpay Route Marketplace KYC**: Farmer bank/UPI + linked account verification (`payoutsEnabled`) gated prior to live split Route transfers; automatic `ON_HOLD` when payout setup is incomplete or dispute is active.
- **FSSAI Seller Guidance**: Produce listings capture farm location, harvest date, availability window, and quality grade; FPOs and commercial sellers are instructed in Terms (`GET /api/legal/terms`) to keep applicable FSSAI registration current.

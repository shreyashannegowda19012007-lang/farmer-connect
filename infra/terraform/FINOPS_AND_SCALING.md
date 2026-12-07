# Production Scaling & FinOps Guide (AWS Mumbai `ap-south-1`)

## 1. Multi-AZ + Read-Replica Topology
- **Primary PostgreSQL 16 + PostGIS**: Multi-AZ enabled, 35-day automated backups, gp3 encrypted volumes. Handles all ACID inventory reservations (`SELECT ... FOR UPDATE`), orders, escrow double-entry ledger, payouts, and webhooks.
- **PostgreSQL Read Replica**: Configured via `db_read_replica_enabled = true` and `DATABASE_READ_REPLICA_URL`. `prismaRead` automatically routes analytics funnels, BigQuery/Redshift warehouse exports, forecasting queries, catalog listings, and public corridor directory lookups away from primary.
- **ElastiCache Redis 7 Replication Group**: 2-node cluster with automatic failover for distributed stock locks, OTP/JWT caches, route/detour caching, and BullMQ queues.

## 2. Autoscaling Policy
- **API Fargate Service**: Target tracking `min = 2`, `max = 12` tasks scaling on **65% CPU** or **1,000 ALB requests/target** with 60s scale-out / 180s scale-in cooldowns.
- **BullMQ Worker Service**: Isolated autoscaling `min = 2`, `max = 6` tasks so standing orders, payouts, reconciliation, and notification bursts never starve user HTTP traffic.

## 3. FinOps Guardrails & Reserved Capacity Plan
- **Cost Allocation Tags**: Mandatory `Project=FarmerConnect`, `Environment=production`, `Module=*`, and `CostCenter=engineering` tags enforced across all Terraform modules.
- **AWS Budgets Thresholds**: Alerts at **50% Actual**, **80% Actual**, and **100% Forecasted** monthly USD spend routed to SNS on-call email.
- **6-Month Commitment Playbook**:
  1. Once daily corridor orders exceed 500/day for 30 days, commit Fargate baseline (`2 x 0.5 vCPU / 1 GB`) and Worker baseline under an **AWS Compute Savings Plan (1-year No-Upfront, ~20-28% savings)**.
  2. Convert Multi-AZ RDS primary + replica (`db.t4g.medium` / `db.t4g.small`) to **1-year Partial-Upfront Reserved Instances (~35% savings)**.
  3. Switch active Maps routing in `/admin/scale` from Google Maps (~₹0.42/req) to **Ola Maps (~₹0.02/req)** or **Self-Hosted OSRM (`₹0/req` variable)** combined with `>80%` Redis route caching.

## 4. Monolith-to-Service Split Criteria
Keep the modular monolith intact until `/api/admin/scale/readiness` triggers **RECOMMEND_EXTRACT** continuously (`module p95 > 250ms` or `BullMQ queue depth > 100` for 7 consecutive days). When triggered, extract `logistics` or `analytics/ai` first using existing HTTP/BullMQ boundaries.

# Documentation Index

Welcome to the Farmer Connect project documentation. The files listed below cover the architectural decisions, design patterns, and deployment procedures for the platform.

## Architecture and Design
- [Authentication Design](authentication_design.md): Describes JWT issuance, validation, and role-based access control.
- [Database Design](database_design.md): Covers the Prisma schema, indexing strategies, and database constraints.
- [Phase 2 Supply & Onboarding Guide](phase2_onboarding_and_supply_guide.md): Details private KYC isolation, S3/local storage, rich produce listings, FPO delegation, EN/HI/KN l10n, and Flutter Farmer App Beta.
- [Phase 3 Traveller & Booking Guide](phase3_traveller_and_booking_guide.md): Documents Traveller trips, PostGIS corridor search, directions caching, Redis atomic stock locks, dual-mode order state machine, OTP/QR handovers, and Flutter Traveller App Beta.
- [Phase 4 Payments & Settlements Guide](phase4_payments_and_settlements_guide.md): Covers Razorpay Route & mock providers, integer-paise commission & GST engine, HMAC webhooks, automated payouts, refunds, CSV settlements, and daily reconciliation.
- [Phase 4 Money-Path Security Review](phase4_money_path_security_review.md): Threat matrix, OWASP/payment controls, and hardening findings.
- [Phase 5 Communication, Trust & Ops Guide](phase5_communication_trust_and_ops_guide.md): Documents Socket.IO order chat, PII masking, masked calling, multi-channel notifications, verified reviews, disputes & payout holds, support runbook, and Admin Ops v2.
- [Phase 6 NH275 Pilot Launch Playbook](phase6_pilot_launch_playbook.md): Governs Bengaluru–Mysuru NH275 launch KPIs, closed-beta gating, feature flags, DPDP privacy controls, and rollback SOPs.
- [Phase 6 Load Test Report](phase6_load_test_report.md): Live concurrency & throughput benchmark against compiled server, PostGIS, and Redis.
- [Phase 6 Security Sign-Off & DR Runbook](phase6_security_signoff.md): Security verification gate (`security:check`), RDS PITR drill, secrets rotation, and compliance checklist.
- [Phase 7 Data, AI & Optimisation Guide](phase7_data_ai_and_optimisation_guide.md): Documents AI provider abstractions, fallback safety, measured accuracy gates (`ai:evaluate`), multi-factor ranking, grounded assistant, personalised recommendations, and BigQuery/Redshift warehouse exports.
- [Phase 8 Scale & Expansion Guide](phase8_scale_and_expansion_guide.md): Documents multi-corridor expansion, pluggable cost-optimized maps telemetry, PostgreSQL read-replica routing, Terraform production autoscaling & FinOps, HMAC logistics webhooks with live GPS tracking, and B2B bulk tiers & standing orders.
- [Order and Logistics Design](order_and_logistics_design.md): Outlines the state machine used for order fulfillment and inventory reservations.
- [Payment Design](payment_design.md): Describes payment domain models, idempotency, Razorpay Route integration, refunds, and daily reconciliation.
- [Frontend Architecture](frontend_completion_report.md): Final audit report on the frontend application, UI integrations, and prototypes.

## Reference
- [API Reference](api_reference.md): Lists available REST endpoints, request/response bodies, and authorization requirements.
- [User Workflows](user_workflows.md): Describes end-to-end stories for Farmers, Buyers, and Admins.

## Deployment and Release
- [Deep Production Readiness Audit](deep_production_audit_report.md): Line-by-line production audit across multi-instance scaling, financial concurrency, security/PII, live vendors, and Flutter resilience.
- [Deployment & Vendor Cutover Runbook](deployment_and_cutover_runbook.md): Operator guide for AWS Mumbai Terraform provisioning, staging CI/CD rollout & rollback, ordered sandbox-to-live vendor cutover, mobile store builds, and Day-0 smoke checks.
- [Release Audit](final_release_audit.md): Final QA and security report generated prior to handover.
- [Deployment Checklist](deployment_checklist.md): Concise environment and build checklist.
- [Hackathon Demo Guide](hackathon_demo_guide.md): The official demonstration workflow and demo credentials.
- [Known Limitations](known_limitations.md): Disclosure of prototypes, simulation constraints, and scaling paths.

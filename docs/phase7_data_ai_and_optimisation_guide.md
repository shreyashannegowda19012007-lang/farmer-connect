# Phase 7 — Data, AI & Optimisation Guide

Phase 7 replaces prototype AI & analytics stubs with measurable PostgreSQL/Redis-backed engines, provider-abstracted Vision & LLM integrations with fast fallback, multi-factor ranking, and transparent provenance disclosures.

---

## 1. Honest Disclosure & Execution Modes
Every AI & optimization response returns `mode` (`LIVE_AI` | `STATISTICAL_MODEL` | `FALLBACK_SIMULATION`), `provider`, `modelVersion`, and a human-readable `disclosure` string:
- **Live Vision / LLM (`LIVE_AI`)**: Activated when `AI_VISION_PROVIDER` or `AI_LLM_PROVIDER` is configured (`gemini` or `openai`) with valid credentials; strictly scrubs PII (`email`, mobile numbers, KYC keys, bank info) and fails over within `10s` without HTTP `500`.
- **Statistical Time-Series (`STATISTICAL_MODEL`)**: Activated on Price Guidance & Demand Forecasting when `>= 14` daily `MarketPricePoint` + platform `Order` observations exist; falls back transparently with a sample-size warning (`FALLBACK_SIMULATION`) for sparse unseen crops.
- **Image Heuristic & Grounded Assistant Fallbacks (`FALLBACK_SIMULATION`)**: Uses real `sharp` image buffer luminance/chroma/blur heuristics for produce images and user-scoped database queries (`Order`, `Produce`, `Trip`, `MarketPricePoint`) for the Chat Assistant so fallback UX stays useful and deterministic while displaying clear fallback labels in both Web & Flutter UIs.

---

## 2. Measured Accuracy Targets (`npm run ai:evaluate`)

Evaluated programmatically via `AiEvaluationService` (`POST /api/admin/ai/evaluate` and CLI `cd server && npm run ai:evaluate`) and persisted in `AiModelEvaluation`:

| Feature | Model / Fallback | Metric | Gate Threshold |
| --- | --- | --- | --- |
| `PRICE_GUIDANCE` | Holt-Linear Exponential Smoothing + 7d/30d WMA | Holdout `mape_pct` | `<= 15.0%` |
| `DEMAND_FORECAST` | OLS Trend + Day-of-Week Seasonality + Supply Gap | Holdout `wape_pct` | `<= 25.0%` |
| `MATCH_RANKING` | Weighted 4-Factor Composite (Detour 30%, Freshness 25%, Bayesian Trust 25%, Price/Fit 20%) | `ndcg_at_5` | `>= 0.85` |
| `QUALITY_VISION` | Hosted Gemini/OpenAI Vision + `sharp` Image Heuristic Fallback | `grade_accuracy` | `>= 0.80` |
| `CHAT_ASSISTANT` | PII-Scrubbed Role/Order-Scoped Context LLM + Grounded DB Fallback | `grounded_pass_rate` | `>= 1.00` (zero PII leaks) |

---

## 3. Event Analytics & BigQuery / Redshift Warehouse Schemas
- **Admin Endpoints (`/api/admin/analytics/*`)**:
  - `GET /overview?days=30`: DAU/WAU/MAU, GMV paise, repeat buyer %, verified farmer retention %, latest AI evaluations.
  - `GET /funnels?days=30`: Supply (`signup_completed -> kyc_submitted -> kyc_approved -> produce_listed -> order_completed`) & Traveller Demand (`trip_created -> corridor_searched -> cart_reserved -> booking_checked_out -> payment_captured -> handover_completed`) conversion funnels.
  - `GET /crops?days=30`: Crop liquidity, order volume, completion rate, no-show rate, active stock.
  - `GET /warehouse-export?table=events|orders|payments|price_points&format=ndjson|csv`: Streams anonymized, PII-free NDJSON (BigQuery ready) or CSV (Redshift/BI ready with formula injection sanitization) and records `WAREHOUSE_EXPORT_RUN`.

---

## 4. Multi-Factor Ranking & Continuous Feedback Loop
- **Composite Ranking**: `ranking.service.ts` computes Bayesian smoothed ratings (`(n*r + 5*4.1)/(n+5)`) + verification bonus + freshness decay + distance/detour penalty + 30d market median price comparison, supporting `?sortBy=recommended|detour|price_asc|rating|freshness` across `/api/matches`, `/api/trips/:id/corridor-produce`, and `/api/geo/corridor-search`.
- **Closed-Loop Training Signal**: Whenever an order transitions to `DELIVERED` or `PICKED_UP`, `forecastingService.recordCompletedOrderPricePoint(orderId)` appends a real `PLATFORM_ORDER` `MarketPricePoint` row cleanly in integer paise/kg.

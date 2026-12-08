# PRD Implementation Audit

Scope: `PRD_Arunika_ERP_Full_v2.md` PRD Section 14 (1229-4814), PRD Section 15 (4816-4999), PRD Section 32 (6333-6461), PRD Section 37 (7064-7095). Source/API/service and mocked unit-test spot check, not production certification. `S/x.ts` = `src/server/services/x.ts`; `T/x.test.ts` = `src/server/services/__tests__/x.test.ts`. Inclusive ranges. Schema-only entities, permissions, marketing claims do not prove executable workflows. [TERBUKTI / PROVEN] means narrowly implemented **and** passing unit test; [PARSIAL / PARTIAL] means partial behavior or test gaps; [BELUM / MISSING] means no implementation found at inspected boundary, not proof of universal absence.

Final verification (post 13-module gap pass): `npm test` **exit 0**: 33 suites, 253 tests passed, 0 TODO. Coverage: statements 70.57%, branches 58.05%, functions 74.91%, lines 72.31%; configured minimums 62/45/65/63. Coverage config still excludes several services; not whole-application coverage. `npm run typecheck` passed; ESLint on changed TypeScript files passed. Full lint not completed. Tests mock DB/dependencies; no live DB integration. Build, provider deployment, browser, backup/restore not verified. Statutory PPh 21 TER/PTKP, SMTP delivery, regulator connectors, and missing persistence models (TaxPeriod, TaxExportBatch, PR amount, tax period close durability) remain open gaps. No overall release is proven.

Note: section-by-section findings below are the **pre-pass snapshot**; after the parallel 13-module changes they have not been re-audited. Do not use the historical Section 32 counts or line references as current implementation percentages. Re-audit against current source before claiming PRD completion.

## Major modules (PRD Section 14)

| Module | Status | Source / tests; limitation |
|---|---|---|
| Tenant, onboarding, RBAC (PRD Section 14.1-5) | [PARSIAL / PARTIAL] | Kinde/membership/permission `src/lib/auth.ts:29-104,132-197`; bootstrap `S/onboarding.ts:329-437`, tests `T/onboarding.test.ts:167-216`. Roles/COA/tax/membership created **after** initial transaction (`405-424`): rollback of whole onboarding not assured. No invitation or custom-role administration found; branch/warehouse access IDs returned but enforcement not universal. |
| Master data (PRD Section 14.7-12) | [PARSIAL / PARTIAL] | Products, customers, suppliers, category creation `S/master-data.ts:4-115`; `T/master-data.test.ts:44-184`. Edit/archival/history, supplier bank-change audit, unit conversion, branch/warehouse admin unproven. |
| Inventory/WMS (PRD Section 14.13-17,23) | [PARSIAL / PARTIAL] | Ledger/average cost/reservations `S/inventory.ts:24-179`, `T/inventory.test.ts:57-293`. Bins `S/wms.ts:5-126` untested; pick lookup lacks companyId (`112-125`). No transfer/opname workflow, lot/serial tracing found beyond schema/movement types. |
| Procurement (PRD Section 14.18-21,39) | [PARSIAL / PARTIAL] | PO->GR->bill->payment `S/procurement.ts:9-412`, mocked `T/procurement.test.ts`; PR/RFQ/award/match `416-637`. PR direct approval skips matrix/status (`447-461`); RFQ SENT stored without proven dispatch (`464-487`); award immediately APPROVED PO (`576-589`); aggregate GR/bill match ignores per-line PO (`603-635`); payment has no match gate (`359-409`). No enforced contract ceiling/scorecard/commitment. |
| Sales (PRD Section 14.22-26) | [PARSIAL / PARTIAL] | SO->DO->invoice->payment `S/sales.ts:92-669`, `T/sales.test.ts:131-652`; credit/debit notes `S/credit-notes.ts:14-132`, no dedicated tests. Full overdue/void/reversal unproven. Simple invoice/PO/SO/DO PDF uses `pdf-lib` (`src/lib/pdf.ts:1-24`; `src/app/api/erp/pdf/[type]/[id]/route.ts:23-124`); one page truncates overflow (`src/lib/pdf.ts:73-79`). |
| GL/accounting (PRD Section 14.35) | [PARSIAL / PARTIAL] | Balance, idempotency, period check `S/accounting.ts:38-148`, `T/accounting.test.ts:52-175`. Missing fiscal period permits posting (`87-96`); `postFromRule` swallows failure/returns null (`231,248,264,302,314-326`), so operational posting need not imply GL. Draft/reversal `330-557` largely untested. Reports `S/reports.ts:16-325` not reconciliation proof. |
| Treasury/assets (PRD Section 14.35) | [PARSIAL / PARTIAL] | Statements/reconcile/budget/depreciation/close `S/treasury.ts:79-142,144-315,387-551`; `T/treasury.test.ts:94-229`. Reconcile marks references, not validated GL matching; budget actual uses absolute journal line net (`209-227`), no commitment. Repeated depreciation advances without period guard (`279-305`). |
| Indonesian tax (PRD Section 14.36) | [PARSIAL / PARTIAL] | Effective lookup, tax documents/correction/export `S/tax.ts:6-204`, `T/tax.test.ts:40-156`; input taxAmount not statutory withholding calculation. e-Faktur CSV has hardcoded fields (`164-185`); no regulatory validation, tax payment allocation/period close/export checksum. |

| Manufacturing/MRP (PRD Section 14.37) | [PARSIAL / PARTIAL] | BOM/routing/MO/material/labor/FG/costing/close `S/manufacturing.ts:10-576`; tests only validate BOM/work center/release/close `T/manufacturing.test.ts:42-99`. Hardcoded labor/overhead rates 50000/15000 (`165-166`). MRP `S/mrp.ts:18-184`: aggregate demand−supply−onHand, one BOM pass, horizon sets dueDate but does not filter demand/supply. Conversion makes PO/MO before separate converted flag (`S/mrp-convert.ts:16-96`); no concurrency proof. QC, batch/serial absent. |
| HR/payroll (PRD Section 14.38) | [PARSIAL / PARTIAL] | Employee/attendance/leave `S/hr.ts:5-106`, `T/hr.test.ts:32-87`; payroll prepare/approve/post `S/payroll.ts:51-179`, `T/payroll.test.ts`. **No PPh21 TER brackets**: zero BPJS/tax defaults; explicit amounts or per-run flat rates (`S/payroll.ts:7-11,56-88`). No statutory effective-dated rules, review state, payslip, adjustment, payment instruction. |
| Projects (PRD Section 14.41) | [PARSIAL / PARTIAL] | Project/task/time/expense/profitability `S/projects.ts:5-185`, `T/projects.test.ts:22-90`; labor flat 75000 (`159-170`), no historical rates/posted GL sourcing. Timesheet write accepts no companyId (`59-94`), task update separate. WBS/milestones/resources/billing/revisions/financial close absent. Expense nonpositive TODO `T/projects.test.ts:82`. |
| Returns/claims (PRD Section 14.40) | [PARSIAL / PARTIAL] | Sales/purchase draft/post `S/returns.ts:15-182`, `T/returns.test.ts:36-99`. Invoice link optional; no eligible-quantity validation, sales return uses sale price as stock cost (`76-88`). No RMA authorization/inspection/disposition; claim OPEN record only (`185-205`). Positive quantity/approval TODO `T/returns.test.ts:98-99`. Notes `S/credit-notes.ts:14-132` not integrated refund/replacement/tax/GL guarantee. |
| POS, CRM, AI | [PARSIAL / PARTIAL] | POS sessions/orders `S/pos.ts:15-100`; CRM arbitrary lead/opportunity stages `S/crm.ts:5-87`; no focused tests. AI `S/ai.ts:6-13,17-130`: optional `GEMINI_API_KEY`, local fallback; sampled metrics/invoice >3xmean anomaly, not validated demand forecast. |
| Import, notifications, portal, readiness | [PARSIAL / PARTIAL] | CSV `S/import-csv.ts:34-176`; outbox logs then marks SENT, **no SMTP** `S/notifications.ts:57-83`; portal token/scoped reads `S/portal.ts:4-95`; readiness checks DB/env plus hardcoded module list `src/app/api/health/ready/route.ts:6-63`. No live provider, import rollback, portal security tests. |

## PRD Section 15 State machine

All **[PARSIAL / PARTIAL]**. PRD Section 15.1 universal audit/idempotency/permission/atomicity/cancel reason not proven (`src/lib/auth.ts:188-197`, `S/accounting.ts:314-326`). PRD Section 15.2 PO submit/approve/GR only (`S/procurement.ts:92-274`), no full reject/send/close/reversal. PRD Section 15.3 invoice issue/pay (`S/sales.ts:380-669`), no overdue scheduler/void. PRD Section 15.4 MO release/issue/complete/close (`S/manufacturing.ts:221-576`), not complete planned/hold/reversal graph. PRD Section 15.5 payroll DRAFT->APPROVED->POSTED (`S/payroll.ts:116-179`), missing CALCULATED/REVIEW/PAID. PRD Section 15.6 PR DRAFT->APPROVED (`S/procurement.ts:416-461`), no matrix route. PRD Section 15.7 return direct post (`S/returns.ts:58-99,143-182`), no RMA inspection workflow. PRD Section 15.8 project OPEN and CLOSED expense guard (`S/projects.ts:19-31,118-142`), no operational/financial close sequence.

## PRD Section 32 Acceptance ledger

IDs preserve PRD numbering. Combined rows enumerate individual criteria. PROVEN means narrow mocked-unit evidence, not full integration acceptance.

### PRD Section 32.1 Core (PRD 6339-6368)

| ID / criterion | Status | Evidence / gap |
|---|---|---|
| 1 Kinde login | [PARSIAL / PARTIAL] | `src/lib/auth.ts:53-104`; live authentication untested. |
| 2 Company creation | [TERBUKTI / PROVEN] | `S/onboarding.ts:329-437`, `T/onboarding.test.ts:167-216`; whole bootstrap atomicity excluded. |
| 3 Owner invitation | [BELUM / MISSING] | No invitation operation found; nearest bootstrap `S/onboarding.ts:410-424`. |
| 4 Role management | [PARSIAL / PARTIAL] | Seed `S/onboarding.ts:37-69`; custom/admin lifecycle unproven. |
| 5 Branch/warehouse creation | [PARSIAL / PARTIAL] | Initial seeds `S/onboarding.ts:329-347`, not admin workflow. |
| 6 Product | [TERBUKTI / PROVEN] | `S/master-data.ts:4-42`, `T/master-data.test.ts:44-91`. |
| 7 Customer/supplier | [TERBUKTI / PROVEN] | `S/master-data.ts:44-90`, `T/master-data.test.ts:92-168`. |
| 8 PO create; 9 approve | [TERBUKTI / PROVEN] | `S/procurement.ts:9-145`; passing `T/procurement.test.ts` mocked branches. |
| 10 GR post; 11 stock increase | [TERBUKTI / PROVEN] | `S/procurement.ts:147-274`; `T/procurement.test.ts`; ledger `T/inventory.test.ts:148-194`. No live cross-service proof. |
| 12 SO create; 13 approve | [TERBUKTI / PROVEN] | `S/sales.ts:92-212`, `T/sales.test.ts:131-300`. |
| 14 Delivery post; 15 stock decrease | [TERBUKTI / PROVEN] | `S/sales.ts:214-378`, `T/sales.test.ts:301-541`; `T/inventory.test.ts:195-242`. |
| 16 Invoice issue | [TERBUKTI / PROVEN] | `S/sales.ts:380-541`, `T/sales.test.ts:542-651`. |
| 17 Payment; 18 invoice balance | [TERBUKTI / PROVEN] | `S/sales.ts:543-669`, `T/sales.test.ts:652` onward; allocation unit tests, not settlement. |
| 19 Cloudinary upload | [PARSIAL / PARTIAL] | `src/lib/cloudinary.ts:23-64`, `src/app/api/files/signature/route.ts`, `src/app/api/files/complete/route.ts`; live upload not tested. |
| 20 Sensitive docs non-public | [PARSIAL / PARTIAL] | Authenticated upload/URL `src/lib/cloudinary.ts:35-37,67-75`; end-to-end protection untested. |
| 21 Tenant isolation | [PARSIAL / PARTIAL] | Enforced in many services; pick/timesheet gaps `S/wms.ts:112-125`, `S/projects.ts:59-94`. |
| 22 Idempotent critical posting | [PARSIAL / PARTIAL] | Idempotency exists (`S/accounting.ts:56-65`, `S/inventory.ts:24-127`); payment and MRP conversion still non-replay-safe (`S/procurement.ts:359-379`, `S/mrp-convert.ts:40-59`). |
| 23 Audit log | [PARSIAL / PARTIAL] | `S/onboarding.ts:426-434`, `S/manufacturing.ts:208-218`; not all transitions audited. |
| 24 Basic reports | [PARSIAL / PARTIAL] | `S/reports.ts:16-325` untested. |
| 25 Vercel deploy | [PARSIAL / PARTIAL] | `src/app/api/health/ready/route.ts:6-63` only; no deployment verification. |
| 26 Safe migration | [BELUM / MISSING] | Only `prisma/schema.prisma` + `prisma/seed.ts`; no migration artifacts verified. |
| 27 No secrets client-side | [PARSIAL / PARTIAL] | Server env `src/lib/cloudinary.ts:3-15`; bundle not inspected. |
| 28 Cross-tenant tests | [PARSIAL / PARTIAL] | Mocked isolation tests `T/returns.test.ts:59-82`, `T/projects.test.ts:29-36,59-65,84-90`; no complete suite. |
| 29 Backup/recovery docs | [BELUM / MISSING] | No runbook found; PRD line 6367. |
| 30 Error monitoring | [BELUM / MISSING] | No monitoring integration found; health JSON is not monitoring. |

### PRD Section 32.2 Accounting/finance (PRD 6372-6386)

| ID / criterion | Status | Evidence / gap |
|---|---|---|
| 1 COA configurable | [PARSIAL / PARTIAL] | `S/finance-coa.ts:15-98`; no dedicated tests. |
| 2 Balanced journal | [TERBUKTI / PROVEN] | `S/accounting.ts:68-82`, `T/accounting.test.ts:70-99,134-175`. |
| 3 Rules link to GL | [PARSIAL / PARTIAL] | `S/accounting.ts:150-326`; failure can return null/swallowed. |
| 4 Trial balance | [PARSIAL / PARTIAL] | `S/reports.ts:16-85`; untested. |
| 5 AR/AP reconciliation | [PARSIAL / PARTIAL] | Aging `S/reports.ts:200-287`; control account reconciliation report absent. |
| 6 Inventory valuation reconciliation | [PARSIAL / PARTIAL] | `S/inventory.ts:24-127`; GL link `S/accounting.ts:267-302`; formal reconciliation report missing. |
| 7 Bank reconciliation | [PARSIAL / PARTIAL] | `S/treasury.ts:79-142`, `T/treasury.test.ts:94-133`; reference marking only. |
| 8 Budget commitment/actual | [PARSIAL / PARTIAL] | `S/treasury.ts:181-240`; actual only, commitment absent. |
| 9 Asset depreciation | [TERBUKTI / PROVEN] | `S/treasury.ts:268-315`, `T/treasury.test.ts:166-228`; atomic GL tested; calendar run guard missing. |
| 10 Fiscal period close | [PARSIAL / PARTIAL] | `S/treasury.ts:387-420`, `T/treasury.test.ts:229` onward; checklist/audit missing. |
| 11 Financial statements | [PARSIAL / PARTIAL] | `S/reports.ts:87-134`; untested. |
| 12 Drill-down to source | [PARSIAL / PARTIAL] | Source fields `S/accounting.ts:38-54,542-557`; UI drilldown untested. |
| 13 Reversal retains original | [PARSIAL / PARTIAL] | `S/accounting.ts:485-540`; untested. |
| 14 Historical FX | [PARSIAL / PARTIAL] | Currency fields `S/accounting.ts:110-148`; full FX revaluation untested. |
| 15 Closing checklist/audit | [PARSIAL / PARTIAL] | `S/treasury.ts:422-551`; checklist not proven. |



### PRD Section 32.3 Indonesian tax (PRD 6390-6399)

| ID / criterion | Status | Evidence / gap |
|---|---|---|
| 1 Effective codes/rates | [TERBUKTI / PROVEN] | `S/tax.ts:6-20`, `T/tax.test.ts:40-48`; date-filter test, not statutory certification. |
| 2 PPN reconciliation | [PARSIAL / PARTIAL] | `S/tax.ts:100-204`; exports, not GL reconciliation. |
| 3 Withholding calculation/document | [PARSIAL / PARTIAL] | `S/tax.ts:23-63`; supplied amounts, no full calculation. |
| 4 Payroll PPh21 input | [PARSIAL / PARTIAL] | `S/payroll.ts:75-108`; flat/manual, no TER/PTKP engine. |
| 5 Correction history | [TERBUKTI / PROVEN] | `S/tax.ts:66-97`, `T/tax.test.ts:106-155`; version/replacesId. |
| 6 Tax payment allocation | [BELUM / MISSING] | No operation in `S/tax.ts:23-266`. |
| 7 Tax period close | [BELUM / MISSING] | `S/tax.ts:100-204` exports only; fiscal close not tax close. |
| 8 Validated/audited export batch | [PARSIAL / PARTIAL] | `S/tax.ts:100-204`; no persisted batch/checksum/validation audit. |
| 9 Historical transaction stability | [PARSIAL / PARTIAL] | Versioned docs `S/tax.ts:78-95`; rule-change scenario untested. |
| 10 Regulatory credentials server-only | [PARSIAL / PARTIAL] | Local CSV `S/tax.ts:125-204`; regulator connector absent, client bundle not checked. |

### PRD Section 32.4 Manufacturing (PRD 6403-6413)

| ID / criterion | Status | Evidence / gap |
|---|---|---|
| 1 BOM version/routing | [PARSIAL / PARTIAL] | `S/manufacturing.ts:29-98`, `T/manufacturing.test.ts:51-82`; routing approval/circularity unproven. |
| 2 MRP suggestions | [PARSIAL / PARTIAL] | `S/mrp.ts:18-184`; no dedicated tests. |
| 3 Release MO | [TERBUKTI / PROVEN] | `S/manufacturing.ts:221-237`, `T/manufacturing.test.ts:83-99`. |
| 4 Material stock issue | [PARSIAL / PARTIAL] | `S/manufacturing.ts:239-333`; no focused issue test. |
| 5 WIP | [PARSIAL / PARTIAL] | `S/manufacturing.ts:239-333`; rules called, GL success not guaranteed. |
| 6 FG stock receipt | [PARSIAL / PARTIAL] | `S/manufacturing.ts:403-495`; no focused completion test. |
| 7 Batch/serial trace | [BELUM / MISSING] | MO material/FG path `S/manufacturing.ts:170-205,403-495` lacks lot/serial flow. |
| 8 QC disposition | [BELUM / MISSING] | `S/manufacturing.ts:403-495`; no inspection/disposition gate. |
| 9 Close MO | [TERBUKTI / PROVEN] | `S/manufacturing.ts:557-576`, `T/manufacturing.test.ts:83-99`; full WIP settlement not certified. |
| 10 Planned/actual costs | [PARSIAL / PARTIAL] | `S/manufacturing.ts:128-167,498-554`; hardcoded rates, incomplete comparison tests. |
| 11 Production GL reconciliation | [PARSIAL / PARTIAL] | `S/manufacturing.ts:483-492`; posting call, no reconciliation report. |

### PRD Section 32.5 HR/payroll (PRD 6417-6426)

| ID / criterion | Status | Evidence / gap |

|---|---|---|
| 1 Employee lifecycle | [PARSIAL / PARTIAL] | `S/hr.ts:5-32`, `T/hr.test.ts:32-45`; creation only. |
| 2 Attendance/leave/shift/overtime | [PARSIAL / PARTIAL] | `S/hr.ts:34-106`, `T/hr.test.ts:46-87`; shift/overtime workflow missing. |
| 3 Calculation/review/approval | [PARSIAL / PARTIAL] | `S/payroll.ts:51-145`; no REVIEW state. |
| 4 Effective BPJS/PPh21 | [BELUM / MISSING] | `S/payroll.ts:7-11,56-88`: zero defaults/flat rates, no statutory engine. |
| 5 Authorized payslip | [BELUM / MISSING] | `S/payroll.ts:116-179`; no payslip/access flow found. |
| 6 Posted immutable | [PARSIAL / PARTIAL] | `S/payroll.ts:138-176`; status gate only, full mutation policy untested. |
| 7 Adjustment correction | [BELUM / MISSING] | `S/payroll.ts:134-179` approve/post only. |
| 8 Payment instruction | [BELUM / MISSING] | `S/payroll.ts:147-179` ends POSTED. |
| 9 Payroll GL reconciliation | [PARSIAL / PARTIAL] | `S/payroll.ts:162-172`; rule call, no reconciliation report. |
| 10 Field security tested | [BELUM / MISSING] | Route permission `src/app/api/erp/payroll/route.ts:30,70-90`; salary redaction tests not found. |
### PRD Section 32.6 Advanced procurement (PRD 6430-6438)

| ID / criterion | Status | Evidence / gap |
|---|---|---|
| 1 PR approval matrix | [PARSIAL / PARTIAL] | Matrix `S/approvals.ts:79-125`; PR approval `S/procurement.ts:447-461` never invokes it. |
| 2 Multi-vendor RFQ | [PARSIAL / PARTIAL] | `S/procurement.ts:464-487`; vendor links/SENT record, dispatch not demonstrated. |
| 3 Quote comparison | [PARSIAL / PARTIAL] | `S/procurement.ts:491-525`; no comparison report/scoring tests. |
| 4 Award conversion | [PARSIAL / PARTIAL] | `S/procurement.ts:527-594` PO only; no contract conversion. |
| 5 Contract ceiling | [BELUM / MISSING] | `S/procurement.ts:576-589` no ceiling enforcement. |
| 6 Three-way match | [PARSIAL / PARTIAL] | `S/procurement.ts:597-637`; GR/bill totals only, PO lines not compared. |
| 7 Exception blocks payment | [BELUM / MISSING] | `S/procurement.ts:359-409` no match check before payment. |
| 8 Vendor scorecard | [BELUM / MISSING] | `S/procurement.ts:597-637` service ends at match; schema record alone insufficient. |
| 9 Commitment budget link | [BELUM / MISSING] | `S/procurement.ts:576-589`, `S/treasury.ts:181-240`; no linkage. |

### PRD Section 32.7 Returns/claims (PRD 6442-6448)

| ID / criterion | Status | Evidence / gap |
|---|---|---|
| 1 Source-linked RMA | [PARSIAL / PARTIAL] | `S/returns.ts:15-55`; optional invoice link, no authorization/eligibility. |
| 2 Sales/purchase returns | [TERBUKTI / PROVEN] | `S/returns.ts:15-182`, `T/returns.test.ts:36-97`; stock posting only. |
| 3 Inspection/disposition | [BELUM / MISSING] | `S/returns.ts:58-99,143-182` direct posting. |
| 4 Notes/refund/replacement | [PARSIAL / PARTIAL] | `S/credit-notes.ts:14-132`; refund/replacement lifecycle missing. |
| 5 Stock/tax/GL consistency | [PARSIAL / PARTIAL] | `S/returns.ts:76-99,159-181`; no integrated tax/GL posting reconciliation. |
| 6 Batch/serial trace | [BELUM / MISSING] | Inputs `S/returns.ts:22-26,108-112` have no batch/serial. |
| 7 Claim SLA/resolution | [PARSIAL / PARTIAL] | `S/returns.ts:185-205` OPEN record only; no owner/SLA/resolution. |

### PRD Section 32.8 Projects (PRD 6452-6461)

| ID / criterion | Status | Evidence / gap |
|---|---|---|
| 1 Project/WBS/task/milestone | [PARSIAL / PARTIAL] | `S/projects.ts:5-56`; project/task only, no WBS/milestone. |
| 2 Resource allocation | [BELUM / MISSING] | `S/projects.ts:35-65`; no allocation/capacity workflow. |
| 3 Timesheet approval | [TERBUKTI / PROVEN] | `S/projects.ts:97-108`, `T/projects.test.ts:59-64`. |
| 4 Multi-source costs | [PARSIAL / PARTIAL] | `S/projects.ts:111-170`; manual expenses + flat labor only. |
| 5 Budget/commitment/actual | [PARSIAL / PARTIAL] | `S/projects.ts:159-185`; budget vs actual only, commitment absent. |
| 6 Nonduplicate billing proposal | [BELUM / MISSING] | `S/projects.ts:145-185` reads billedAmount; no proposal operation. |
| 7 Revenue/cost to GL | [BELUM / MISSING] | `S/projects.ts:111-185` no journal posting. |
| 8 Profitability | [PARSIAL / PARTIAL] | `S/projects.ts:145-185`, `T/projects.test.ts:90` onward; flat rate, not posted GL basis. |
| 9 Change request revision | [BELUM / MISSING] | `S/projects.ts:5-56` create only. |
| 10 Operational/financial close | [BELUM / MISSING] | `S/projects.ts:118-142` CLOSED guard only. |

## Section 37 Definition of Done

| PRD line / criterion | Status | Evidence / remaining work |
|---|---|---|
| 7068/7083 requirements/acceptance | [PARSIAL / PARTIAL] | Section 32 ledger: release not fully accepted. |
| 7069 UI | [PARSIAL / PARTIAL] | `src/app/(erp)/manufacturing/mfg-client.tsx:252-314`; browser exercise not run. |
| 7070 client/server validation | [PARSIAL / PARTIAL] | `S/payroll.ts:23-36`; missing validation TODO `T/projects.test.ts:82`, `T/returns.test.ts:98-99`. |
| 7071-7072 authorization/tenant | [PARSIAL / PARTIAL] | `src/lib/auth.ts:132-197`; pick/timesheet scope gaps above. |
| 7073-7075 error/empty/loading | [PARSIAL / PARTIAL] | API error paths exist; page states not comprehensively exercised. |
| 7076 audit | [PARSIAL / PARTIAL] | `S/onboarding.ts:426-434`; not universal. |
| 7077 unit tests | [PARSIAL / PARTIAL] | 152 pass; coverage gate fails; services excluded from collection. |
| 7078 integration tests | [BELUM / MISSING] | Inspected suites mock DB e.g. `T/returns.test.ts:8-11`, `T/manufacturing.test.ts:17-35`; no live integration suite found. |
| 7079-7081 typecheck/lint/build | [PARSIAL / PARTIAL] | Not run; no pass claim. |
| 7082 documentation | [PARSIAL / PARTIAL] | README/PRD present; backup/recovery runbook not found. |
| 7084-7085 secrets/cross-tenant | [PARSIAL / PARTIAL] | Server env patterns present; bundle/security tests not run; tenant gaps above. |
| 7086 query performance | [PARSIAL / PARTIAL] | No query-plan/load evidence reviewed. |
| 7087 migration review | [BELUM / MISSING] | No versioned migration artifacts found in inspected prisma directory. |
| 7088 mobile/desktop | [PARSIAL / PARTIAL] | UI exists; viewport/accessibility not tested. |
| 7089 finance posting rules | [PARSIAL / PARTIAL] | `T/accounting.test.ts:203-288`; incomplete events, swallowed failures. |
| 7090 reconciliation reports | [PARSIAL / PARTIAL] | `S/reports.ts:200-287` aging; dedicated subledger-to-GL reconciliation missing. |
| 7091 regulatory effective dates | [PARSIAL / PARTIAL] | `T/tax.test.ts:40-48`; statutory payroll date scenarios missing. |
| 7092 segregation of duties | [PARSIAL / PARTIAL] | `T/sales.test.ts:203-219` approval check; helper mocked, full maker-checker untested. |
| 7093 history after config changes | [PARSIAL / PARTIAL] | Tax versions `S/tax.ts:78-95`; full configuration/migration scenario untested. |
| 7094 operational/financial reversals | [PARSIAL / PARTIAL] | Journal reversal `S/accounting.ts:485-540`; complete operational reversals missing. |
| 7095 privacy HR/payroll/tax/bank | [PARSIAL / PARTIAL] | Permissions exist; completed privacy review evidence not found. |

## Conclusion / release blockers

Every major module/release remains partial. Narrow unit-tested operations proven; **not PRD complete, not production-readiness certification**.

1. Verify tenant scoping on nested IDs, WMS picks, timesheet writes with live API/DB tests.
2. Make financial posting failure atomic; reconcile operational subledgers against GL.
3. Complete matrix/state/reversal/payment exception controls, deterministic retries, atomic onboarding/MRP conversion.
4. Implement statutory effective-dated payroll/payslip privacy, validate current tax export specifications.
5. Complete missing WMS, QC/traceability, procurement contract/commitment, RMA, project accounting workflows.
6. Supply migrations, backup/restore evidence, monitoring, actual email delivery; pass coverage gate/typecheck/lint/build/browser/mobile/provider checks.

Audit ownership: only this root Markdown authored. Other working-tree changes belong to concurrent work; not included as audit edits. Evidence is a moving-worktree snapshot; rerun after convergence.


import { createLead, updateLeadStatus, createOpportunity, moveOpportunityStage } from "@/server/services/crm";
const db = {
  crmLead: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  crmOpportunity: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  customer: { findFirst: jest.fn() },
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
beforeEach(() => jest.resetAllMocks());

test("lead trims name; scopes status lookup", async () => {
  await createLead({ companyId: "c", name: " Lead " });
  expect(db.crmLead.create).toHaveBeenCalledWith({ data: expect.objectContaining({ name: "Lead", status: "NEW" }) });
  db.crmLead.findFirst.mockResolvedValue({ id: "l" });
  await updateLeadStatus("c", "l", "QUALIFIED");
  expect(db.crmLead.findFirst).toHaveBeenCalledWith({ where: { id: "l", companyId: "c" } });
  expect(db.crmLead.update).toHaveBeenCalledWith({ where: { id: "l" }, data: { status: "QUALIFIED" } });
});

test("lead rejects blank name, missing record", async () => {
  await expect(createLead({ companyId: "c", name: " " })).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(updateLeadStatus("c", "missing", "NEW")).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(db.crmLead.create).not.toHaveBeenCalled();
  expect(db.crmLead.update).not.toHaveBeenCalled();
});

test("opportunity defaults; won/lost close; other stages reopen", async () => {
  await createOpportunity({ companyId: "c", title: " Deal ", amount: "12.34" });
  expect(db.crmOpportunity.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    title: "Deal", amount: "12.34", stage: "QUALIFICATION", probability: 10, status: "OPEN",
  }) });
  db.crmOpportunity.findFirst.mockResolvedValue({ id: "o", probability: 40 });
  for (const stage of ["WON", "LOST", "PROPOSAL"]) {
    await moveOpportunityStage("c", "o", stage);
    expect(db.crmOpportunity.update).toHaveBeenLastCalledWith({ where: { id: "o" }, data: {
      stage, probability: 40, status: stage === "PROPOSAL" ? "OPEN" : "CLOSED",
    } });
  }
  await moveOpportunityStage("c", "o", "WON", 100);
  expect(db.crmOpportunity.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ probability: 100 }) }));
});

test("opportunity rejects blank title and missing record", async () => {
  await expect(createOpportunity({ companyId: "c", title: " " })).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(moveOpportunityStage("c", "o", "WON")).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(db.crmOpportunity.update).not.toHaveBeenCalled();
});

test("opportunity only links lead and customer from the same tenant", async () => {
  db.crmLead.findFirst.mockResolvedValueOnce({ id: "l" });
  db.customer.findFirst.mockResolvedValueOnce({ id: "cu" });
  await createOpportunity({ companyId: "c", title: "Deal", leadId: "l", customerId: "cu" });
  expect(db.crmLead.findFirst).toHaveBeenCalledWith({ where: { id: "l", companyId: "c" }, select: { id: true } });
  expect(db.customer.findFirst).toHaveBeenCalledWith({ where: { id: "cu", companyId: "c" }, select: { id: true } });
  db.customer.findFirst.mockResolvedValueOnce(null);
  await expect(createOpportunity({ companyId: "c", title: "Deal", customerId: "other-tenant" }))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(db.crmOpportunity.create).toHaveBeenCalledTimes(1);
});

import { addProjectExpense, createProject, createProjectTask, getProjectProfitability, submitTimesheet, updateProjectTask } from "@/server/services/projects";

const db = {
  project: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  projectTask: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  timesheet: { create: jest.fn(), findFirst: jest.fn() },
  projectExpense: { create: jest.fn() },
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));

const projectInput = { companyId: "company-a", code: "P1", name: "Project" };
const expenseInput = { companyId: "company-a", projectId: "p1", description: "Materials", amount: 500 };

describe("projects", () => {
  beforeEach(() => jest.resetAllMocks());

  it("requires project code and name without writing", async () => {
    await expect(createProject({ ...projectInput, code: " " })).rejects.toThrow("Kode dan nama project wajib");
    await expect(createProject({ ...projectInput, name: " " })).rejects.toThrow("Kode dan nama project wajib");
    expect(db.project.create).not.toHaveBeenCalled();
  });

  it("creates company-owned OPEN project", async () => {
    db.project.create.mockResolvedValue({ id: "p1" });
    await expect(createProject({ ...projectInput, code: " P1 ", name: " Project ", budgetAmount: "1000" })).resolves.toEqual({ id: "p1" });
    expect(db.project.create).toHaveBeenCalledWith({ data: expect.objectContaining({ companyId: "company-a", code: "P1", name: "Project", budgetAmount: "1000.00", status: "OPEN" }) });
  });

  it("rejects task creation for project outside company", async () => {
    db.project.findFirst.mockResolvedValue(null);
    await expect(createProjectTask({ companyId: "company-a", projectId: "p1", code: "T1", name: "Task" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.project.findFirst).toHaveBeenCalledWith({ where: { id: "p1", companyId: "company-a" } });
    expect(db.projectTask.create).not.toHaveBeenCalled();
  });

  it("creates task after company-scoped project lookup", async () => {
    db.project.findFirst.mockResolvedValue({ id: "p1" });
    db.projectTask.create.mockResolvedValue({ id: "t1" });
    await expect(createProjectTask({ companyId: "company-a", projectId: "p1", code: " T1 ", name: " Task ", plannedHours: 5 })).resolves.toEqual({ id: "t1" });
    expect(db.project.findFirst).toHaveBeenCalledWith({ where: { id: "p1", companyId: "company-a" } });
    expect(db.projectTask.create).toHaveBeenCalledWith({ data: expect.objectContaining({ projectId: "p1", code: "T1", name: "Task", plannedHours: "5.00", status: "OPEN" }) });
  });

  it("rejects non-positive timesheet hours before writing", async () => {
    for (const hours of [0, -1]) {
      await expect(submitTimesheet({ companyId: "company-a", projectId: "p1", workDate: new Date(), hours })).rejects.toThrow("Jam harus > 0");
    }
    expect(db.timesheet.create).not.toHaveBeenCalled();
  });



  it("rejects expense for project outside company or closed", async () => {
    db.project.findFirst.mockResolvedValueOnce(null);
    await expect(addProjectExpense(expenseInput)).rejects.toMatchObject({ code: "NOT_FOUND" });
    db.project.findFirst.mockResolvedValueOnce({ id: "p1", status: "CLOSED", actualCost: "0" });
    await expect(addProjectExpense(expenseInput)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.project.findFirst).toHaveBeenLastCalledWith({ where: { id: "p1", companyId: "company-a" } });
    expect(db.projectExpense.create).not.toHaveBeenCalled();
  });


  it("rejects timesheet for project outside company before writing", async () => {
    db.project.findFirst.mockResolvedValue(null);
    await expect(submitTimesheet({ companyId: "company-a", projectId: "p1", workDate: new Date(), hours: 2 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.timesheet.create).not.toHaveBeenCalled();
  });

  it("rejects timesheet on closed project", async () => {
    db.project.findFirst.mockResolvedValue({ id: "p1", status: "CLOSED" });
    await expect(submitTimesheet({ companyId: "company-a", projectId: "p1", workDate: new Date(), hours: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.timesheet.create).not.toHaveBeenCalled();
  });

  it("rejects timesheet task outside project", async () => {
    db.project.findFirst.mockResolvedValue({ id: "p1", status: "OPEN" });
    db.projectTask.findFirst.mockResolvedValue(null);
    await expect(submitTimesheet({ companyId: "company-a", projectId: "p1", taskId: "t9", workDate: new Date(), hours: 2 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.timesheet.create).not.toHaveBeenCalled();
  });

  it("rejects expense amount <= 0 before writing", async () => {
    db.project.findFirst.mockResolvedValue({ id: "p1", status: "OPEN", actualCost: "0" });
    for (const amount of [0, -1]) {
      await expect(addProjectExpense({ ...expenseInput, amount })).rejects.toThrow("Nilai biaya harus > 0");
    }
    expect(db.projectExpense.create).not.toHaveBeenCalled();
  });

  it("updates company-scoped task fields", async () => {
    db.projectTask.findFirst.mockResolvedValue({ id: "t1", project: { status: "OPEN" } });
    db.projectTask.update.mockResolvedValue({ id: "t1", status: "OPEN" });
    await expect(updateProjectTask({ companyId: "company-a", taskId: "t1", name: " Renamed ", plannedHours: 20 })).resolves.toEqual({ id: "t1", status: "OPEN" });
    expect(db.projectTask.findFirst).toHaveBeenCalledWith({ where: { id: "t1", project: { companyId: "company-a" } }, include: { project: true } });
    expect(db.projectTask.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { name: "Renamed", plannedHours: "20.00", dueDate: undefined, status: undefined } });
  });

  it("closes task through company-scoped lookup", async () => {
    db.projectTask.findFirst.mockResolvedValue({ id: "t1", project: { status: "OPEN" } });
    db.projectTask.update.mockResolvedValue({ id: "t1", status: "CLOSED" });
    await expect(updateProjectTask({ companyId: "company-a", taskId: "t1", status: "CLOSED" })).resolves.toEqual({ id: "t1", status: "CLOSED" });
    expect(db.projectTask.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: expect.objectContaining({ status: "CLOSED" }) });
  });

  it("rejects task update outside company or on closed project", async () => {
    db.projectTask.findFirst.mockResolvedValueOnce(null);
    await expect(updateProjectTask({ companyId: "company-a", taskId: "t1", status: "CLOSED" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    db.projectTask.findFirst.mockResolvedValueOnce({ id: "t1", project: { status: "CLOSED" } });
    await expect(updateProjectTask({ companyId: "company-a", taskId: "t1", name: "X" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.projectTask.update).not.toHaveBeenCalled();
  });

  it("does not leak profitability for other company", async () => {
    db.project.findFirst.mockResolvedValue(null);
    await expect(getProjectProfitability("company-a", "p1")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "p1", companyId: "company-a" } }));
  });

});


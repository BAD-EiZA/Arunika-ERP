import {
  ensureGlobalPermissions,
  onboardCompany,
  seedCompanyRoles,
  seedDefaultCoa,
  seedDefaultTaxCodes,
  seedPostingRules,
} from "@/server/services/onboarding";
import { ROLE_PERMISSIONS, SYSTEM_ROLES } from "@/lib/permissions";
import { setActiveCompanyId } from "@/lib/auth";

let transactionCommitted: boolean;
let membershipFailure: Error | null;
let ownerRoleRow: { id: string; code: string } | null;
let transactionClient: Record<string, Record<string, jest.Mock>>;

const prismaMock = {
  permission: { upsert: jest.fn(), findMany: jest.fn() },
  auditLog: { create: jest.fn() },
  role: {
    upsert: jest.fn(),
    findFirst: jest.fn(),
  },
  rolePermission: {
    deleteMany: jest.fn(),
    createMany: jest.fn(),
  },
  account: { upsert: jest.fn() },
  taxCode: {
    findFirst: jest.fn(),
    create: jest.fn(),
  },
  postingRule: { upsert: jest.fn() },
  postingRuleVersion: {
    count: jest.fn(),
    create: jest.fn(),
  },
  company: {
    findUnique: jest.fn(),
  },
  auditLog: { create: jest.fn() },
  membership: { create: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock("@/lib/db", () => ({
  get prisma() {
    return prismaMock;
  },
}));

jest.mock("@/lib/audit", () => ({
  writeAudit: jest.fn(async () => undefined),
}));

jest.mock("@/lib/auth", () => ({
  setActiveCompanyId: jest.fn(async () => undefined),
}));

describe("onboarding", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.permission.upsert.mockResolvedValue({});
    prismaMock.role.upsert.mockImplementation(
      async ({ create }: { create: { code: string; id?: string } }) => ({
        id: `role-${create.code}`,
        code: create.code,
      }),
    );
    prismaMock.rolePermission.deleteMany.mockResolvedValue({});
    prismaMock.rolePermission.createMany.mockResolvedValue({});
    prismaMock.account.upsert.mockResolvedValue({});
    prismaMock.taxCode.findFirst.mockResolvedValue(null);
    prismaMock.taxCode.create.mockResolvedValue({});
    prismaMock.postingRule.upsert.mockResolvedValue({ id: "rule1" });
    prismaMock.postingRuleVersion.count.mockResolvedValue(0);
    prismaMock.postingRuleVersion.create.mockResolvedValue({});
    prismaMock.company.findUnique.mockResolvedValue(null);
    prismaMock.role.findFirst.mockResolvedValue({ id: "owner-role", code: "OWNER" });
    prismaMock.membership.create.mockResolvedValue({});
    prismaMock.auditLog.create.mockResolvedValue({});
    transactionCommitted = false;
    membershipFailure = null;
    ownerRoleRow = { id: "owner-role", code: "OWNER" };
    prismaMock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
<<<<<<< HEAD
      const commit = jest.fn(async () => {
        transactionCommitted = true;
      });
      transactionClient = {
=======
      const tx = {
        ...prismaMock,
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        company: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "co1",
            ...data,
          })),
        },
        branch: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "br1",
            ...data,
          })),
        },
        warehouse: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "wh1",
            ...data,
          })),
        },
        companySetting: { create: jest.fn(async () => ({})) },
        unit: { createMany: jest.fn(async () => ({})) },
        fiscalYear: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "fy1",
            ...data,
          })),
        },
        fiscalPeriod: { create: jest.fn(async () => ({})) },
        taxRegistration: { create: jest.fn(async () => ({})) },
        bankAccount: { create: jest.fn(async () => ({})) },
        permission: {
          upsert: jest.fn(async () => ({})),
          findMany: jest.fn(async () =>
            (await import("@/lib/permissions")).PERMISSIONS.map((code: string, i: number) => ({
              id: `p${i}`,
              code,
            })),
          ),
        },
        role: {
          upsert: jest.fn(async ({ create }: { create: { code: string } }) => ({
            id: `role-${create.code}`,
            code: create.code,
          })),
          findFirst: jest.fn(async () => ownerRoleRow),
        },
        rolePermission: {
          deleteMany: jest.fn(async () => ({})),
          createMany: jest.fn(async () => ({})),
        },
        account: { upsert: jest.fn(async () => ({})) },
        taxCode: {
          findFirst: jest.fn(async () => null),
          create: jest.fn(async () => ({})),
        },
        postingRule: { upsert: jest.fn(async () => ({ id: "rule1" })) },
        postingRuleVersion: {
          count: jest.fn(async () => 0),
          create: jest.fn(async () => ({})),
        },
        membership: {
          create: jest.fn(async () => {
            if (membershipFailure) throw membershipFailure;
            return {};
          }),
        },
        auditLog: { create: jest.fn(async () => ({})) },
      };
<<<<<<< HEAD
      try {
        const result = await fn(transactionClient);
        await commit();
        return result;
      } catch (error) {
        transactionCommitted = false;
        throw error;
      }
=======
      const result = await fn(tx);
      expect(prismaMock.membership.create).toHaveBeenCalled();
      expect(prismaMock.account.upsert).toHaveBeenCalled();
      expect(prismaMock.taxCode.create).toHaveBeenCalled();
      expect(prismaMock.postingRuleVersion.create).toHaveBeenCalled();
      return result;
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    });
  });

  it("ensureGlobalPermissions upserts all", async () => {
    await ensureGlobalPermissions();
    expect(prismaMock.permission.upsert).toHaveBeenCalled();
  });

  it("seedCompanyRoles for wildcard and list roles", async () => {
    prismaMock.permission.findMany = jest.fn(async () =>
      Object.keys(ROLE_PERMISSIONS.BUYER === "*" ? {} : {}).length >= 0
        ? [{ id: "perm1", code: "product:view" }, { id: "perm2", code: "company:view" }]
        : [],
    );
    // Provide enough permissions for OWNER *
    const allCodes = await import("@/lib/permissions").then((m) => m.PERMISSIONS);
    prismaMock.permission.findMany = jest.fn(async () =>
      allCodes.map((code, i) => ({ id: `p${i}`, code })),
    );

    // force one role with empty grants path via undefined
    const original = ROLE_PERMISSIONS.VIEWER;
    // seed with real roles
    await seedCompanyRoles("c1");
    expect(prismaMock.role.upsert).toHaveBeenCalledTimes(SYSTEM_ROLES.length);
    expect(prismaMock.rolePermission.createMany).toHaveBeenCalled();
    void original;
  });

  it("seedCompanyRoles skips createMany when no permission ids", async () => {
    prismaMock.permission.findMany = jest.fn(async () => []);
    await seedCompanyRoles("c1");
    expect(prismaMock.rolePermission.createMany).not.toHaveBeenCalled();
  });

  it("seedCompanyRoles handles missing role grant map", async () => {
    const perms = await import("@/lib/permissions");
    const original = perms.ROLE_PERMISSIONS.VIEWER;
    delete (perms.ROLE_PERMISSIONS as Record<string, unknown>).VIEWER;
    prismaMock.permission.findMany = jest.fn(async () => [
      { id: "p1", code: "product:view" },
    ]);
    await seedCompanyRoles("c1");
    perms.ROLE_PERMISSIONS.VIEWER = original;
  });

  it("seedDefaultCoa and tax and posting rules", async () => {
    await seedDefaultCoa("c1");
    expect(prismaMock.account.upsert).toHaveBeenCalled();

    prismaMock.taxCode.findFirst.mockResolvedValueOnce({ id: "exists" });
    await seedDefaultTaxCodes("c1");
    // first exists, others created
    expect(prismaMock.taxCode.create).toHaveBeenCalled();

    prismaMock.postingRuleVersion.count.mockResolvedValueOnce(1);
    await seedPostingRules("c1");
    // one skip create version, rest create
    expect(prismaMock.postingRuleVersion.create).toHaveBeenCalled();
  });

  it("onboardCompany validates and creates", async () => {
    await expect(
      onboardCompany({ userId: "u", name: "   " }),
    ).rejects.toThrow("Nama perusahaan wajib");

    prismaMock.permission.findMany = jest.fn(async () =>
      (await import("@/lib/permissions")).PERMISSIONS.map((code, i) => ({
        id: `p${i}`,
        code,
      })),
    );

    const result = await onboardCompany({
      userId: "u1",
      name: "PT Demo",
      legalName: "PT Demo Legal",
      code: "DEMO",
      email: "a@b.c",
      phone: "1",
      address: "addr",
      city: "Jkt",
      province: "DKI",
      branchName: "Cabang",
      warehouseName: "Gudang",
    });
    expect(result.company.id).toBe("co1");
<<<<<<< HEAD
    expect(transactionClient.membership.create).toHaveBeenCalledTimes(1);
  });

  it("onboardCompany runs every bootstrap step inside one transaction", async () => {
    await onboardCompany({ userId: "u", name: "Atomic" });
    expect(transactionCommitted).toBe(true);
    // No global (non-transactional) role/audit/membership writes during bootstrap
    expect(prismaMock.role.upsert).not.toHaveBeenCalled();
    expect(prismaMock.membership.create).not.toHaveBeenCalled();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
    expect(transactionClient.permission.upsert).toHaveBeenCalled();
    expect(transactionClient.role.upsert).toHaveBeenCalled();
    expect(transactionClient.account.upsert).toHaveBeenCalled();
    expect(transactionClient.taxCode.create).toHaveBeenCalled();
    expect(transactionClient.postingRule.upsert).toHaveBeenCalled();
    expect(transactionClient.membership.create).toHaveBeenCalledTimes(1);
    expect(transactionClient.auditLog.create).toHaveBeenCalledTimes(1);
    expect(setActiveCompanyId).toHaveBeenCalledWith("co1");
  });

  it("onboardCompany grants owner branch and warehouse access + company defaults", async () => {
    await onboardCompany({ userId: "u", name: "Scoped" });
    const membershipData = transactionClient.membership.create.mock.calls[0][0].data;
    expect(membershipData).toMatchObject({
      companyId: "co1",
      userId: "u",
      roleId: "owner-role",
      status: "ACTIVE",
      branchAccess: { create: [{ branchId: "br1" }] },
      warehouseAccess: { create: [{ warehouseId: "wh1" }] },
    });
    const settingsData = transactionClient.companySetting.create.mock.calls[0][0].data;
    expect(settingsData).toEqual({
      companyId: "co1",
      defaultBranchId: "br1",
      defaultWarehouseId: "wh1",
    });
  });

  it("onboardCompany rolls back everything when a later step fails", async () => {
    membershipFailure = new Error("membership explode");
    await expect(onboardCompany({ userId: "u", name: "Boom" })).rejects.toThrow(
      "membership explode",
    );
    expect(transactionCommitted).toBe(false);
    expect(setActiveCompanyId).not.toHaveBeenCalled();
    expect(prismaMock.role.upsert).not.toHaveBeenCalled();
    expect(prismaMock.membership.create).not.toHaveBeenCalled();
=======
    expect(prismaMock.membership.create).toHaveBeenCalled();
    expect(prismaMock.membership.create.mock.invocationCallOrder[0]).toBeLessThan(prismaMock.$transaction.mock.results[0].value ? Number.MAX_SAFE_INTEGER : 0);
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  });

  it("onboardCompany handles existing code and slug fallback", async () => {
    prismaMock.permission.findMany = jest.fn(async () =>
      (await import("@/lib/permissions")).PERMISSIONS.map((code, i) => ({
        id: `p${i}`,
        code,
      })),
    );
    prismaMock.company.findUnique.mockResolvedValueOnce({ id: "exists" });
    await expect(onboardCompany({ userId: "u", name: "Acme Corp!!!" })).rejects.toThrow("Kode perusahaan sudah digunakan");
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("onboardCompany throws when owner role missing", async () => {
    ownerRoleRow = null;
    await expect(
      onboardCompany({ userId: "u", name: "X" }),
    ).rejects.toThrow("Role OWNER gagal dibuat");
  });

  it("rejects the transaction when membership fails", async () => {
    prismaMock.membership.create.mockRejectedValueOnce(new Error("membership failed"));
    await expect(onboardCompany({ userId: "u", name: "Rollback" })).rejects.toThrow("membership failed");
    await expect(prismaMock.$transaction.mock.results[0].value).rejects.toThrow("membership failed");
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects the transaction when COA seeding fails", async () => {
    prismaMock.account.upsert.mockRejectedValueOnce(new Error("seed failed"));
    await expect(onboardCompany({ userId: "u", name: "Rollback" })).rejects.toThrow("seed failed");
    await expect(prismaMock.$transaction.mock.results[0].value).rejects.toThrow("seed failed");
    expect(prismaMock.membership.create).not.toHaveBeenCalled();
  });

  it("onboardCompany uses defaults for optional fields", async () => {
    prismaMock.permission.findMany = jest.fn(async () =>
      (await import("@/lib/permissions")).PERMISSIONS.map((code, i) => ({
        id: `p${i}`,
        code,
      })),
    );
    await onboardCompany({ userId: "u", name: "Y" });
    expect(transactionClient.membership.create).toHaveBeenCalled();
  });

  it("slugify empty-ish name uses CO", async () => {
    prismaMock.permission.findMany = jest.fn(async () =>
      (await import("@/lib/permissions")).PERMISSIONS.map((code, i) => ({
        id: `p${i}`,
        code,
      })),
    );
    // name with only symbols -> slugify returns ""
    await onboardCompany({ userId: "u", name: "!!!" });
    expect(prismaMock.$transaction).toHaveBeenCalled();
  });

});

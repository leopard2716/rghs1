import { describe, expect, it, vi } from "vitest";
import type { SupabaseRestClient } from "../../infrastructure/supabase-rest.client";
import { ApplicationRulesService } from "./application-rules.service";
import { TrackingService } from "./tracking.service";

const workspaceId = "36d3bc70-8739-49c3-bf51-fe4ed570cc8b";
const memberId = "6f20f129-5f73-4f1c-99a7-e381cb4b6ac9";
const authUserId = "12f253ea-6d0e-4a34-bdca-488a393dd7de";
const recordId = "9df4620e-5d19-4d48-90d2-2a08450b13c3";

describe("TrackingService deletion ownership", () => {
  it("permanently deletes a bid only through its workspace and creator member id", async () => {
    const supabase = trackingSupabase("bidder", "bid_records");
    const service = trackingService(supabase);

    await expect(service.deleteBid("rg-team", recordId, { id: authUserId })).resolves.toEqual({
      ok: true,
      bidId: recordId
    });

    expect(supabase.delete).toHaveBeenCalledWith("bid_records", {
      workspace_id: `eq.${workspaceId}`,
      id: `eq.${recordId}`,
      created_by_member_id: `eq.${memberId}`,
      deleted_at: "is.null"
    });
    expect(supabase.update).not.toHaveBeenCalled();
    expect(supabase.selectAll).not.toHaveBeenCalled();
  });

  it("soft-deletes an interview only through its workspace and creator member id", async () => {
    const supabase = trackingSupabase("interviewer", "interview_records");
    const service = trackingService(supabase);

    await expect(service.deleteInterview("rg-team", recordId, { id: authUserId })).resolves.toEqual(
      { ok: true, interviewId: recordId }
    );

    expect(supabase.update).toHaveBeenCalledWith(
      "interview_records",
      expect.any(Object),
      expect.objectContaining({
        workspace_id: `eq.${workspaceId}`,
        created_by_member_id: `eq.${memberId}`
      })
    );
  });

  it("soft-deletes only the profile row and preserves related history tables", async () => {
    const supabase = trackingSupabase("admin", "tracking_profiles");
    const service = trackingService(supabase);

    await service.deleteProfile("rg-team", recordId, { id: authUserId });

    expect(supabase.update).toHaveBeenCalledTimes(1);
    expect(supabase.update).toHaveBeenCalledWith(
      "tracking_profiles",
      expect.any(Object),
      expect.objectContaining({
        workspace_id: `eq.${workspaceId}`,
        id: `eq.${recordId}`
      })
    );
    expect(supabase.delete).not.toHaveBeenCalled();
  });

  it("lets a tenant admin update profile details in the workspace", async () => {
    const supabase = profileUpdateSupabase();
    const service = new TrackingService(supabase as unknown as SupabaseRestClient);

    await expect(
      service.updateProfile(
        "rg-team",
        recordId,
        { id: authUserId },
        {
          name: "Alex Smith",
          firstName: "Alex",
          lastName: "Smith",
          gender: "man",
          dateOfBirth: "1992-03-04",
          email: "alex@example.com",
          phoneNumber: "+1 555 100 2000",
          country: "United States",
          careerExperiences: [
            {
              companyName: "Acme",
              companyLocation: "Remote",
              dateFrom: "2020-01-01"
            }
          ],
          resumeTailoringNote: "Focus on platform work."
        }
      )
    ).resolves.toMatchObject({
      profile: {
        id: recordId,
        name: "Alex Smith",
        firstName: "Alex",
        careerExperiences: [{ companyName: "Acme" }]
      }
    });

    expect(supabase.update).toHaveBeenCalledWith(
      "tracking_profiles",
      expect.objectContaining({
        name: "Alex Smith",
        first_name: "Alex",
        last_name: "Smith",
        gender: "man",
        date_of_birth: "1992-03-04",
        email: "alex@example.com",
        phone_number: "+1 555 100 2000",
        country: "United States",
        career_experiences: [
          {
            companyName: "Acme",
            companyLocation: "Remote",
            dateFrom: "2020-01-01",
            dateTo: null
          }
        ],
        resume_tailoring_note: "Focus on platform work.",
        updated_at: expect.any(String)
      }),
      {
        workspace_id: `eq.${workspaceId}`,
        id: `eq.${recordId}`,
        deleted_at: "is.null"
      }
    );
  });

  it("lets a tenant admin soft-delete any job record in the workspace", async () => {
    const supabase = trackingSupabase(
      "admin",
      "job_records",
      "9df4620e-5d19-4d48-90d2-2a08450b13c4"
    );
    const service = trackingService(supabase);

    await expect(service.deleteJob("rg-team", recordId, { id: authUserId })).resolves.toEqual({
      ok: true,
      jobRecordId: recordId
    });

    expect(supabase.update).toHaveBeenCalledWith(
      "job_records",
      expect.objectContaining({
        deleted_at: expect.any(String),
        updated_at: expect.any(String)
      }),
      {
        workspace_id: `eq.${workspaceId}`,
        id: `eq.${recordId}`,
        deleted_at: "is.null"
      }
    );
    expect(supabase.delete).not.toHaveBeenCalled();
  });

  it("lets a tenant admin soft-delete any payment record in the workspace", async () => {
    const supabase = trackingSupabase(
      "admin",
      "payment_records",
      "9df4620e-5d19-4d48-90d2-2a08450b13c4"
    );
    const service = trackingService(supabase);

    await expect(service.deletePayment("rg-team", recordId, { id: authUserId })).resolves.toEqual({
      ok: true,
      paymentRecordId: recordId
    });

    expect(supabase.update).toHaveBeenCalledWith(
      "payment_records",
      expect.objectContaining({
        deleted_at: expect.any(String),
        updated_at: expect.any(String)
      }),
      {
        workspace_id: `eq.${workspaceId}`,
        id: `eq.${recordId}`,
        deleted_at: "is.null"
      }
    );
    expect(supabase.delete).not.toHaveBeenCalled();
  });

  it("rejects bid deletion without admin or bidder role", async () => {
    const supabase = trackingSupabase("interviewer", "bid_records");
    const service = trackingService(supabase);

    await expect(service.deleteBid("rg-team", recordId, { id: authUserId })).rejects.toMatchObject({
      code: "workspace_role_required"
    });
    expect(supabase.update).not.toHaveBeenCalled();
  });

  it("rejects bid deletion when another workspace member created it", async () => {
    const supabase = trackingSupabase(
      "bidder",
      "bid_records",
      "9df4620e-5d19-4d48-90d2-2a08450b13c4"
    );
    const service = trackingService(supabase);

    await expect(service.deleteBid("rg-team", recordId, { id: authUserId })).rejects.toMatchObject({
      code: "bid_record_owner_required"
    });
    expect(supabase.update).not.toHaveBeenCalled();
  });

  it("rejects interview deletion when another workspace member created it", async () => {
    const supabase = trackingSupabase(
      "interviewer",
      "interview_records",
      "9df4620e-5d19-4d48-90d2-2a08450b13c4"
    );
    const service = trackingService(supabase);

    await expect(
      service.deleteInterview("rg-team", recordId, { id: authUserId })
    ).rejects.toMatchObject({
      code: "interview_record_owner_required"
    });
    expect(supabase.update).not.toHaveBeenCalled();
  });
});

describe("TrackingService payment notifications", () => {
  it("notifies each allocated user with the amount marked paid to them", async () => {
    const paymentOneId = "9df4620e-5d19-4d48-90d2-2a08450b13c4";
    const paymentTwoId = "9df4620e-5d19-4d48-90d2-2a08450b13c5";
    const supabase = payPendingPaymentsSupabase(paymentOneId, paymentTwoId);
    const service = new TrackingService(supabase as unknown as SupabaseRestClient);

    await expect(
      service.payPendingPayments(
        "rg-team",
        { id: authUserId },
        { paymentRecordIds: [paymentOneId, paymentTwoId] }
      )
    ).resolves.toEqual({ paid: 2 });

    const notificationInsert = supabase.insert.mock.calls.find(
      ([table]) => table === "notifications"
    );
    expect(notificationInsert?.[1]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          recipient_auth_user_id: "46f7256a-d1cb-4ee3-a8f9-36899fce62a1",
          title: "Payment marked paid",
          message: "Workspace Admin marked $6,500.00 as paid to you.",
          action_url: "/rg-team/payments",
          entity_type: "payment_record",
          entity_id: null,
          metadata: expect.objectContaining({
            amount: 6500,
            paymentRecordIds: [paymentOneId, paymentTwoId],
            paidByMemberId: memberId
          })
        }),
        expect.objectContaining({
          recipient_auth_user_id: "e96819e1-6c28-4f15-84e9-14a66de27b13",
          title: "Payment marked paid",
          message: "Workspace Admin marked $4,500.00 as paid to you.",
          action_url: "/rg-team/payments",
          entity_type: "payment_record",
          entity_id: null,
          metadata: expect.objectContaining({
            amount: 4500,
            paymentRecordIds: [paymentOneId, paymentTwoId],
            paidByMemberId: memberId
          })
        })
      ])
    );
    expect(notificationInsert?.[1]).toHaveLength(2);
    expect(supabase.insert).toHaveBeenCalledWith(
      "audit_logs",
      expect.arrayContaining([
        expect.objectContaining({
          action: "tracking.payment.paid",
          metadata: { count: 2 }
        })
      ])
    );
  });
});

describe("TrackingService payment ledger", () => {
  it("lists selected-user job allocations with custom income and outcome records", async () => {
    const selectedMemberId = "3c8ce1f7-cb3f-43b4-90e8-0b79a127c8b1";
    const supabase = paymentLedgerSupabase(selectedMemberId);
    const service = new TrackingService(supabase as unknown as SupabaseRestClient);

    await expect(
      service.paymentLedger(
        "rg-team",
        { id: authUserId },
        {
          memberId: selectedMemberId,
          dateFrom: "2026-06-01T00:00:00.000Z",
          dateTo: "2026-07-01T00:00:00.000Z"
        }
      )
    ).resolves.toMatchObject({
      selectedMemberId,
      members: [
        { id: selectedMemberId, name: "Frank" },
        { id: memberId, name: "Workspace Admin" }
      ],
      records: [
        {
          source: "custom",
          customRecordId: "4e1ed24a-a4ab-4eca-bc30-9abf781d73a1",
          jobName: "Adjustment",
          sourceDetail: "Custom outcome",
          amount: 75,
          direction: "outcome",
          canEdit: true,
          canDelete: true
        },
        {
          source: "job",
          jobName: "Platform Engineer",
          sourceDetail: "Job payment: Bidder allocation",
          company: "Acme",
          amount: 200,
          direction: "income",
          canEdit: false,
          canDelete: false
        },
        {
          source: "job",
          jobName: "Platform Engineer",
          sourceDetail: "Job payment: Worker allocation",
          company: "Acme",
          amount: 300,
          direction: "income",
          canEdit: false,
          canDelete: false
        }
      ]
    });
  });
});

describe("TrackingService profile filtering", () => {
  it("includes active interview references on bid list records", async () => {
    const supabase = listBidsWithReferenceInterviewsSupabase();
    const service = new TrackingService(supabase as unknown as SupabaseRestClient);

    await expect(
      service.listBids(
        "rg-team",
        { id: authUserId },
        {
          page: 1,
          pageSize: 20,
          sortBy: "datetime",
          sortDirection: "desc"
        }
      )
    ).resolves.toMatchObject({
      bids: [
        {
          id: recordId,
          referenceInterviews: [
            {
              id: "9df4620e-5d19-4d48-90d2-2a08450b13c4",
              bidId: recordId,
              profileName: "Frank",
              step: "HR Interview",
              interviewer: {
                id: memberId,
                name: "Workspace Member"
              }
            }
          ]
        }
      ]
    });
  });

  it("filters and paginates a heavily used profile in the database", async () => {
    const profileId = "5c6757ac-ef52-40e3-a875-c5c0bf2a1e75";
    const supabase = listBidsSupabase(profileId);
    const service = new TrackingService(supabase as unknown as SupabaseRestClient);

    await expect(
      service.listBids(
        "rg-team",
        { id: authUserId },
        {
          page: 251,
          pageSize: 20,
          profileId,
          status: "applied",
          sortBy: "datetime",
          sortDirection: "desc"
        }
      )
    ).resolves.toMatchObject({
      bids: [{ id: recordId }],
      pagination: { page: 251, total: 5001 }
    });

    expect(
      supabase.selectPage.mock.calls.filter(
        ([, , filters]) => filters["bid_record_profiles.profile_id"]
      )
    ).toEqual([
      [
        "bid_records",
        expect.stringContaining("bid_record_profiles!inner(profile_id)"),
        expect.objectContaining({
          workspace_id: `eq.${workspaceId}`,
          applied_at: "not.is.null",
          "bid_record_profiles.profile_id": `eq.${profileId}`
        }),
        { limit: 20, offset: 5000, order: "bid_at.desc,id.desc" }
      ]
    ]);
    expect(supabase.selectPage.mock.calls.some(([, , filters]) => filters.profile_id)).toBe(false);
    expect(
      supabase.select.mock.calls.some(
        ([table, , filters]) => table === "bid_records" && filters?.id
      )
    ).toBe(false);
  });
});

describe("TrackingService dashboard pagination", () => {
  it("loads bids beyond the Supabase row cap before resolving interview relationships", async () => {
    const supabase = dashboardSupabase(1001);
    const service = new TrackingService(supabase as unknown as SupabaseRestClient);

    await expect(
      service.dashboard(
        "rg-team",
        { id: authUserId },
        {
          from: "2026-01-01T00:00:00.000Z",
          to: "2027-01-01T00:00:00.000Z",
          todayFrom: "2026-06-23T00:00:00.000Z",
          todayTo: "2026-06-24T00:00:00.000Z",
          timeZone: "UTC"
        }
      )
    ).resolves.toMatchObject({
      summary: {
        totalBids: 1001,
        totalInterviews: 1
      }
    });

    expect(supabase.selectAll).toHaveBeenCalledWith(
      "bid_records",
      expect.any(String),
      { workspace_id: `eq.${workspaceId}` },
      { order: "id.asc" }
    );
  });
});

function trackingService(supabase: ReturnType<typeof trackingSupabase>) {
  return new TrackingService(supabase as unknown as SupabaseRestClient);
}

function trackingSupabase(roleKey: string, updatedTable: string, recordOwnerMemberId = memberId) {
  return {
    rpc: vi.fn(async () => []),
    selectAll: vi.fn(async () => []),
    select: vi.fn(async (table: string) => {
      if (table === "workspaces") {
        return [
          {
            id: workspaceId,
            name: "RG Team",
            slug: "rg-team",
            status: "active",
            created_at: "2026-06-18T00:00:00.000Z"
          }
        ];
      }
      if (table === "workspace_members") {
        return [
          {
            id: memberId,
            workspace_id: workspaceId,
            auth_user_id: authUserId,
            display_name: "Workspace Member",
            email: "member@example.com",
            status: "active",
            created_at: "2026-06-18T00:00:00.000Z",
            updated_at: "2026-06-18T00:00:00.000Z",
            deleted_at: null
          }
        ];
      }
      if (table === "workspace_roles") {
        return [
          {
            id: "role-1",
            workspace_id: workspaceId,
            name: roleKey,
            key: roleKey,
            system: true,
            deleted_at: null
          }
        ];
      }
      if (table === "workspace_member_roles") {
        return [
          {
            workspace_id: workspaceId,
            member_id: memberId,
            role_id: "role-1"
          }
        ];
      }
      if (table === updatedTable) {
        return [
          {
            id: recordId,
            workspace_id: workspaceId,
            created_by_member_id: recordOwnerMemberId,
            company: "Acme",
            status: "pending",
            created_at: "2026-06-18T00:00:00.000Z",
            updated_at: "2026-06-18T00:00:00.000Z",
            deleted_at: null
          }
        ];
      }
      return [];
    }),
    update: vi.fn(async (table: string) => {
      if (table !== updatedTable) {
        return [];
      }
      return [
        {
          id: recordId,
          workspace_id: workspaceId,
          created_by_member_id: memberId,
          status: "pending",
          created_at: "2026-06-18T00:00:00.000Z",
          updated_at: "2026-06-18T00:00:00.000Z",
          deleted_at: "2026-06-18T01:00:00.000Z"
        }
      ];
    }),
    insert: vi.fn(async () => []),
    delete: vi.fn(async () => [{ id: recordId }])
  };
}

function profileUpdateSupabase() {
  const adminMember = {
    id: memberId,
    workspace_id: workspaceId,
    auth_user_id: authUserId,
    display_name: "Workspace Admin",
    email: "admin@example.com",
    status: "active",
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };

  return {
    select: vi.fn(async (table: string) => {
      if (table === "workspaces") {
        return [
          {
            id: workspaceId,
            name: "RG Team",
            slug: "rg-team",
            status: "active",
            created_at: "2026-06-18T00:00:00.000Z"
          }
        ];
      }
      if (table === "workspace_members") {
        return [adminMember];
      }
      if (table === "workspace_roles") {
        return [
          {
            id: "role-admin",
            workspace_id: workspaceId,
            name: "Admin",
            key: "admin",
            system: true,
            deleted_at: null
          }
        ];
      }
      if (table === "workspace_member_roles") {
        return [{ workspace_id: workspaceId, member_id: memberId, role_id: "role-admin" }];
      }
      if (table === "tracking_profiles") {
        return [];
      }
      return [];
    }),
    update: vi.fn(async (table: string, values: Record<string, unknown>) => {
      if (table !== "tracking_profiles") {
        return [];
      }
      return [
        {
          id: recordId,
          workspace_id: workspaceId,
          ...values,
          created_by_member_id: memberId,
          created_at: "2026-06-18T00:00:00.000Z",
          updated_at: values.updated_at,
          deleted_at: null
        }
      ];
    }),
    insert: vi.fn(async () => []),
    delete: vi.fn(async () => [])
  };
}

function payPendingPaymentsSupabase(paymentOneId: string, paymentTwoId: string) {
  const paidMemberOne = {
    id: "3c8ce1f7-cb3f-43b4-90e8-0b79a127c8b1",
    workspace_id: workspaceId,
    auth_user_id: "46f7256a-d1cb-4ee3-a8f9-36899fce62a1",
    display_name: "Frank",
    email: "frank@example.com",
    status: "active",
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const paidMemberTwo = {
    id: "45a54997-19e0-42e8-9f1d-8eaaeb1c3b60",
    workspace_id: workspaceId,
    auth_user_id: "e96819e1-6c28-4f15-84e9-14a66de27b13",
    display_name: "Noah",
    email: "noah@example.com",
    status: "active",
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const adminMember = {
    id: memberId,
    workspace_id: workspaceId,
    auth_user_id: authUserId,
    display_name: "Workspace Admin",
    email: "admin@example.com",
    status: "active",
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const payments = [
    paymentRow(paymentOneId, {
      bidderMemberId: paidMemberTwo.id,
      callerMemberId: paidMemberOne.id,
      workerMemberId: paidMemberOne.id,
      paymentManagerMemberId: paidMemberOne.id,
      bidderAmount: 250,
      callerAmount: 1125,
      workerAmount: 1000,
      paymentManagerAmount: 125,
      paymentAmount: 2500
    }),
    paymentRow(paymentTwoId, {
      bidderMemberId: paidMemberTwo.id,
      callerMemberId: paidMemberOne.id,
      workerMemberId: paidMemberTwo.id,
      paymentManagerMemberId: paidMemberOne.id,
      bidderAmount: 850,
      callerAmount: 3825,
      workerAmount: 3400,
      paymentManagerAmount: 425,
      paymentAmount: 8500
    })
  ];
  const insert = vi.fn(async (_table: string, _rows: unknown[]) => []);

  return {
    select: vi.fn(async (table: string, _fields?: string, filters?: Record<string, string>) => {
      if (table === "workspaces") {
        return [
          {
            id: workspaceId,
            name: "RG Team",
            slug: "rg-team",
            status: "active",
            created_at: "2026-06-18T00:00:00.000Z"
          }
        ];
      }
      if (table === "workspace_members") {
        if (filters?.auth_user_id === `eq.${authUserId}`) {
          return [adminMember];
        }
        if (filters?.id?.startsWith("in.")) {
          return [paidMemberOne, paidMemberTwo];
        }
        if (filters?.auth_user_id?.startsWith("in.")) {
          return [paidMemberOne, paidMemberTwo];
        }
        return [];
      }
      if (table === "workspace_roles") {
        return [
          {
            id: "role-admin",
            workspace_id: workspaceId,
            name: "Admin",
            key: "admin",
            system: true,
            deleted_at: null
          }
        ];
      }
      if (table === "workspace_member_roles") {
        return [{ workspace_id: workspaceId, member_id: memberId, role_id: "role-admin" }];
      }
      if (table === "payment_records") {
        return payments;
      }
      return [];
    }),
    update: vi.fn(async (table: string) => {
      if (table === "payment_records") {
        return payments.map((payment) => ({
          ...payment,
          status: "paid" as const,
          paid_by_member_id: memberId,
          paid_at: "2026-06-18T01:00:00.000Z"
        }));
      }
      return [];
    }),
    insert,
    delete: vi.fn(async () => [])
  };
}

function paymentLedgerSupabase(selectedMemberId: string) {
  const marketId = "a79a47ef-bf8c-4821-8b31-ff5200fd5061";
  const bidId = "5c6757ac-ef52-40e3-a875-c5c0bf2a1e75";
  const jobRecordId = "90107d6c-14e5-4a21-aace-8790384ab326";
  const adminMember = {
    id: memberId,
    workspace_id: workspaceId,
    auth_user_id: authUserId,
    display_name: "Workspace Admin",
    email: "admin@example.com",
    status: "active",
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const selectedMember = {
    id: selectedMemberId,
    workspace_id: workspaceId,
    auth_user_id: "46f7256a-d1cb-4ee3-a8f9-36899fce62a1",
    display_name: "Frank",
    email: "frank@example.com",
    status: "active",
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const market = {
    id: marketId,
    workspace_id: workspaceId,
    market_key: "us",
    name: "US Job Market",
    system: true,
    created_by_member_id: null,
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const bid = {
    id: bidId,
    workspace_id: workspaceId,
    job_market_id: marketId,
    job_title: "Platform Engineer",
    company: "Acme",
    job_link: "https://example.com/job",
    bid_at: "2026-06-18T00:00:00.000Z",
    job_description: null,
    created_by_member_id: memberId,
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const job = {
    id: jobRecordId,
    workspace_id: workspaceId,
    bid_id: bidId,
    bidder_member_id: selectedMemberId,
    caller_member_id: memberId,
    worker_member_id: selectedMemberId,
    payment_handler_member_id: memberId,
    bidder_rate: 30,
    caller_rate: 10,
    worker_rate: 60,
    discount_rate: 0,
    created_by_member_id: memberId,
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const payment = {
    ...paymentRow("3b12c73b-64a0-4249-9f52-88afd27c6b33", {
      bidderMemberId: selectedMemberId,
      callerMemberId: memberId,
      workerMemberId: selectedMemberId,
      paymentManagerMemberId: memberId,
      bidderAmount: 200,
      callerAmount: 100,
      workerAmount: 300,
      paymentManagerAmount: 50,
      paymentAmount: 650
    }),
    job_record_id: jobRecordId
  };
  const customRecords = [
    {
      id: "4e1ed24a-a4ab-4eca-bc30-9abf781d73a1",
      workspace_id: workspaceId,
      member_id: selectedMemberId,
      name: "Adjustment",
      amount: 75,
      direction: "outcome" as const,
      created_by_member_id: memberId,
      recorded_at: "2026-06-20T00:00:00.000Z",
      created_at: "2026-06-20T00:00:00.000Z",
      updated_at: "2026-06-20T00:00:00.000Z",
      deleted_at: null
    },
    {
      id: "5e1ed24a-a4ab-4eca-bc30-9abf781d73a2",
      workspace_id: workspaceId,
      member_id: selectedMemberId,
      name: "Old adjustment",
      amount: 125,
      direction: "income" as const,
      created_by_member_id: memberId,
      recorded_at: "2026-05-20T00:00:00.000Z",
      created_at: "2026-05-20T00:00:00.000Z",
      updated_at: "2026-05-20T00:00:00.000Z",
      deleted_at: null
    }
  ];

  const select = vi.fn(async (table: string, fields?: string, filters?: Record<string, string>) => {
    if (table === "workspaces") {
      return [
        {
          id: workspaceId,
          name: "RG Team",
          slug: "rg-team",
          status: "active",
          created_at: "2026-06-18T00:00:00.000Z"
        }
      ];
    }
    if (table === "workspace_members") {
      if (filters?.auth_user_id === `eq.${authUserId}`) {
        return [adminMember];
      }
      if (filters?.id === `in.(${selectedMemberId})`) {
        return [selectedMember];
      }
      return [adminMember, selectedMember];
    }
    if (table === "workspace_roles") {
      return [
        {
          id: "role-admin",
          workspace_id: workspaceId,
          name: "Admin",
          key: "admin",
          system: true,
          deleted_at: null
        }
      ];
    }
    if (table === "workspace_member_roles") {
      return [{ workspace_id: workspaceId, member_id: memberId, role_id: "role-admin" }];
    }
    if (table === "tracking_job_markets") {
      return [market];
    }
    if (table === "bid_records" && fields === "job_market_id") {
      return [];
    }
    return [];
  });

  return {
    select,
    selectAll: vi.fn(async (table: string) => {
      if (table === "workspace_members") return [adminMember, selectedMember];
      if (table === "payment_records") return [payment];
      if (table === "custom_payment_records") return customRecords;
      if (table === "job_records") return [job];
      if (table === "tracking_profiles") return [];
      if (table === "bid_records") return [bid];
      return [];
    }),
    selectPage: vi.fn(async (table: string) => {
      if (table === "bid_record_profiles" || table === "bid_records") {
        return { records: [], total: 0 };
      }
      return { records: [], total: 0 };
    }),
    update: vi.fn(async () => []),
    insert: vi.fn(async () => []),
    delete: vi.fn(async () => [])
  };
}

function paymentRow(
  id: string,
  input: {
    bidderMemberId: string;
    callerMemberId: string;
    workerMemberId: string;
    paymentManagerMemberId: string;
    bidderAmount: number;
    callerAmount: number;
    workerAmount: number;
    paymentManagerAmount: number;
    paymentAmount: number;
  }
) {
  return {
    id,
    workspace_id: workspaceId,
    job_record_id: "90107d6c-14e5-4a21-aace-8790384ab326",
    payment_amount: input.paymentAmount,
    bidder_member_id: input.bidderMemberId,
    caller_member_id: input.callerMemberId,
    worker_member_id: input.workerMemberId,
    payment_manager_member_id: input.paymentManagerMemberId,
    bidder_amount: input.bidderAmount,
    caller_amount: input.callerAmount,
    worker_amount: input.workerAmount,
    payment_manager_amount: input.paymentManagerAmount,
    status: "pending" as const,
    created_by_member_id: memberId,
    paid_by_member_id: null,
    paid_at: null,
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
}

function listBidsWithReferenceInterviewsSupabase() {
  const profileId = "5c6757ac-ef52-40e3-a875-c5c0bf2a1e75";
  const marketId = "a79a47ef-bf8c-4821-8b31-ff5200fd5061";
  const bidRow = {
    id: recordId,
    workspace_id: workspaceId,
    created_by_member_id: memberId,
    job_title: "Platform Engineer",
    company: "Acme",
    job_link: "https://example.com/job",
    bid_at: "2026-06-23T12:00:00.000Z",
    job_description: null,
    job_market_id: marketId,
    created_at: "2026-06-23T12:00:00.000Z",
    updated_at: "2026-06-23T12:00:00.000Z",
    deleted_at: null
  };
  const profile = {
    id: profileId,
    workspace_id: workspaceId,
    name: "Frank",
    created_by_member_id: memberId,
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const member = {
    id: memberId,
    workspace_id: workspaceId,
    auth_user_id: authUserId,
    display_name: "Workspace Member",
    email: "member@example.com",
    status: "active",
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const interview = {
    id: "9df4620e-5d19-4d48-90d2-2a08450b13c4",
    workspace_id: workspaceId,
    bid_id: recordId,
    profile_id: profileId,
    created_by_member_id: memberId,
    step: "HR Interview",
    start_at: "2026-06-24T13:00:00.000Z",
    end_at: "2026-06-24T14:00:00.000Z",
    time_zone: "UTC",
    interview_link: "https://example.com/interview",
    notes: "Prep notes",
    created_at: "2026-06-23T13:00:00.000Z",
    updated_at: "2026-06-23T13:00:00.000Z",
    deleted_at: null
  };

  const select = vi.fn(async (table: string) => {
    if (table === "workspaces") {
      return [
        {
          id: workspaceId,
          name: "RG Team",
          slug: "rg-team",
          status: "active",
          created_at: "2026-06-18T00:00:00.000Z"
        }
      ];
    }
    if (table === "workspace_members") {
      return [member];
    }
    if (table === "workspace_roles") {
      return [
        {
          id: "role-1",
          workspace_id: workspaceId,
          name: "Bidder",
          key: "bidder",
          system: true,
          deleted_at: null
        }
      ];
    }
    if (table === "workspace_member_roles") {
      return [{ workspace_id: workspaceId, member_id: memberId, role_id: "role-1" }];
    }
    if (table === "tracking_job_markets") {
      return [
        {
          id: marketId,
          workspace_id: workspaceId,
          market_key: "us",
          name: "US Job Market",
          system: true,
          created_by_member_id: null,
          created_at: "2026-06-18T00:00:00.000Z",
          updated_at: "2026-06-18T00:00:00.000Z",
          deleted_at: null
        }
      ];
    }
    if (table === "bid_records") {
      return [bidRow];
    }
    return [];
  });

  return {
    select,
    selectAll: vi.fn(async (table: string) => {
      if (table === "tracking_profiles") {
        return [profile];
      }
      if (table === "workspace_members") {
        return [member];
      }
      return [];
    }),
    selectPage: vi.fn(async (table: string, fields: string, _filters: Record<string, string>) => {
      if (table === "bid_records" && fields === "job_market_id") {
        return { records: [{ job_market_id: marketId }], total: 1 };
      }
      if (table === "bid_records") {
        return { records: [bidRow], total: 1 };
      }
      if (table === "bid_record_profiles") {
        return {
          records: [
            {
              workspace_id: workspaceId,
              bid_id: recordId,
              profile_id: profileId,
              resume: null,
              created_at: "2026-06-23T12:00:00.000Z"
            }
          ],
          total: 1
        };
      }
      if (table === "interview_records") {
        return { records: [interview], total: 1 };
      }
      return { records: [], total: 0 };
    }),
    update: vi.fn(async () => []),
    insert: vi.fn(async () => []),
    delete: vi.fn(async () => [])
  };
}

function listBidsSupabase(profileId: string) {
  const select = vi.fn(
    async (table: string, _fields?: string, _filters?: Record<string, string>) => {
      if (table === "workspaces") {
        return [
          {
            id: workspaceId,
            name: "RG Team",
            slug: "rg-team",
            status: "active",
            created_at: "2026-06-18T00:00:00.000Z"
          }
        ];
      }
      if (table === "workspace_members") {
        return [
          {
            id: memberId,
            workspace_id: workspaceId,
            auth_user_id: authUserId,
            display_name: "Workspace Member",
            email: "member@example.com",
            status: "active",
            created_at: "2026-06-18T00:00:00.000Z",
            updated_at: "2026-06-18T00:00:00.000Z",
            deleted_at: null
          }
        ];
      }
      if (table === "workspace_roles") {
        return [
          {
            id: "role-1",
            workspace_id: workspaceId,
            name: "Bidder",
            key: "bidder",
            system: true,
            deleted_at: null
          }
        ];
      }
      if (table === "workspace_member_roles") {
        return [{ workspace_id: workspaceId, member_id: memberId, role_id: "role-1" }];
      }
      if (table === "tracking_profiles") {
        return [
          {
            id: profileId,
            workspace_id: workspaceId,
            name: "Frank",
            created_by_member_id: memberId,
            created_at: "2026-06-18T00:00:00.000Z",
            updated_at: "2026-06-18T00:00:00.000Z",
            deleted_at: null
          }
        ];
      }
      if (table === "tracking_job_markets") {
        return [
          {
            id: "a79a47ef-bf8c-4821-8b31-ff5200fd5061",
            workspace_id: workspaceId,
            market_key: "us",
            name: "US Job Market",
            system: true,
            created_by_member_id: null,
            created_at: "2026-06-18T00:00:00.000Z",
            updated_at: "2026-06-18T00:00:00.000Z",
            deleted_at: null
          }
        ];
      }
      return [];
    }
  );

  return {
    select,
    selectAll: select,
    selectPage: vi.fn(
      async (
        table: string,
        _fields: string,
        filters: Record<string, string>,
        _options: { offset: number; limit: number }
      ) => {
        if (
          table === "bid_records" &&
          filters["bid_record_profiles.profile_id"] === `eq.${profileId}`
        ) {
          return {
            records: [
              {
                id: recordId,
                company: "Acme",
                job_title: "Engineer",
                job_market_id: "a79a47ef-bf8c-4821-8b31-ff5200fd5061",
                bid_at: "2026-06-18T00:00:00.000Z",
                applied_at: "2026-06-18T00:00:00.000Z",
                created_by_member_id: memberId
              }
            ],
            total: 5001
          };
        }
        return { records: [], total: 0 };
      }
    ),
    update: vi.fn(async () => []),
    insert: vi.fn(async () => []),
    delete: vi.fn(async () => [])
  };
}

function dashboardSupabase(bidCount: number) {
  const profileId = "5c6757ac-ef52-40e3-a875-c5c0bf2a1e75";
  const marketId = "a79a47ef-bf8c-4821-8b31-ff5200fd5061";
  const bidRows = Array.from({ length: bidCount }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    workspace_id: workspaceId,
    created_by_member_id: memberId,
    job_title: `Engineer ${index}`,
    company: `Company ${index}`,
    job_link: null,
    bid_at: "2026-06-23T12:00:00.000Z",
    job_description: null,
    job_market_id: marketId,
    created_at: "2026-06-23T12:00:00.000Z",
    updated_at: "2026-06-23T12:00:00.000Z",
    deleted_at: null
  }));
  const lastBid = bidRows.at(-1);
  if (!lastBid) {
    throw new Error("Dashboard pagination test requires at least one bid.");
  }
  const profile = {
    id: profileId,
    workspace_id: workspaceId,
    name: "Frank",
    created_by_member_id: memberId,
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const member = {
    id: memberId,
    workspace_id: workspaceId,
    auth_user_id: authUserId,
    display_name: "Workspace Member",
    email: "member@example.com",
    status: "active",
    created_at: "2026-06-18T00:00:00.000Z",
    updated_at: "2026-06-18T00:00:00.000Z",
    deleted_at: null
  };
  const select = vi.fn(async (table: string) => {
    if (table === "workspaces") {
      return [
        {
          id: workspaceId,
          name: "RG Team",
          slug: "rg-team",
          status: "active",
          created_at: "2026-06-18T00:00:00.000Z"
        }
      ];
    }
    if (table === "workspace_members") {
      return [member];
    }
    if (table === "workspace_roles") {
      return [];
    }
    if (table === "workspace_member_roles") {
      return [];
    }
    if (table === "tracking_job_markets") {
      return [
        {
          id: marketId,
          workspace_id: workspaceId,
          market_key: "us",
          name: "US Job Market",
          system: true,
          created_by_member_id: null,
          created_at: "2026-06-18T00:00:00.000Z",
          updated_at: "2026-06-18T00:00:00.000Z",
          deleted_at: null
        }
      ];
    }
    if (table === "bid_records") {
      return bidRows.slice(0, 1000);
    }
    return [];
  });
  const selectAll = vi.fn(async (table: string) => {
    if (table === "tracking_profiles") {
      return [profile];
    }
    if (table === "workspace_members") {
      return [member];
    }
    if (table === "bid_records") {
      return bidRows;
    }
    if (table === "interview_records") {
      return [
        {
          id: "9df4620e-5d19-4d48-90d2-2a08450b13c3",
          workspace_id: workspaceId,
          bid_id: lastBid.id,
          profile_id: profileId,
          created_by_member_id: memberId,
          step: "screening",
          start_at: "2026-06-23T13:00:00.000Z",
          end_at: "2026-06-23T14:00:00.000Z",
          time_zone: "UTC",
          interview_link: null,
          notes: null,
          created_at: "2026-06-23T13:00:00.000Z",
          updated_at: "2026-06-23T13:00:00.000Z",
          deleted_at: null
        }
      ];
    }
    return [];
  });

  return {
    select,
    selectAll,
    selectPage: vi.fn(async (table: string) => {
      if (table === "bid_record_profiles") {
        return {
          records: bidRows.map((bid) => ({
            workspace_id: workspaceId,
            bid_id: bid.id,
            profile_id: profileId,
            resume: null,
            created_at: "2026-06-23T12:00:00.000Z"
          })),
          total: bidRows.length
        };
      }
      return { records: [], total: 0 };
    }),
    update: vi.fn(async () => []),
    insert: vi.fn(async () => []),
    delete: vi.fn(async () => [])
  };
}

const bulkProfileId = "68249812-0473-4c0b-9c65-1a9fb61d8ddc";
const bulkFilter = {
  profileId: bulkProfileId,
  dateFrom: "2026-10-01T00:00:00.000Z",
  dateTo: "2026-10-03T00:00:00.000Z"
};

function bulkDeleteFixture(role = "bidder") {
  const base = trackingSupabase(role, "bid_records");
  const bids: Array<{
    id: string;
    workspace_id: string;
    created_by_member_id: string;
    company: string;
    job_title: string;
    job_link?: string | null;
    bid_at: string;
    deleted_at: string | null;
    applied_at?: string | null;
    imported_at?: string | null;
  }> = [
    {
      id: recordId,
      workspace_id: workspaceId,
      created_by_member_id: memberId,
      company: "Test Company",
      job_title: "Test Job",
      job_link: "https://jobs.example.com/Acme-Cloud/123",
      imported_at: new Date().toISOString(),
      bid_at: bulkFilter.dateFrom,
      deleted_at: null
    },
    {
      id: "31bff340-808e-4ee1-aeb6-07c2445a9497",
      workspace_id: workspaceId,
      created_by_member_id: "another-member",
      company: "Other",
      job_title: "Other",
      bid_at: bulkFilter.dateFrom,
      deleted_at: null
    },
    {
      id: "1baf1b80-045e-4386-a1c0-1422a24fb0c2",
      workspace_id: workspaceId,
      created_by_member_id: memberId,
      company: "End boundary",
      job_title: "Other",
      bid_at: bulkFilter.dateTo,
      deleted_at: null
    }
  ];
  const assignments = bids.map((bid) => ({
    bid_id: bid.id,
    workspace_id: workspaceId,
    profile_id: bulkProfileId
  }));
  const originalSelect = base.select;
  function matches(row: Record<string, unknown>, filters: Record<string, string>) {
    return Object.entries(filters).every(([key, value]) => {
      if (key === "and") {
        const date = Date.parse(String(row.bid_at));
        const lower = value.match(/bid_at\.gte\.([^,)]+)/)?.[1];
        const upper = value.match(/bid_at\.lt\.([^,)]+)/)?.[1];
        const tokens = [...value.matchAll(/search_text\.ilike\.\*([^*]+)\*/g)];
        const searchText = `${row.company} ${row.job_title}`.toLowerCase();
        const jobLink = String(row.job_link ?? "").toLowerCase();
        return (
          (!lower || date >= Date.parse(lower)) &&
          (!upper || date < Date.parse(upper)) &&
          tokens.every(
            ([clause, token]) =>
              searchText.includes(token!) ||
              (value.includes(`or(${clause},job_link.ilike.*${token}*)`) &&
                jobLink.includes(token!))
          )
        );
      }
      if (key === "bid_record_profiles.profile_id") {
        return assignments.some(
          (item) =>
            item.workspace_id === row.workspace_id &&
            item.bid_id === row.id &&
            item.profile_id === value.slice(3)
        );
      }
      if (value === "is.null") return row[key] == null;
      if (value === "not.is.null") return row[key] != null;
      if (value.startsWith("gte.")) return String(row[key] ?? "") >= value.slice(4);
      if (value.startsWith("eq.")) return row[key] === value.slice(3);
      if (value.startsWith("in.(")) {
        const values: string[] =
          key === "company" ? JSON.parse(`[${value.slice(4, -1)}]`) : value.slice(4, -1).split(",");
        return values.includes(String(row[key]));
      }
      return false;
    });
  }
  const select = vi.fn(
    async (
      table: string,
      _fields: string,
      filters: Record<string, string>,
      options?: { limit: number; offset: number; order: string }
    ) => {
      if (table !== "bid_records") return originalSelect(table);
      const rows = bids.filter((row) => matches(row, filters));
      const [column, direction] = options?.order.split(".") ?? [];
      if (column === "company" || column === "job_title" || column === "bid_at") {
        rows.sort(
          (a, b) =>
            (a[column].localeCompare(b[column]) || a.id.localeCompare(b.id)) *
            (direction === "asc" ? 1 : -1)
        );
      }
      return options ? rows.slice(options.offset, options.offset + options.limit) : rows;
    }
  );
  const update = vi.fn(
    async (_table: string, values: Record<string, unknown>, filters: Record<string, string>) => {
      const changed = bids.filter((row) => matches(row, filters));
      for (const row of changed) Object.assign(row, values);
      return changed;
    }
  );
  const remove = vi.fn(async (_table: string, filters: Record<string, string>) => {
    const changed = bids.filter((row) => matches(row, filters));
    for (const row of changed) bids.splice(bids.indexOf(row), 1);
    return changed;
  });
  const db = { ...base, select, update, delete: remove };
  return {
    db,
    bids,
    assignments,
    service: new TrackingService(db as unknown as SupabaseRestClient)
  };
}

describe("Bulk bid deletion", () => {
  it("previews only the creator's bids in the profile and half-open date range", async () => {
    const { service } = bulkDeleteFixture();
    expect(await service.previewBulkDeleteBids("rg-team", { id: authUserId }, bulkFilter)).toEqual({
      bids: [
        { id: recordId, company: "Test Company", jobTitle: "Test Job", bidAt: bulkFilter.dateFrom }
      ],
      hasMore: false
    });
  });

  it("permanently deletes reviewed bids, preserves other bids, and audits the selection", async () => {
    const { service, db, bids } = bulkDeleteFixture();
    expect(
      await service.bulkDeleteBids(
        "rg-team",
        { id: authUserId },
        {
          filter: bulkFilter,
          bidIds: [recordId]
        }
      )
    ).toEqual({ deleted: 1, skipped: 0 });
    expect(bids.some((row) => row.id === recordId)).toBe(false);
    expect(db.update).not.toHaveBeenCalled();
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(db.insert).toHaveBeenCalledWith("audit_logs", [
      expect.objectContaining({
        action: "tracking.bid.bulk_deleted",
        metadata: expect.objectContaining({ bidIds: [recordId], count: 1 })
      })
    ]);
  });

  it("rejects a mixed selection without deleting any records", async () => {
    const { service, db, bids } = bulkDeleteFixture();
    await expect(
      service.bulkDeleteBids(
        "rg-team",
        { id: authUserId },
        {
          filter: bulkFilter,
          bidIds: [recordId, bids[1]!.id]
        }
      )
    ).rejects.toMatchObject({ status: 409 });
    expect(db.delete).not.toHaveBeenCalled();
  });

  it("deletes only the checked bids across bidders when selected by an admin", async () => {
    const { service, db, bids } = bulkDeleteFixture("admin");
    const untouchedId = bids[2]!.id;
    expect(
      await service.bulkDeleteBids(
        "rg-team",
        { id: authUserId },
        {
          bidIds: [recordId, bids[1]!.id]
        }
      )
    ).toEqual({ deleted: 2, skipped: 0 });
    expect(bids.map((bid) => bid.id)).toEqual([untouchedId]);
    expect(db.delete).toHaveBeenCalledTimes(1);
  });

  it("rechecks profile assignment after preview", async () => {
    const { service, db, assignments } = bulkDeleteFixture();
    await service.previewBulkDeleteBids("rg-team", { id: authUserId }, bulkFilter);
    assignments[0]!.profile_id = "other-profile";
    await expect(
      service.bulkDeleteBids(
        "rg-team",
        { id: authUserId },
        {
          filter: bulkFilter,
          bidIds: [recordId]
        }
      )
    ).rejects.toMatchObject({ status: 409 });
    expect(db.delete).not.toHaveBeenCalled();
  });

  it("does not permit an interviewer to bulk delete bids", async () => {
    const { service, db } = bulkDeleteFixture("interviewer");
    await expect(
      service.bulkDeleteBids(
        "rg-team",
        { id: authUserId },
        {
          filter: bulkFilter,
          bidIds: [recordId]
        }
      )
    ).rejects.toMatchObject({ status: 403 });
    expect(db.delete).not.toHaveBeenCalled();
  });

  it("does not match another workspace's profile assignments", async () => {
    const { service, assignments } = bulkDeleteFixture();
    assignments[0]!.workspace_id = "another-workspace";
    expect(
      (await service.previewBulkDeleteBids("rg-team", { id: authUserId }, bulkFilter)).bids
    ).toEqual([]);
  });
});

describe("application rule permissions", () => {
  it("rejects a bidder changing the workspace cooldown", async () => {
    const { ApplicationRulesService } = await import("./application-rules.service");
    const db = trackingSupabase("bidder", "bid_records");
    await expect(
      new ApplicationRulesService(db as unknown as SupabaseRestClient).saveRules(
        "rg-team",
        { id: authUserId },
        { cooldownDays: 10, timeZone: "UTC" }
      )
    ).rejects.toMatchObject({ status: 403 });
    expect(db.update).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });
  it("requires bidder ownership to mark an application submitted", async () => {
    const { ApplicationRulesService } = await import("./application-rules.service");
    const db = trackingSupabase("bidder", "bid_records", "someone-else");
    await expect(
      new ApplicationRulesService(db as unknown as SupabaseRestClient).markApplied(
        "rg-team",
        { id: authUserId },
        recordId
      )
    ).rejects.toMatchObject({ status: 403 });
    expect(db.update).not.toHaveBeenCalled();
  });
  it("lets admins save and audit application rules for their workspace", async () => {
    const { ApplicationRulesService } = await import("./application-rules.service");
    const db = trackingSupabase("admin", "workspace_application_rules");
    const rules = { cooldownDays: 60, timeZone: "America/Chicago" };
    expect(
      await new ApplicationRulesService(db as unknown as SupabaseRestClient).saveRules(
        "rg-team",
        { id: authUserId },
        rules
      )
    ).toEqual(rules);
    expect(db.update).toHaveBeenCalledWith(
      "workspace_application_rules",
      expect.objectContaining({ cooldown_days: 60 }),
      { workspace_id: `eq.${workspaceId}` }
    );
    expect(db.insert).toHaveBeenCalledWith("audit_logs", [
      expect.objectContaining({
        action: "workspace.application_rules.updated",
        workspace_id: workspaceId
      })
    ]);
  });
  it("marks only the creator's pending active bid applied and prevents overwriting an applied date", async () => {
    const { ApplicationRulesService } = await import("./application-rules.service");
    const db = trackingSupabase("bidder", "bid_records");
    await new ApplicationRulesService(db as unknown as SupabaseRestClient).markApplied(
      "rg-team",
      { id: authUserId },
      recordId
    );
    expect(db.update).toHaveBeenCalledWith(
      "bid_records",
      expect.objectContaining({ applied_at: expect.any(String) }),
      {
        workspace_id: `eq.${workspaceId}`,
        id: `eq.${recordId}`,
        created_by_member_id: `eq.${memberId}`,
        applied_at: "is.null",
        expired_at: "is.null",
        or: expect.stringContaining("imported_at.gte."),
        deleted_at: "is.null"
      }
    );
    expect(db.update).toHaveBeenCalledWith(
      "bid_records",
      expect.not.objectContaining({ bid_at: expect.anything() }),
      expect.any(Object)
    );
    db.update.mockResolvedValueOnce([]);
    await expect(
      new ApplicationRulesService(db as unknown as SupabaseRestClient).markApplied(
        "rg-team",
        { id: authUserId },
        recordId
      )
    ).rejects.toMatchObject({ status: 409 });
  });
});

it("combines table search, bidder, and status without requiring a profile or date range", async () => {
  const { service, bids } = bulkDeleteFixture("admin");
  bids[0]!.applied_at = bulkFilter.dateFrom;
  const filter = { search: "acme cloud test job", memberId, status: "applied" as const };
  const preview = await service.previewBulkDeleteBids("rg-team", { id: authUserId }, filter);
  expect(preview.bids.map((bid) => bid.id)).toEqual([recordId]);
  bids[0]!.applied_at = null;
  await expect(
    service.bulkDeleteBids("rg-team", { id: authUserId }, { filter, bidIds: [recordId] })
  ).rejects.toMatchObject({ status: 409 });
});

it("keeps bulk deletion within the bidder's ownership scope when a bidder filter is supplied", async () => {
  const { service, bids } = bulkDeleteFixture();
  const filter = { memberId: bids[1]!.created_by_member_id };
  expect((await service.previewBulkDeleteBids("rg-team", { id: authUserId }, filter)).bids).toEqual(
    []
  );
  await expect(
    service.bulkDeleteBids("rg-team", { id: authUserId }, { filter, bidIds: [bids[1]!.id] })
  ).rejects.toMatchObject({ status: 409 });
});

describe("bulk deletion company filter", () => {
  it("previews exact normalized company matches and leaves blank filters unrestricted", async () => {
    const { service, bids } = bulkDeleteFixture();
    bids[0]!.company = "Acme, Inc.";
    expect(
      (
        await service.previewBulkDeleteBids(
          "rg-team",
          { id: authUserId },
          { ...bulkFilter, company: " ACME LLC " }
        )
      ).bids
    ).toHaveLength(1);
    expect(
      (
        await service.previewBulkDeleteBids(
          "rg-team",
          { id: authUserId },
          { ...bulkFilter, company: "Acme Cloud" }
        )
      ).bids
    ).toHaveLength(0);
    expect(
      (
        await service.previewBulkDeleteBids(
          "rg-team",
          { id: authUserId },
          { ...bulkFilter, company: " " }
        )
      ).bids
    ).toHaveLength(1);
  });
  it("deletes only selected bids that still match the requested company", async () => {
    const { service, bids } = bulkDeleteFixture();
    bids[0]!.company = "Acme, Inc.";
    expect(
      await service.bulkDeleteBids(
        "rg-team",
        { id: authUserId },
        { filter: { ...bulkFilter, company: "ACME LLC" }, bidIds: [recordId] }
      )
    ).toEqual({ deleted: 1, skipped: 0 });
  });
  it("rejects company edits between preview and deletion before changing any bids", async () => {
    const { service, bids, db } = bulkDeleteFixture();
    bids[0]!.company = "Acme";
    await service.previewBulkDeleteBids(
      "rg-team",
      { id: authUserId },
      { ...bulkFilter, company: "Acme" }
    );
    bids[0]!.company = "Another Business";
    await expect(
      service.bulkDeleteBids(
        "rg-team",
        { id: authUserId },
        { filter: { ...bulkFilter, company: "Acme" }, bidIds: [recordId] }
      )
    ).rejects.toMatchObject({ status: 409 });
    expect(db.update).not.toHaveBeenCalled();
  });
  it("does not stop at nonmatching records before reaching a later matching batch", async () => {
    const { service, bids, assignments } = bulkDeleteFixture();
    for (let i = 0; i < 505; i++) {
      const id = crypto.randomUUID();
      bids.push({ ...bids[0]!, id, company: "Unrelated" });
      assignments.push({ bid_id: id, workspace_id: workspaceId, profile_id: bulkProfileId });
    }
    const id = crypto.randomUUID();
    bids.push({ ...bids[0]!, id, company: "Last Batch Inc." });
    assignments.push({ bid_id: id, workspace_id: workspaceId, profile_id: bulkProfileId });
    expect(
      (
        await service.previewBulkDeleteBids(
          "rg-team",
          { id: authUserId },
          { ...bulkFilter, company: "Last Batch", sortBy: "company", sortDirection: "desc" }
        )
      ).bids.map((row) => row.id)
    ).toEqual([id]);
  });
});

it("skips a company renamed between eligibility recheck and the database update", async () => {
  const { service, bids, db } = bulkDeleteFixture();
  bids[0]!.company = 'Acme, "Special" Inc.';
  const remove = db.delete.getMockImplementation()!;
  db.delete.mockImplementationOnce(async (table, filters) => {
    bids[0]!.company = "Different Business";
    return remove(table, filters);
  });
  expect(
    await service.bulkDeleteBids(
      "rg-team",
      { id: authUserId },
      {
        filter: { ...bulkFilter, company: 'Acme, "Special" LLC' },
        bidIds: [recordId]
      }
    )
  ).toEqual({ deleted: 0, skipped: 1 });
  expect(bids[0]!.deleted_at).toBeNull();
});

it("rechecks duplicate selection before deletion and guards against concurrently applied records", async () => {
  const { service, db } = bulkDeleteFixture();
  const spy = vi.spyOn(ApplicationRulesService.prototype, "eligibilityForContext");
  const result = {
    rules: { cooldownDays: 45, timeZone: "America/Chicago" },
    checkedAt: new Date().toISOString(),
    results: [
      {
        bidId: recordId,
        showBadge: true,
        duplicated: true,
        pending: true,
        blacklisted: false,
        blacklistMatches: [],
        matches: []
      }
    ]
  };
  spy.mockResolvedValue(
    result as Awaited<ReturnType<ApplicationRulesService["eligibilityForContext"]>>
  );
  try {
    const filter = { ...bulkFilter, duplicatedOnly: true };
    expect(
      (await service.previewBulkDeleteBids("rg-team", { id: authUserId }, filter)).bids.map(
        (row) => row.id
      )
    ).toEqual([recordId]);
    expect(spy).toHaveBeenCalledWith(expect.any(Object), [recordId]);
    expect(db.select).toHaveBeenCalledWith(
      "bid_records",
      expect.stringContaining("bid_record_profiles!inner(profile_id)"),
      expect.objectContaining({
        workspace_id: `eq.${workspaceId}`,
        created_by_member_id: `eq.${memberId}`,
        "bid_record_profiles.profile_id": `eq.${bulkFilter.profileId}`
      }),
      expect.any(Object)
    );
    await service.bulkDeleteBids("rg-team", { id: authUserId }, { filter, bidIds: [recordId] });
    expect(db.delete).toHaveBeenCalledWith(
      "bid_records",
      expect.objectContaining({ applied_at: "is.null" })
    );
    spy.mockResolvedValue({ ...result, results: [] });
    await expect(
      service.bulkDeleteBids("rg-team", { id: authUserId }, { filter, bidIds: [recordId] })
    ).rejects.toMatchObject({ status: 409 });
  } finally {
    spy.mockRestore();
  }
});

it("exports all pending records scoped to the bidder and workspace", async () => {
  const base = trackingSupabase("bidder", "bid_records");
  const selectAll = vi.fn(async (table: string) =>
    table === "bid_records"
      ? [
          {
            job_title: "Engineer",
            company: "Acme",
            job_link: "https://example.com/job",
            bid_record_profiles: [{ profile_id: bulkProfileId }]
          }
        ]
      : []
  );
  const service = new TrackingService({ ...base, selectAll } as unknown as SupabaseRestClient);
  await expect(service.exportPendingBids("rg-team", { id: authUserId })).resolves.toEqual({
    records: [{ jobTitle: "Engineer", company: "Acme", link: "https://example.com/job" }]
  });
  expect(selectAll).toHaveBeenCalledWith(
    "bid_records",
    "id,job_title,company,job_link,bid_record_profiles(profile_id)",
    {
      workspace_id: `eq.${workspaceId}`,
      created_by_member_id: `eq.${memberId}`,
      applied_at: "is.null",
      expired_at: "is.null",
      or: expect.stringContaining("imported_at.gte."),
      deleted_at: "is.null"
    },
    { order: "bid_at.desc,id.desc" }
  );
});

it("rejects pending exports for members without the bidder role", async () => {
  const selectAll = vi.fn();
  const service = new TrackingService({
    ...trackingSupabase("interviewer", "bid_records"),
    selectAll
  } as unknown as SupabaseRestClient);
  await expect(service.exportPendingBids("rg-team", { id: authUserId })).rejects.toMatchObject({
    status: 403
  });
  expect(selectAll).not.toHaveBeenCalled();
});

it("lets an admin without bidder role delete another bidder's record within the workspace", async () => {
  const db = trackingSupabase("admin", "bid_records", "another-member");
  await trackingService(db).deleteBid("rg-team", recordId, { id: authUserId });
  expect(db.delete).toHaveBeenCalledWith("bid_records", {
    workspace_id: `eq.${workspaceId}`,
    id: `eq.${recordId}`,
    deleted_at: "is.null"
  });
  expect(db.insert).toHaveBeenCalledWith("audit_logs", [
    expect.objectContaining({
      action: "tracking.bid.deleted",
      actor_member_id: memberId
    })
  ]);
});

it("lets admins preview and bulk delete multiple bidders' records without changing scope", async () => {
  const { service, db, bids } = bulkDeleteFixture("admin");
  const ids = [bids[0]!.id, bids[1]!.id];
  const preview = await service.previewBulkDeleteBids("rg-team", { id: authUserId }, bulkFilter);
  expect(new Set(preview.bids.map((row) => row.id))).toEqual(new Set(ids));
  expect(
    await service.bulkDeleteBids("rg-team", { id: authUserId }, { filter: bulkFilter, bidIds: ids })
  ).toEqual({ deleted: 2, skipped: 0 });
  expect(bids.map((row) => row.job_title)).toEqual(["Other"]); // End boundary remains.
  expect(db.delete).toHaveBeenCalledWith("bid_records", {
    workspace_id: `eq.${workspaceId}`,
    deleted_at: "is.null",
    and: `(bid_at.gte.${bulkFilter.dateFrom},bid_at.lt.${bulkFilter.dateTo})`,
    id: `in.(${ids.join(",")})`
  });
});

it("allows admin metadata corrections without transferring ownership or rewriting application time", async () => {
  const base = trackingSupabase("admin", "bid_records", "another-member");
  const profile = { id: bulkProfileId, name: "Frank", deleted_at: null };
  const market = { id: "market", name: "US", deleted_at: null };
  const row = {
    id: recordId,
    created_by_member_id: "another-member",
    job_market_id: "market",
    bid_at: "2026-10-15T14:29:00.000Z",
    applied_at: "2026-10-15T18:26:00.000Z",
    job_title: "Wrong title",
    company: "Scraped company",
    deleted_at: null
  };
  const select = vi.fn(async (table: string) => {
    if (table === "bid_records") return [row];
    if (table === "tracking_profiles") return [profile];
    if (table === "tracking_job_markets") return [market];
    return base.select(table);
  });
  const rpc = vi.fn(async (_name: string, args: { p_patch: object }) => ({
    ...row,
    ...args.p_patch
  }));
  const db = {
    ...base,
    select,
    rpc,
    selectAll: vi.fn(async (table: string) => (table === "tracking_profiles" ? [profile] : []))
  };
  const service = new TrackingService(db as unknown as SupabaseRestClient);
  const result = await service.updateBid(
    "rg-team",
    recordId,
    { id: authUserId },
    {
      profileIds: [bulkProfileId],
      profileResumes: [],
      jobMarketId: "market",
      jobTitle: "Senior AI Software Engineer",
      company: "FullStack",
      jobLink: "https://example.com/job",
      bidAt: row.bid_at
    }
  );
  expect(rpc).toHaveBeenCalledWith(
    "update_bid_with_profiles",
    expect.objectContaining({
      p_workspace_id: workspaceId,
      p_bid_id: recordId,
      p_owner_id: null,
      p_patch: expect.objectContaining({ company: "FullStack", bid_at: row.bid_at })
    })
  );
  const values = rpc.mock.calls[0]![1].p_patch;
  expect(values).not.toHaveProperty("created_by_member_id");
  expect(values).not.toHaveProperty("applied_at");
  expect(result.bid).toMatchObject({
    createdByMemberId: "another-member",
    canEdit: true,
    canDelete: true,
    appliedAt: row.applied_at
  });
});

it.each([
  { duplicated: false, blacklisted: true, showBadge: true, pending: true, included: true },
  { duplicated: true, blacklisted: false, showBadge: true, pending: true, included: true },
  { duplicated: true, blacklisted: true, showBadge: true, pending: true, included: true },
  { duplicated: false, blacklisted: false, showBadge: true, pending: true, included: false },
  { duplicated: false, blacklisted: true, showBadge: false, pending: true, included: false },
  { duplicated: false, blacklisted: true, showBadge: true, pending: false, included: false }
])(
  "cleans up only today's pending duplicate or blacklisted imports: %j",
  async ({ included, ...eligibility }) => {
    const { service, db } = bulkDeleteFixture();
    const spy = vi
      .spyOn(ApplicationRulesService.prototype, "eligibilityForContext")
      .mockResolvedValue({
        rules: { cooldownDays: 45, timeZone: "America/Chicago" },
        checkedAt: new Date().toISOString(),
        results: [{ bidId: recordId, matches: [], blacklistMatches: [], ...eligibility }]
      });
    const filter = { ...bulkFilter, duplicatedOnly: true };
    try {
      const preview = await service.previewBulkDeleteBids("rg-team", { id: authUserId }, filter);
      expect(preview.bids).toHaveLength(included ? 1 : 0);
      if (included) {
        expect(preview.bids[0]).toMatchObject({
          blacklisted: eligibility.blacklisted,
          duplicated: eligibility.duplicated
        });
        await expect(
          service.bulkDeleteBids("rg-team", { id: authUserId }, { filter, bidIds: [recordId] })
        ).resolves.toEqual({ deleted: 1, skipped: 0 });
      } else {
        await expect(
          service.bulkDeleteBids("rg-team", { id: authUserId }, { filter, bidIds: [recordId] })
        ).rejects.toMatchObject({ status: 409 });
        expect(db.delete).not.toHaveBeenCalled();
      }
    } finally {
      spy.mockRestore();
    }
  }
);

it("rechecks blacklists before deleting a reviewed selection", async () => {
  const { service, db } = bulkDeleteFixture();
  const result = {
    rules: { cooldownDays: 45, timeZone: "America/Chicago" },
    checkedAt: new Date().toISOString(),
    results: [
      {
        bidId: recordId,
        pending: true,
        showBadge: true,
        duplicated: false,
        blacklisted: true,
        matches: [],
        blacklistMatches: []
      }
    ]
  };
  const spy = vi
    .spyOn(ApplicationRulesService.prototype, "eligibilityForContext")
    .mockResolvedValue(result);
  const filter = { ...bulkFilter, duplicatedOnly: true };
  try {
    expect(
      (await service.previewBulkDeleteBids("rg-team", { id: authUserId }, filter)).bids
    ).toHaveLength(1);
    spy.mockResolvedValue({ ...result, results: [{ ...result.results[0]!, blacklisted: false }] });
    await expect(
      service.bulkDeleteBids("rg-team", { id: authUserId }, { filter, bidIds: [recordId] })
    ).rejects.toMatchObject({ status: 409 });
    expect(db.delete).not.toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
});

it("excludes current global and assigned-profile blacklists from exports even without cleanup", async () => {
  const makeRow = (company: string, ids: string[], slug = encodeURIComponent(company)) => ({
    job_title: "Engineer",
    company,
    job_link: `https://example.com/${slug}`,
    bid_record_profiles: ids.map((profile_id) => ({ profile_id }))
  });
  const rows = [
    makeRow("F&G Inc.", ["p2"]),
    makeRow("Acme LLC", ["p1"]),
    makeRow("Acme Inc.", ["p2"]),
    makeRow("Acme", ["p2", "p1"]),
    makeRow("Allowed", ["p1"]),
    makeRow("Wrong Company", ["p1"], "acme-senior-engineer"),
    makeRow("Another Company", ["p2"], "acme-senior-engineer")
  ];
  let entries = [
    { company: "F&G", company_key: "f and g", profile_id: null },
    { company: "Acme", company_key: "acme", profile_id: "p1" }
  ];
  const selectAll = vi.fn(async (table: string) => (table === "bid_records" ? rows : entries));
  const service = new TrackingService({
    ...trackingSupabase("bidder", "bid_records"),
    selectAll
  } as unknown as SupabaseRestClient);
  expect(
    (await service.exportPendingBids("rg-team", { id: authUserId })).records.map(
      (row) => row.company
    )
  ).toEqual(["Acme Inc.", "Allowed", "Another Company"]);
  entries = [];
  expect((await service.exportPendingBids("rg-team", { id: authUserId })).records).toHaveLength(7);
});

it("fails export if blacklist validation is unavailable instead of exporting unchecked jobs", async () => {
  const selectAll = vi.fn(async (table: string) => {
    if (table === "company_blacklist") throw new Error("Database unavailable");
    return [{ company: "Acme", bid_record_profiles: [] }];
  });
  const service = new TrackingService({
    ...trackingSupabase("bidder", "bid_records"),
    selectAll
  } as unknown as SupabaseRestClient);
  await expect(service.exportPendingBids("rg-team", { id: authUserId })).rejects.toThrow(
    "Database unavailable"
  );
});

it("combines multiple export bidders with multiple profiles in one database query", async () => {
  const selectAll = vi.fn(
    async (
      _table: string,
      _fields: string,
      _filters: Record<string, string>,
      _options: unknown
    ) => []
  );
  const db = { ...trackingSupabase("admin", "bid_records"), selectAll };
  const service = new TrackingService(db as unknown as SupabaseRestClient);
  await service.exportPendingBids(
    "rg-team",
    { id: authUserId },
    {
      memberIds: [memberId, authUserId],
      profileIds: [bulkProfileId, recordId]
    }
  );
  expect(selectAll).toHaveBeenCalledWith(
    "bid_records",
    expect.stringContaining("export_profiles:bid_record_profiles!inner(profile_id)"),
    expect.objectContaining({
      workspace_id: `eq.${workspaceId}`,
      created_by_member_id: `in.(${memberId},${authUserId})`,
      "export_profiles.profile_id": `in.(${bulkProfileId},${recordId})`,
      applied_at: "is.null",
      expired_at: "is.null",
      deleted_at: "is.null"
    }),
    expect.any(Object)
  );
  // Keep the full assignment embed for blacklist rules, even if another profile matched.
  expect(selectAll.mock.calls[0]?.[1]).toContain("bid_record_profiles(profile_id)");
});

it("does not allow bidder exports to select other bidders", async () => {
  const selectAll = vi.fn();
  const service = new TrackingService({
    ...trackingSupabase("bidder", "bid_records"),
    selectAll
  } as unknown as SupabaseRestClient);
  await expect(
    service.exportPendingBids("rg-team", { id: authUserId }, { memberIds: [memberId, authUserId] })
  ).rejects.toMatchObject({ status: 403, code: "export_bidder_forbidden" });
  expect(selectAll).not.toHaveBeenCalled();
});

it("returns the saved bid using selected records without paging through profile history", async () => {
  const base = trackingSupabase("bidder", "bid_records");
  const bidAt = "2026-11-24T16:00:00Z";
  const select = vi.fn(async (table: string) => {
    if (table === "tracking_profiles") return [{ id: bulkProfileId, name: "Frank" }];
    if (table === "tracking_job_markets") return [{ id: "market", name: "US" }];
    return base.select(table);
  });
  const selectAll = vi.fn(async (table: string) => {
    expect(table).toBe("company_blacklist");
    return [];
  });
  const rpc = vi.fn(async (name: string) => {
    expect(name).toBe("create_submitted_bid");
    return {
      id: recordId,
      job_market_id: "market",
      created_by_member_id: memberId,
      applied_at: bidAt
    };
  });
  const service = new TrackingService({
    ...base,
    select,
    selectAll,
    rpc
  } as unknown as SupabaseRestClient);
  const result = await service.createBid(
    "rg-team",
    { id: authUserId },
    {
      jobMarketId: "market",
      jobTitle: "Engineer",
      company: "Acme",
      bidAt,
      jobLink: "https://example.com/job",
      profileIds: [bulkProfileId],
      profileResumes: [{ profileId: bulkProfileId, resume: "resume" }]
    }
  );
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(result.bid).toMatchObject({
    id: recordId,
    appliedAt: bidAt,
    bidder: { id: memberId },
    jobMarket: { name: "US" },
    profiles: [{ name: "Frank", resume: "resume" }]
  });
});

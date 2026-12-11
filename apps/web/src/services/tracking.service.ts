import type { JobEligibilityModelSettings, JobEligibilityProvider } from "@rghs1/domain";
import { centralDayRange } from "../utils/datetime";
import type { InterviewStep, RichTextDocument } from "@rghs1/domain";
import type { AuthSession } from "./auth.service";
import { apiBaseUrl, authenticatedApiFetch, parseJson } from "./http";

export type TrackingProfile = {
  id: string;
  name: string;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  gender?: "man" | "woman" | null;
  dateOfBirth?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
  street?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
  linkedinUrl?: string | null;
  education?: TrackingProfileEducation;
  careerExperiences?: TrackingProfileCareerExperience[];
  resumeHtmlTemplate?: string | null;
  resumeTailoringNote?: string | null;
  createdAt: string;
  deletedAt: string | null;
};

export type TrackingProfileEducation = {
  university?: string | null;
  location?: string | null;
  degree?: string | null;
  major?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
};

export type TrackingProfileCareerExperience = {
  companyName?: string | null;
  jobTitle?: string | null;
  companyLocation?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  description?: string | null;
};

export type TrackingProfileInput = {
  name: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  gender?: "man" | "woman";
  dateOfBirth?: string;
  email?: string;
  phoneNumber?: string;
  street?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string;
  linkedinUrl?: string;
  education?: TrackingProfileEducation;
  careerExperiences?: TrackingProfileCareerExperience[];
  resumeHtmlTemplate?: string;
  resumeTailoringNote?: string;
};

export type TrackingBidProfile = TrackingProfile & {
  resume: string | null;
  resumeHtml?: string | null;
};

export type TrackingJobMarket = {
  id: string;
  name: string;
  system: boolean;
  createdAt: string;
  deletedAt: string | null;
  canDelete: boolean;
};

export type TrackingMemberSummary = {
  id: string;
  name: string;
};

export type BidInterviewReference = {
  id: string;
  bidId: string;
  profileId: string;
  profileName: string;
  profileDeleted: boolean;
  step: string;
  startAt: string;
  endAt: string | null;
  timeZone: string | null;
  interviewLink: string;
  interviewer: TrackingMemberSummary | null;
  notes: string | null;
  createdAt: string;
};

export type BidRecord = {
  expired?: boolean;
  appliedRecordedAt?: string | null;
  appliedRecordedBy?: TrackingMemberSummary | null;
  id: string;
  createdByMemberId: string | null;
  jobTitle: string;
  company: string;
  jobLink: string;
  bidAt: string;
  jobDescription: RichTextDocument | string | null;
  applicationMetadata?: Record<string, unknown> | null;
  appliedAt?: string | null;
  rejectedAt?: string | null;
  importedAt?: string | null;
  jobMarket: TrackingJobMarket;
  profiles: TrackingBidProfile[];
  referenceInterviews: BidInterviewReference[];
  bidder: TrackingMemberSummary | null;
  createdAt: string;
  deletedAt: string | null;
  canDelete: boolean;
  canEdit: boolean;
};

export type InterviewRecord = {
  id: string;
  createdByMemberId: string | null;
  bidId: string;
  profileId: string;
  jobTitle: string;
  company: string;
  jobMarket: TrackingJobMarket;
  bidder: TrackingMemberSummary | null;
  interviewer: TrackingMemberSummary | null;
  bidDeleted: boolean;
  profileName: string;
  profileDeleted: boolean;
  step: string;
  startAt: string;
  endAt: string | null;
  timeZone: string | null;
  interviewLink: string;
  notes: string | null;
  createdAt: string;
  canDelete: boolean;
  canEdit: boolean;
};

export type JobRateBreakdown = {
  bidder: number;
  caller: number;
  worker: number;
  discount: number;
};

export type PaymentAmountBreakdown = {
  bidder: number;
  caller: number;
  worker: number;
  paymentManager: number;
};

export type JobRecord = {
  id: string;
  createdByMemberId: string | null;
  bidId: string;
  jobTitle: string;
  company: string;
  jobMarket: TrackingJobMarket;
  bidDeleted: boolean;
  bidder: TrackingMemberSummary | null;
  caller: TrackingMemberSummary | null;
  worker: TrackingMemberSummary | null;
  paymentHandler: TrackingMemberSummary | null;
  rates: JobRateBreakdown;
  createdAt: string;
  deletedAt: string | null;
  canEdit: boolean;
  canDelete: boolean;
};

export type PaymentRecord = {
  id: string;
  createdByMemberId: string | null;
  jobRecordId: string;
  jobTitle: string;
  company: string;
  jobMarket: TrackingJobMarket;
  bidder: TrackingMemberSummary | null;
  caller: TrackingMemberSummary | null;
  worker: TrackingMemberSummary | null;
  paymentManager: TrackingMemberSummary | null;
  amounts: PaymentAmountBreakdown;
  paymentAmount: number;
  status: "pending" | "paid";
  createdBy: TrackingMemberSummary | null;
  paidBy: TrackingMemberSummary | null;
  createdAt: string;
  paidAt: string | null;
  canEdit: boolean;
  canDelete: boolean;
};

export type PaymentLedgerDirection = "income" | "outcome";

export type PaymentLedgerRecord = {
  id: string;
  source: "job" | "custom";
  customRecordId: string | null;
  jobName: string;
  sourceDetail: string;
  company: string | null;
  amount: number;
  direction: PaymentLedgerDirection;
  date: string;
  canEdit: boolean;
  canDelete: boolean;
};

export type TrackingProfileRequest = {
  id: string;
  name: string;
  status: "pending" | "approved" | "denied";
  requester: TrackingMemberSummary | null;
  requestedByCurrentMember: boolean;
  resolvedProfileId: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type TrackingListQuery = {
  date?: string;
  status?: "applied" | "rejected" | "pending" | "expired";
  memberId?: string;
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: "company" | "jobTitle" | "datetime";
  sortDirection?: "asc" | "desc";
  profileId?: string;
  jobMarketId?: string;
};

export type JobRecordListQuery = TrackingListQuery & {
  memberId?: string;
};

export type PaymentListQuery = {
  page?: number;
  pageSize?: number;
  sortBy?: "datetime" | "amount";
  sortDirection?: "asc" | "desc";
  jobRecordId?: string;
};

export type PaymentLedgerQuery = {
  memberId?: string;
  dateFrom?: string;
  dateTo?: string;
};

export type ProfilesResponse = {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canManageMarkets: boolean;
  profiles: TrackingProfile[];
  markets: TrackingJobMarket[];
};

export type BidsResponse = {
  filterMembers?: TrackingMemberSummary[];
  canCreate: boolean;
  canCreateInterview: boolean;
  profiles: TrackingProfile[];
  filterProfiles: TrackingProfile[];
  markets: TrackingJobMarket[];
  filterMarkets: TrackingJobMarket[];
  bids: BidRecord[];
  suggestionBids: BidRecord[];
  pagination: Pagination;
};

export type InterviewsResponse = {
  canCreate: boolean;
  profiles: TrackingProfile[];
  filterProfiles: TrackingProfile[];
  markets: TrackingJobMarket[];
  filterMarkets: TrackingJobMarket[];
  bids: BidRecord[];
  interviews: InterviewRecord[];
  pagination: Pagination;
};

export type JobsResponse = {
  canCreate: boolean;
  bids: BidRecord[];
  members: TrackingMemberSummary[];
  filterMembers: TrackingMemberSummary[];
  markets: TrackingJobMarket[];
  filterMarkets: TrackingJobMarket[];
  jobs: JobRecord[];
  pagination: Pagination;
};

export type PaymentsResponse = {
  canCreate: boolean;
  canPay: boolean;
  jobRecords: JobRecord[];
  payments: PaymentRecord[];
  pagination: Pagination;
};

export type PaymentLedgerResponse = {
  members: TrackingMemberSummary[];
  selectedMemberId: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  records: PaymentLedgerRecord[];
};

export type TrackingDashboardQuery = {
  from: string;
  to: string;
  todayFrom: string;
  todayTo: string;
  timeZone: string;
  profileId?: string;
  jobMarketId?: string;
  bidderId?: string;
};

export type DashboardBreakdown = {
  key: string;
  label: string;
  value: number;
};

export type TrackingDashboardResponse = {
  range: {
    from: string;
    to: string;
    timeZone: string;
  };
  filters: {
    markets: TrackingJobMarket[];
    profiles: TrackingProfile[];
    bidders: TrackingMemberSummary[];
  };
  summary: {
    todayBids: number;
    todayInterviews: number;
    totalBids: number;
    totalInterviews: number;
    bidSharePercent: number;
    interviewSharePercent: number;
    interviewToBidPercent: number;
  };
  breakdowns: {
    bids: Record<"market" | "bidder" | "profile", DashboardBreakdown[]>;
    interviews: Record<"market" | "bidder" | "profile", DashboardBreakdown[]>;
  };
  trends: {
    bids: Array<{ date: string; value: number }>;
    interviews: Array<{ date: string; value: number }>;
  };
  recentActivity: Array<{
    id: string;
    type: "bid" | "interview";
    title: string;
    company: string;
    at: string;
    market: string;
  }>;
};

export type ProfileRequestsResponse = {
  canReview: boolean;
  requests: TrackingProfileRequest[];
};

function authHeaders(): HeadersInit {
  return {
    "content-type": "application/json"
  };
}

export async function fetchTrackingProfiles(
  session: AuthSession,
  slug: string
): Promise<ProfilesResponse> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/profiles`,
    { headers: authHeaders() }
  );
  return parseJson<ProfilesResponse>(response);
}

export async function createTrackingProfile(
  session: AuthSession,
  slug: string,
  input: TrackingProfileInput
): Promise<{ profile: TrackingProfile }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/profiles`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ profile: TrackingProfile }>(response);
}

export async function updateTrackingProfile(
  session: AuthSession,
  slug: string,
  profileId: string,
  input: TrackingProfileInput
): Promise<{ profile: TrackingProfile }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/profiles/${profileId}`,
    {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ profile: TrackingProfile }>(response);
}

export async function deleteTrackingProfile(
  session: AuthSession,
  slug: string,
  profileId: string
): Promise<{ ok: boolean; profileId: string }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/profiles/${profileId}`,
    {
      method: "DELETE",
      headers: authHeaders()
    }
  );
  return parseJson<{ ok: boolean; profileId: string }>(response);
}

export async function fetchTrackingProfileRequests(
  session: AuthSession,
  slug: string
): Promise<ProfileRequestsResponse> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/profile-requests`,
    { headers: authHeaders() }
  );
  return parseJson<ProfileRequestsResponse>(response);
}

export async function createTrackingProfileRequest(
  session: AuthSession,
  slug: string,
  name: string
): Promise<{
  request: TrackingProfileRequest | null;
  existingProfile: TrackingProfile | null;
}> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/profile-requests`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ name })
    }
  );
  return parseJson<{
    request: TrackingProfileRequest | null;
    existingProfile: TrackingProfile | null;
  }>(response);
}

export async function reviewTrackingProfileRequest(
  session: AuthSession,
  slug: string,
  requestId: string,
  decision: "approved" | "denied"
) {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/profile-requests/${requestId}`,
    {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify({ decision })
    }
  );
  return parseJson<{
    ok: boolean;
    requestId: string;
    status: "approved" | "denied";
    resolvedProfileId: string | null;
  }>(response);
}

export async function createTrackingJobMarket(
  session: AuthSession,
  slug: string,
  name: string
): Promise<{ market: TrackingJobMarket }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/job-markets`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ name })
    }
  );
  return parseJson<{ market: TrackingJobMarket }>(response);
}

export async function deleteTrackingJobMarket(
  session: AuthSession,
  slug: string,
  marketId: string
): Promise<{ ok: boolean; marketId: string }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/job-markets/${marketId}`,
    {
      method: "DELETE",
      headers: authHeaders()
    }
  );
  return parseJson<{ ok: boolean; marketId: string }>(response);
}

export function bidFilterQuery(query: TrackingListQuery) {
  const { date, ...filters } = query;
  if (!date) return filters;
  return { ...filters, ...centralDayRange(date) };
}

export async function fetchBids(
  session: AuthSession,
  slug: string,
  query: TrackingListQuery = {}
): Promise<BidsResponse> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/bids${queryString(bidFilterQuery(query))}`,
    { headers: authHeaders() }
  );
  return parseJson<BidsResponse>(response);
}

export async function fetchBid(
  session: AuthSession,
  slug: string,
  bidId: string
): Promise<{ bid: BidRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/bids/${encodeURIComponent(bidId)}`,
    { headers: authHeaders() }
  );
  return parseJson<{ bid: BidRecord }>(response);
}

export async function createBid(
  session: AuthSession,
  slug: string,
  input: {
    jobTitle: string;
    company: string;
    jobLink: string;
    bidAt: string;
    jobMarketId: string;
    jobDescription?: RichTextDocument;
    profileIds: string[];
    profileResumes?: Array<{
      profileId: string;
      resume: string;
    }>;
  }
): Promise<{ bid: BidRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/bids`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ bid: BidRecord }>(response);
}

export async function bulkCreateBids(
  session: AuthSession,
  slug: string,
  records: Parameters<typeof createBid>[2][]
) {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/bids/bulk`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ records })
    }
  );
  return parseJson<{ imported: number; skippedUnknownCompanies: number }>(response);
}

export async function updateBid(
  session: AuthSession,
  slug: string,
  bidId: string,
  input: Parameters<typeof createBid>[2]
): Promise<{ bid: BidRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/bids/${bidId}`,
    {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ bid: BidRecord }>(response);
}

export async function deleteBid(
  session: AuthSession,
  slug: string,
  bidId: string
): Promise<{ ok: boolean; bidId: string }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/bids/${bidId}`,
    {
      method: "DELETE",
      headers: authHeaders()
    }
  );
  return parseJson<{ ok: boolean; bidId: string }>(response);
}

export async function fetchInterviews(
  session: AuthSession,
  slug: string,
  query: TrackingListQuery = {}
): Promise<InterviewsResponse> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/interviews${queryString(query)}`,
    { headers: authHeaders() }
  );
  return parseJson<InterviewsResponse>(response);
}

export async function fetchInterview(
  session: AuthSession,
  slug: string,
  interviewId: string
): Promise<{ interview: InterviewRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/interviews/${encodeURIComponent(interviewId)}`,
    { headers: authHeaders() }
  );
  return parseJson<{ interview: InterviewRecord }>(response);
}

export async function createInterviewRecord(
  session: AuthSession,
  slug: string,
  input: {
    bidId: string;
    profileId: string;
    step: InterviewStep;
    startAt: string;
    endAt: string;
    timeZone: string;
    interviewLink: string;
    notes?: string;
  }
): Promise<{ id: string }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/interviews`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ id: string }>(response);
}

export async function updateInterviewRecord(
  session: AuthSession,
  slug: string,
  interviewId: string,
  input: Parameters<typeof createInterviewRecord>[2]
): Promise<{ id: string }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/interviews/${interviewId}`,
    {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ id: string }>(response);
}

export async function deleteInterviewRecord(
  session: AuthSession,
  slug: string,
  interviewId: string
): Promise<{ ok: boolean; interviewId: string }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/interviews/${interviewId}`,
    {
      method: "DELETE",
      headers: authHeaders()
    }
  );
  return parseJson<{ ok: boolean; interviewId: string }>(response);
}

export async function fetchJobs(
  session: AuthSession,
  slug: string,
  query: JobRecordListQuery = {}
): Promise<JobsResponse> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/jobs${queryString(query)}`,
    { headers: authHeaders() }
  );
  return parseJson<JobsResponse>(response);
}

export async function fetchJob(
  session: AuthSession,
  slug: string,
  jobRecordId: string
): Promise<{ job: JobRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/jobs/${encodeURIComponent(jobRecordId)}`,
    { headers: authHeaders() }
  );
  return parseJson<{ job: JobRecord }>(response);
}

export async function createJobRecord(
  session: AuthSession,
  slug: string,
  input: {
    bidId: string;
    bidderMemberId: string;
    callerMemberId: string;
    workerMemberId: string;
    paymentHandlerMemberId: string;
    bidderRate: number;
    callerRate: number;
    workerRate: number;
    discountRate: number;
  }
): Promise<{ job: JobRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/jobs`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ job: JobRecord }>(response);
}

export async function updateJobRecord(
  session: AuthSession,
  slug: string,
  jobRecordId: string,
  input: Parameters<typeof createJobRecord>[2]
): Promise<{ job: JobRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/jobs/${jobRecordId}`,
    {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ job: JobRecord }>(response);
}

export async function deleteJobRecord(
  session: AuthSession,
  slug: string,
  jobRecordId: string
): Promise<{ ok: boolean; jobRecordId: string }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/jobs/${jobRecordId}`,
    {
      method: "DELETE",
      headers: authHeaders()
    }
  );
  return parseJson<{ ok: boolean; jobRecordId: string }>(response);
}

export async function fetchPayments(
  session: AuthSession,
  slug: string,
  query: PaymentListQuery = {}
): Promise<PaymentsResponse> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/payments${queryString(query)}`,
    { headers: authHeaders() }
  );
  return parseJson<PaymentsResponse>(response);
}

export async function fetchPayment(
  session: AuthSession,
  slug: string,
  paymentRecordId: string
): Promise<{ payment: PaymentRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/payments/${encodeURIComponent(paymentRecordId)}`,
    { headers: authHeaders() }
  );
  return parseJson<{ payment: PaymentRecord }>(response);
}

export async function createPaymentRecord(
  session: AuthSession,
  slug: string,
  input: {
    jobRecordId: string;
    paymentAmount: number;
  }
): Promise<{ payment: PaymentRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/payments`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ payment: PaymentRecord }>(response);
}

export async function updatePaymentRecord(
  session: AuthSession,
  slug: string,
  paymentRecordId: string,
  input: Parameters<typeof createPaymentRecord>[2]
): Promise<{ payment: PaymentRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/payments/${paymentRecordId}`,
    {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ payment: PaymentRecord }>(response);
}

export async function deletePaymentRecord(
  session: AuthSession,
  slug: string,
  paymentRecordId: string
): Promise<{ ok: boolean; paymentRecordId: string }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/payments/${paymentRecordId}`,
    {
      method: "DELETE",
      headers: authHeaders()
    }
  );
  return parseJson<{ ok: boolean; paymentRecordId: string }>(response);
}

export async function fetchPaymentLedger(
  session: AuthSession,
  slug: string,
  query: PaymentLedgerQuery = {}
): Promise<PaymentLedgerResponse> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/payment-ledger${queryString(query)}`,
    { headers: authHeaders() }
  );
  return parseJson<PaymentLedgerResponse>(response);
}

export async function createCustomPaymentRecord(
  session: AuthSession,
  slug: string,
  input: {
    memberId: string;
    name: string;
    amount: number;
    direction: PaymentLedgerDirection;
  }
): Promise<{ record: PaymentLedgerRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/payment-ledger/custom`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ record: PaymentLedgerRecord }>(response);
}

export async function updateCustomPaymentRecord(
  session: AuthSession,
  slug: string,
  customRecordId: string,
  input: Parameters<typeof createCustomPaymentRecord>[2]
): Promise<{ record: PaymentLedgerRecord }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/payment-ledger/custom/${customRecordId}`,
    {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ record: PaymentLedgerRecord }>(response);
}

export async function deleteCustomPaymentRecord(
  session: AuthSession,
  slug: string,
  customRecordId: string
): Promise<{ ok: boolean; customRecordId: string }> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/payment-ledger/custom/${customRecordId}`,
    {
      method: "DELETE",
      headers: authHeaders()
    }
  );
  return parseJson<{ ok: boolean; customRecordId: string }>(response);
}

export async function fetchTrackingDashboard(
  session: AuthSession,
  slug: string,
  query: TrackingDashboardQuery
): Promise<TrackingDashboardResponse> {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/dashboard${queryString(query)}`,
    { headers: authHeaders() }
  );
  return parseJson<TrackingDashboardResponse>(response);
}

function queryString(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") {
      params.set(key, String(value));
    }
  }
  const value = params.toString();
  return value ? `?${value}` : "";
}

export type BulkBidDeleteFilter = Pick<
  TrackingListQuery,
  "profileId" | "memberId" | "search" | "status" | "sortBy" | "sortDirection"
> & {
  dateFrom?: string;
  dateTo?: string;
  activeOnly?: boolean;
  company?: string;
  duplicatedOnly?: boolean;
};
export type BulkBidDeletePreview = {
  bids: Array<{
    id: string;
    company: string;
    jobTitle: string;
    bidAt: string;
    blacklisted?: boolean;
    duplicated?: boolean;
  }>;
  hasMore: boolean;
};

export async function previewBulkDeleteBids(
  session: AuthSession,
  slug: string,
  filter: BulkBidDeleteFilter
) {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/bids/bulk-delete/preview`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(filter)
    }
  );
  return parseJson<BulkBidDeletePreview>(response);
}

export async function bulkDeleteBids(
  session: AuthSession,
  slug: string,
  input: { filter?: BulkBidDeleteFilter; bidIds: string[] }
) {
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/bids/bulk-delete`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify(input)
    }
  );
  return parseJson<{ deleted: number; skipped: number }>(response);
}

import type { CompanyReset } from "@rghs1/domain";
export type ApplicationRules = {
  cooldownDays: number;
  timeZone: string;
  companyResets?: CompanyReset[];
};
export type EligibilityResult = {
  previousOpening?: { bidId: string; appliedAt: string };
  possibleRepeat?: boolean;
  bidId: string;
  showBadge: boolean;
  duplicated: boolean;
  blacklisted?: boolean;
  blacklistMatches?: Array<{
    id: string;
    company: string;
    profileId: string | null;
    reason: string;
  }>;
  matches: Array<{
    id: string;
    company: string;
    jobTitle: string;
    appliedAt: string | null;
    rejectedAt?: string | null;
    importedAt: string | null;
    profileIds: string[];
    deleted: boolean;
    blocks: boolean;
    resetUntil?: string;
    reason: string;
  }>;
};
export type JobEligibilitySettings = JobEligibilityModelSettings & {
  configured: Record<JobEligibilityProvider, boolean>;
};

export async function jobEligibilitySettings(
  session: AuthSession,
  slug: string,
  settings?: JobEligibilityModelSettings
): Promise<JobEligibilitySettings> {
  return parseJson(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/job-eligibility-settings`,
      {
        method: settings ? "PUT" : "GET",
        headers: authHeaders(),
        body: settings ? JSON.stringify(settings) : undefined
      }
    )
  );
}

export async function fetchApplicationRules(
  session: AuthSession,
  slug: string
): Promise<ApplicationRules> {
  return parseJson(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/application-rules`,
      { headers: authHeaders() }
    )
  );
}
export async function saveApplicationRules(
  session: AuthSession,
  slug: string,
  input: ApplicationRules
): Promise<ApplicationRules> {
  return parseJson(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/application-rules`,
      { method: "PUT", headers: authHeaders(), body: JSON.stringify(input) }
    )
  );
}
export async function fetchApplicationEligibility(
  session: AuthSession,
  slug: string,
  bidIds: string[],
  signal?: AbortSignal
): Promise<{ rules: ApplicationRules; results: EligibilityResult[] }> {
  return parseJson(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/application-eligibility`,
      { method: "POST", headers: authHeaders(), body: JSON.stringify({ bidIds }), signal }
    )
  );
}
export async function markBidApplied(
  session: AuthSession,
  slug: string,
  bidId: string
): Promise<{ appliedAt: string }> {
  return parseJson(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/bids/${encodeURIComponent(bidId)}/applied`,
      { method: "POST", headers: authHeaders() }
    )
  );
}

export type PendingBidExportRow = { jobTitle: string; company: string; link: string };
export type PendingBidExportFilter = { memberIds?: string[]; profileIds?: string[] };
export async function fetchPendingBidExport(
  session: AuthSession,
  slug: string,
  filter: PendingBidExportFilter = {}
) {
  const params = new URLSearchParams();
  if (filter.memberIds?.length) params.set("memberIds", filter.memberIds.join(","));
  if (filter.profileIds?.length) params.set("profileIds", filter.profileIds.join(","));
  const response = await authenticatedApiFetch(
    session,
    `${apiBaseUrl}/v1/workspaces/${slug}/tracking/bids/export-pending?${params}`,
    { headers: authHeaders() }
  );
  return parseJson<{ records: PendingBidExportRow[] }>(response);
}

export async function setBidRejected(
  session: AuthSession,
  slug: string,
  bidId: string,
  rejected: boolean
) {
  return parseJson<{ rejectedAt: string | null }>(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${slug}/tracking/bids/${bidId}/rejection`,
      { method: "PATCH", headers: authHeaders(), body: JSON.stringify({ rejected }) }
    )
  );
}

export async function adminMarkBidApplied(
  session: AuthSession,
  slug: string,
  bidId: string,
  input: { appliedAt: string; reason?: string }
) {
  return parseJson<{ appliedAt: string; recordedAt: string }>(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/bids/${encodeURIComponent(bidId)}/admin-applied`,
      { method: "POST", headers: authHeaders(), body: JSON.stringify(input) }
    )
  );
}

export type CompanyBlacklistEntry = {
  id: string;
  company: string;
  profile_id: string | null;
  reason: string;
  created_at: string;
};
export async function fetchCompanyBlacklist(
  session: AuthSession,
  slug: string
): Promise<{ entries: CompanyBlacklistEntry[] }> {
  return parseJson(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/company-blacklist`,
      { headers: authHeaders() }
    )
  );
}
export async function addCompanyBlacklist(
  session: AuthSession,
  slug: string,
  input: { company: string; profileId: string | null; reason: string }
): Promise<{ entry: CompanyBlacklistEntry }> {
  return parseJson(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/company-blacklist`,
      { method: "POST", headers: authHeaders(), body: JSON.stringify(input) }
    )
  );
}
export async function removeCompanyBlacklist(
  session: AuthSession,
  slug: string,
  id: string
): Promise<{ removed: boolean }> {
  return parseJson(
    await authenticatedApiFetch(
      session,
      `${apiBaseUrl}/v1/workspaces/${encodeURIComponent(slug)}/tracking/company-blacklist/${encodeURIComponent(id)}`,
      { method: "DELETE", headers: authHeaders() }
    )
  );
}

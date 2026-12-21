import { PendingBidExportModal } from "./PendingBidExportModal";
import { loadEligibilityBatches } from "../eligibility-batches";
import { downloadPendingBids } from "../pending-bid-export";
import { addBidToCache, updateBidActionCache, updateBidRejectionCache } from "../bid-action-cache";
import { ApplicationEligibilityBadge } from "./ApplicationEligibilityBadge";
import { isRichTextEmpty, type RichTextDocument } from "@rghs1/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BriefcaseBusiness,
  CalendarPlus,
  Copy,
  ExternalLink,
  FileUp,
  Download,
  LoaderCircle,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  X
} from "lucide-react";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Modal } from "../../../components/shared/Modal";
import { errorMessage } from "../../../errors";
import { paths } from "../../../routing/paths";
import type { AuthSession } from "../../../services/auth.service";
import {
  bulkDeleteBids,
  createBid,
  fetchApplicationEligibility,
  fetchPendingBidExport,
  markBidApplied,
  adminMarkBidApplied,
  setBidRejected,
  type EligibilityResult,
  deleteBid as deleteBidRecord,
  fetchBid,
  fetchBids,
  updateBid,
  type BidInterviewReference,
  type BidRecord,
  type TrackingListQuery
} from "../../../services/tracking.service";
import type { WorkspaceSession } from "../../../services/workspace.service";
import {
  displayCentralDate as displayDate,
  displayZonedDateTimeRange,
  centralDateTimeToIso as localDateTimeToIso,
  centralDateTimeValue as localDateTimeValue
} from "../../../utils/datetime";
import { fieldValue } from "../../../utils/form";
import { matchingCompanyBids } from "../company-name-match";
import { plainTextToRichText } from "../csv-bid-import";
import {
  clearTrackingModalParams,
  trackingListQueryFromParams,
  updateTrackingListParams
} from "../tracking-list-url";
import { BulkBidDeleteModal } from "./BulkBidDeleteModal";
import { BulkBidImportModal } from "./BulkBidImportModal";
import { PaginationControls } from "./PaginationControls";
import { RichTextContent, RichTextEditor } from "./RichTextEditor";
import { TrackingListControls } from "./TrackingListControls";
import { WorkspaceShell } from "./WorkspaceShell";

export function BidsPage({
  session,
  workspaceSession,
  onRecoverPassword,
  onSignOut
}: {
  session: AuthSession;
  workspaceSession: WorkspaceSession;
  onRecoverPassword: () => void;
  onSignOut: () => void;
}) {
  const slug = workspaceSession.workspace.slug;
  const memberId = workspaceSession.member.id;
  const isAdmin = workspaceSession.member.roleKeys.includes("admin");
  const [adminReviewError, setAdminReviewError] = useState<string | null>(null);
  const [adminReviewBid, setAdminReviewBid] = useState<BidRecord | null>(null);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchParamsValue = searchParams.toString();
  const listQuery = useMemo(
    () => ({
      ...trackingListQueryFromParams(new URLSearchParams(searchParamsValue)),
      jobMarketId: undefined
    }),
    [searchParamsValue]
  );
  const requestedBidId = searchParams.get("bidId");
  const creating = searchParams.get("modal") === "new";
  const queryClient = useQueryClient();
  const exportMutation = useMutation({
    mutationFn: async () => {
      const { records } = await fetchPendingBidExport(session, slug);
      if (!records.length) throw new Error("You have no pending applications to export.");
      await downloadPendingBids(records);
    }
  });
  const [exporting, setExporting] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [checkedBidIds, setCheckedBidIds] = useState<string[]>([]);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [company, setCompany] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [jobLink, setJobLink] = useState("");
  const [jobDescription, setJobDescription] = useState<RichTextDocument | null>(null);
  const [jobDescriptionExpanded, setJobDescriptionExpanded] = useState(false);
  const [selectedProfileIds, setSelectedProfileIds] = useState<string[]>([]);
  const [profileResumes, setProfileResumes] = useState<Record<string, string>>({});
  const [expandedProfileResumes, setExpandedProfileResumes] = useState<Record<string, boolean>>({});
  const [selectedBidId, setSelectedBidId] = useState<string | null>(null);
  const bidActionLocks = useRef(new Set<string>());
  const [pendingBidActions, setPendingBidActions] = useState<
    Record<string, "delete" | "applied" | "rejection">
  >({});
  function beginBidAction(bidId: string, action: "delete" | "applied" | "rejection") {
    if (bidActionLocks.current.has(bidId)) return false;
    bidActionLocks.current.add(bidId);
    setPendingBidActions((current) => ({ ...current, [bidId]: action }));
    return true;
  }
  function finishBidAction(bidId: string) {
    bidActionLocks.current.delete(bidId);
    setPendingBidActions((current) => {
      const next = { ...current };
      delete next[bidId];
      return next;
    });
  }
  const [companySearch, setCompanySearch] = useState("");
  const bidsQuery = useQuery({
    queryKey: ["tracking-bids", slug, memberId, listQuery],
    queryFn: () => fetchBids(session, slug, listQuery),
    refetchInterval: 60000,
    placeholderData: (previousData) => previousData
  });
  const requestedBidQuery = useQuery({
    queryKey: ["tracking-bid", slug, memberId, requestedBidId],
    queryFn: () => fetchBid(session, slug, requestedBidId as string),
    enabled: Boolean(requestedBidId)
  });
  const modalBid =
    bidsQuery.data?.bids.find((bid) => bid.id === requestedBidId) ??
    requestedBidQuery.data?.bid ??
    null;
  const editingBid = modalBid && canEditBid(modalBid) ? modalBid : null;
  const selectedBid = modalBid && !editingBid ? modalBid : null;
  const showBidForm = creating || Boolean(modalBid);
  const companySearchQuery = useQuery({
    queryKey: ["tracking-bid-company-search", slug, memberId, companySearch],
    queryFn: () =>
      fetchBids(session, slug, {
        page: 1,
        pageSize: 100,
        search: companySearch,
        sortBy: "datetime",
        sortDirection: "desc"
      }),
    enabled: creating && !modalBid && companySearch.length >= 2
  });
  const visibleBidIds = bidsQuery.data?.bids.map((bid) => bid.id) ?? [];
  const eligibilityQuery = useQuery({
    queryKey: ["application-eligibility", slug, memberId, visibleBidIds],
    queryFn: ({ signal, queryKey }) =>
      loadEligibilityBatches(
        visibleBidIds,
        (ids) => fetchApplicationEligibility(session, slug, ids, signal),
        (data) => queryClient.setQueryData(queryKey, data),
        signal
      ),
    retry: false,
    enabled: visibleBidIds.length > 0,
    refetchInterval: 30000
  });
  const eligibilityById = new Map(
    eligibilityQuery.data?.results.map((result) => [result.bidId, result])
  );
  function applicationBlocked(id: string) {
    const result = eligibilityById.get(id);
    return !!(result?.blacklisted || result?.previousOpening);
  }
  const [reviewEligibility, setReviewEligibility] = useState<EligibilityResult | null>(null);
  const rejectionMutation = useMutation({
    mutationFn: ({ bidId, rejected }: { bidId: string; rejected: boolean }) =>
      setBidRejected(session, slug, bidId, rejected),
    onSuccess: (result, { bidId }) => {
      updateBidRejectionCache(queryClient, slug, memberId, bidId, result.rejectedAt);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tracking-bids", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-bid", slug] }),
        queryClient.invalidateQueries({ queryKey: ["application-eligibility", slug] })
      ]);
    },
    onSettled: (_data, _error, { bidId }) => finishBidAction(bidId)
  });
  const appliedMutation = useMutation({
    onMutate: () => queryClient.cancelQueries({ queryKey: ["tracking-bids", slug, memberId] }),
    mutationFn: (bidId: string) => markBidApplied(session, slug, bidId),
    onSuccess: (result, bidId) => {
      updateBidActionCache(queryClient, slug, memberId, bidId, result.appliedAt);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tracking-bids", slug], refetchType: "none" }),
        queryClient.invalidateQueries({ queryKey: ["application-eligibility", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-bid", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-dashboard", slug] })
      ]);
    },
    onSettled: (_data, _error, bidId) => finishBidAction(bidId)
  });
  const adminApplyMutation = useMutation({
    mutationFn: ({
      bidId,
      appliedAt,
      reason
    }: {
      bidId: string;
      appliedAt: string;
      reason?: string;
    }) => adminMarkBidApplied(session, slug, bidId, { appliedAt, reason }),
    onMutate: () => queryClient.cancelQueries({ queryKey: ["tracking-bids", slug, memberId] }),
    onSuccess: async (result, { bidId }) => {
      updateBidActionCache(queryClient, slug, memberId, bidId, result.appliedAt);
      setAdminReviewBid(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tracking-bids", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-bid", slug] }),
        queryClient.invalidateQueries({ queryKey: ["application-eligibility", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-dashboard", slug] })
      ]);
    }
  });
  const updateListQuery = useCallback(
    (change: Partial<TrackingListQuery>) => {
      setSearchParams(updateTrackingListParams(new URLSearchParams(searchParamsValue), change), {
        replace: true
      });
    },
    [searchParamsValue, setSearchParams]
  );
  const createMutation = useMutation({
    onMutate: () => queryClient.cancelQueries({ queryKey: ["tracking-bids", slug, memberId] }),
    mutationFn: (input: Parameters<typeof createBid>[2]) => createBid(session, slug, input),
    onSuccess: async (result) => {
      addBidToCache(queryClient, slug, memberId, result.bid);
      setSearchParams(clearTrackingModalParams(new URLSearchParams(searchParamsValue)), {
        replace: true
      });
      setFormError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tracking-bids", slug], refetchType: "none" }),
        queryClient.invalidateQueries({ queryKey: ["application-eligibility", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-interviews", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-dashboard", slug] })
      ]);
    }
  });
  const updateMutation = useMutation({
    mutationFn: ({ bidId, input }: { bidId: string; input: Parameters<typeof updateBid>[3] }) =>
      updateBid(session, slug, bidId, input),
    onSuccess: async () => {
      setSearchParams(clearTrackingModalParams(new URLSearchParams(searchParamsValue)), {
        replace: true
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tracking-bids", slug] }),
        queryClient.invalidateQueries({ queryKey: ["application-eligibility", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-interviews", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-dashboard", slug] })
      ]);
    }
  });
  const deleteMutation = useMutation({
    mutationFn: (bidId: string) => deleteBidRecord(session, slug, bidId),
    onSuccess: (_result, bidId) => {
      updateBidActionCache(queryClient, slug, memberId, bidId);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tracking-bids", slug] }),
        queryClient.invalidateQueries({ queryKey: ["application-eligibility", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-interviews", slug] }),
        queryClient.invalidateQueries({ queryKey: ["tracking-dashboard", slug] })
      ]);
    },
    onSettled: (_data, _error, bidId) => finishBidAction(bidId)
  });
  const deleteSelectedMutation = useMutation({
    mutationFn: (bidIds: string[]) => bulkDeleteBids(session, slug, { bidIds }),
    onSuccess: () => setCheckedBidIds([]),
    onSettled: async (_result, _error, bidIds) => {
      try {
        await refreshAfterBulkDelete();
      } finally {
        bidIds.forEach(finishBidAction);
      }
    }
  });

  async function refreshAfterBulkDelete() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tracking-bids", slug] }),
      queryClient.invalidateQueries({ queryKey: ["application-eligibility", slug] }),
      queryClient.invalidateQueries({ queryKey: ["tracking-bid", slug] }),
      queryClient.invalidateQueries({ queryKey: ["tracking-interviews", slug] }),
      queryClient.invalidateQueries({ queryKey: ["tracking-dashboard", slug] })
    ]);
  }

  const companyMatches = useMemo(
    () =>
      matchingCompanyBids(company, [
        ...(bidsQuery.data?.bids ?? []),
        ...(companySearchQuery.data?.bids ?? []),
        ...(bidsQuery.data?.suggestionBids ?? [])
      ]),
    [bidsQuery.data?.bids, bidsQuery.data?.suggestionBids, company, companySearchQuery.data?.bids]
  );
  const formProfiles = useMemo(
    () => [
      ...new Map(
        [...(bidsQuery.data?.profiles ?? []), ...(modalBid?.profiles ?? [])].map((profile) => [
          profile.id,
          profile
        ])
      ).values()
    ],
    [bidsQuery.data?.profiles, modalBid]
  );
  const formMarkets = useMemo(
    () => [
      ...new Map(
        [...(bidsQuery.data?.markets ?? []), ...(modalBid ? [modalBid.jobMarket] : [])].map(
          (market) => [market.id, market]
        )
      ).values()
    ],
    [bidsQuery.data?.markets, modalBid]
  );
  const showActions = Boolean(
    bidsQuery.data?.bids.some(
      (bid) =>
        canDeleteBid(bid) ||
        (bidsQuery.data?.canCreateInterview && bid.profiles.some((profile) => !profile.deletedAt))
    )
  );
  const selectableBids = bidsQuery.isPlaceholderData
    ? []
    : (bidsQuery.data?.bids ?? []).filter((bid) => canDeleteBid(bid) && !pendingBidActions[bid.id]);
  const checkedBids = selectableBids.filter((bid) => checkedBidIds.includes(bid.id));
  const showSelection = Boolean(bidsQuery.data?.bids.some(canDeleteBid));
  const columnCount = 7 + Number(showActions) + Number(showSelection);
  const requiresAdminReason = adminReviewBid?.createdByMemberId !== memberId;
  const bidMutationPending = createMutation.isPending || updateMutation.isPending;
  const bidFormDisabled = bidMutationPending || Boolean(selectedBid);

  useEffect(() => {
    setBulkImporting(false);
    setBulkDeleting(false);
  }, [memberId]);

  useEffect(() => {
    setCheckedBidIds([]);
  }, [slug, memberId, listQuery]);

  useEffect(() => {
    if (!modalBid) {
      return;
    }
    setCompany(modalBid.company);
    setJobTitle(modalBid.jobTitle);
    setJobLink(modalBid.jobLink);
    setJobDescription(
      typeof modalBid.jobDescription === "string"
        ? (plainTextToRichText(modalBid.jobDescription) ?? null)
        : modalBid.jobDescription
    );
    setJobDescriptionExpanded(false);
    setSelectedProfileIds(modalBid.profiles.map((profile) => profile.id));
    setProfileResumes(
      Object.fromEntries(
        modalBid.profiles.map((profile) => [profile.id, profile.resumeHtml ?? profile.resume ?? ""])
      )
    );
    setExpandedProfileResumes({});
    setSelectedBidId(null);
    setFormError(null);
  }, [modalBid]);

  useEffect(() => {
    const nextSearch = company.trim();
    if (!creating || modalBid || nextSearch.length < 2) {
      setCompanySearch("");
      return;
    }

    const timer = window.setTimeout(() => setCompanySearch(nextSearch), 300);
    return () => window.clearTimeout(timer);
  }, [company, creating, modalBid]);

  function openBidForm() {
    setCompany("");
    setJobTitle("");
    setJobLink("");
    setJobDescription(null);
    setJobDescriptionExpanded(false);
    setSelectedProfileIds([]);
    setProfileResumes({});
    setExpandedProfileResumes({});
    setSelectedBidId(null);
    setFormError(null);
    createMutation.reset();
    updateMutation.reset();
    const next = clearTrackingModalParams(new URLSearchParams(searchParamsValue));
    next.set("modal", "new");
    setSearchParams(next);
  }

  function openBidView(bid: BidRecord) {
    populateBidForm(bid);
    createMutation.reset();
    updateMutation.reset();
    const next = clearTrackingModalParams(new URLSearchParams(searchParamsValue));
    next.set("bidId", bid.id);
    setSearchParams(next);
  }

  function populateBidForm(bid: BidRecord) {
    setCompany(bid.company);
    setJobTitle(bid.jobTitle);
    setJobLink(bid.jobLink);
    setJobDescription(
      typeof bid.jobDescription === "string"
        ? (plainTextToRichText(bid.jobDescription) ?? null)
        : bid.jobDescription
    );
    setJobDescriptionExpanded(false);
    setSelectedProfileIds(bid.profiles.map((profile) => profile.id));
    setProfileResumes(
      Object.fromEntries(
        bid.profiles.map((profile) => [profile.id, profile.resumeHtml ?? profile.resume ?? ""])
      )
    );
    setExpandedProfileResumes({});
    setSelectedBidId(null);
    setFormError(null);
  }

  function closeBidForm() {
    if (!createMutation.isPending && !updateMutation.isPending) {
      setSearchParams(clearTrackingModalParams(new URLSearchParams(searchParamsValue)), {
        replace: true
      });
      setFormError(null);
    }
  }

  return (
    <WorkspaceShell
      session={session}
      workspaceSession={workspaceSession}
      view="bids"
      onRecoverPassword={onRecoverPassword}
      onSignOut={onSignOut}
    >
      <section className="panel">
        <div className="panel-header">
          <div>
            <BriefcaseBusiness aria-hidden="true" />
            <h3>Bid Tracking</h3>
          </div>
          <div className="panel-actions">
            <button
              className="icon-button"
              type="button"
              title="Refresh bids"
              aria-label="Refresh bids"
              disabled={bidsQuery.isFetching}
              onClick={() => void bidsQuery.refetch()}
            >
              <RefreshCw
                className={bidsQuery.isFetching ? "spin-icon" : undefined}
                aria-hidden="true"
              />
            </button>
            {bidsQuery.data?.canCreate ? (
              <>
                <button
                  className="secondary-action small"
                  type="button"
                  disabled={!bidsQuery.data.markets.length}
                  onClick={() => setBulkImporting(true)}
                >
                  <FileUp aria-hidden="true" />
                  Import spreadsheet
                </button>
                <button
                  className="secondary-action small"
                  type="button"
                  onClick={() => setBulkDeleting(true)}
                >
                  <Trash2 aria-hidden="true" /> Bulk delete
                </button>
                <button
                  className="secondary-action small"
                  type="button"
                  disabled={exportMutation.isPending}
                  title={
                    isAdmin
                      ? "Choose bidders and profiles to export pending applications"
                      : "Download all your pending applications across every page"
                  }
                  onClick={() => (isAdmin ? setExporting(true) : exportMutation.mutate())}
                >
                  {exportMutation.isPending ? (
                    <LoaderCircle className="spin-icon" aria-hidden="true" />
                  ) : (
                    <Download aria-hidden="true" />
                  )}{" "}
                  Export pending (.xlsx)
                </button>
                <button
                  className="primary-action small"
                  type="button"
                  disabled={!bidsQuery.data.profiles.length || !bidsQuery.data.markets.length}
                  title={
                    !bidsQuery.data.profiles.length
                      ? "An admin must add a profile first"
                      : !bidsQuery.data.markets.length
                        ? "An admin must add a job market first"
                        : undefined
                  }
                  onClick={openBidForm}
                >
                  <Plus aria-hidden="true" />
                  Save bid
                </button>
              </>
            ) : null}
          </div>
        </div>

        {bidsQuery.data ? (
          <TrackingListControls
            bidFilters
            members={isAdmin ? bidsQuery.data.filterMembers : undefined}
            query={listQuery}
            profiles={bidsQuery.data.filterProfiles}
            markets={bidsQuery.data.filterMarkets}
            disabled={false}
            onChange={updateListQuery}
          />
        ) : null}

        {bidsQuery.isError && !bidsQuery.data ? (
          <p className="form-error">{errorMessage(bidsQuery.error)}</p>
        ) : bidsQuery.isLoading ? (
          <RecordLoading label="Loading bids" />
        ) : bidsQuery.data ? (
          <>
            <PaginationControls
              label="Bids pagination above table"
              pagination={bidsQuery.data.pagination}
              disabled={bidsQuery.isFetching}
              onPageChange={(page) => updateListQuery({ page })}
              onPageSizeChange={(pageSize) => updateListQuery({ pageSize, page: 1 })}
            />
            {checkedBids.length || deleteSelectedMutation.isPending ? (
              <button
                className="secondary-action small danger-action"
                type="button"
                disabled={deleteSelectedMutation.isPending}
                onClick={() => {
                  if (
                    !checkedBids.length ||
                    !window.confirm(
                      `Permanently delete ${checkedBids.length} selected ${checkedBids.length === 1 ? "bid" : "bids"}? Linked interviews will also be deleted.`
                    )
                  )
                    return;
                  const ids = checkedBids.map((bid) => bid.id);
                  if (ids.some((id) => bidActionLocks.current.has(id))) return;
                  ids.forEach((id) => beginBidAction(id, "delete"));
                  deleteSelectedMutation.mutate(ids);
                }}
              >
                <Trash2 aria-hidden="true" />
                {deleteSelectedMutation.isPending
                  ? "Deleting selected…"
                  : `Delete selected (${checkedBids.length})`}
              </button>
            ) : null}
            {deleteSelectedMutation.isError ? (
              <p className="form-error" role="alert">
                {errorMessage(deleteSelectedMutation.error)}
              </p>
            ) : deleteSelectedMutation.data ? (
              <p role="status">
                {deleteSelectedMutation.data.deleted} deleted.
                {deleteSelectedMutation.data.skipped
                  ? ` ${deleteSelectedMutation.data.skipped} skipped.`
                  : ""}
              </p>
            ) : null}
            <div className="table-wrap">
              <table className="tracking-table tracking-record-table bid-review-table">
                <thead>
                  <tr>
                    {showSelection ? (
                      <th className="tracking-table-select-cell">
                        <input
                          type="checkbox"
                          aria-label="Select deletable bids on this page"
                          checked={
                            selectableBids.length > 0 &&
                            checkedBids.length === selectableBids.length
                          }
                          disabled={!selectableBids.length || deleteSelectedMutation.isPending}
                          ref={(input) => {
                            if (input)
                              input.indeterminate =
                                checkedBids.length > 0 &&
                                checkedBids.length < selectableBids.length;
                          }}
                          onChange={(event) =>
                            setCheckedBidIds(
                              event.target.checked ? selectableBids.map((bid) => bid.id) : []
                            )
                          }
                        />
                      </th>
                    ) : null}
                    <th>Job</th>
                    <th className="bid-profiles-cell">Profiles</th>
                    <th>Resumes</th>
                    <th>Bidder</th>
                    <th>Bid date</th>
                    <th>Interviews</th>
                    <th>Job link</th>
                    {showActions ? <th>Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {bidsQuery.isPlaceholderData ? (
                    <TableLoadingRow colSpan={columnCount} label="Loading bid results" />
                  ) : bidsQuery.data.bids.length ? (
                    bidsQuery.data.bids.map((bid) => (
                      <tr
                        key={bid.id}
                        className={`tracking-row-clickable${
                          pendingBidActions[bid.id] ? " tenant-row-pending" : ""
                        }`}
                        aria-busy={Boolean(pendingBidActions[bid.id])}
                        tabIndex={0}
                        onClick={() => openBidView(bid)}
                        onKeyDown={(event) => {
                          if (
                            event.target === event.currentTarget &&
                            (event.key === "Enter" || event.key === " ")
                          ) {
                            event.preventDefault();
                            openBidView(bid);
                          }
                        }}
                      >
                        {showSelection ? (
                          <td
                            className="tracking-table-select-cell"
                            onClick={(event) => event.stopPropagation()}
                          >
                            {canDeleteBid(bid) ? (
                              <input
                                type="checkbox"
                                aria-label={`Select ${bid.jobTitle} at ${bid.company}`}
                                checked={checkedBidIds.includes(bid.id)}
                                disabled={
                                  Boolean(pendingBidActions[bid.id]) ||
                                  deleteSelectedMutation.isPending
                                }
                                onChange={(event) => {
                                  const checked = event.target.checked;
                                  setCheckedBidIds((current) =>
                                    checked
                                      ? [...current, bid.id]
                                      : current.filter((id) => id !== bid.id)
                                  );
                                }}
                              />
                            ) : null}
                          </td>
                        ) : null}
                        <td>
                          <strong>{bid.jobTitle}</strong>
                          <span>{bid.company}</span>
                          {bid.jobDescription ? (
                            <details
                              className="record-details"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <summary>Description</summary>
                              <RichTextContent value={bid.jobDescription} />
                            </details>
                          ) : null}
                        </td>
                        <td className="bid-profiles-cell">
                          <div className="profile-tags">
                            {bid.profiles.map((profile) => (
                              <span
                                className={profile.deletedAt ? "deleted-profile-tag" : undefined}
                                key={profile.id}
                              >
                                {profile.name}
                                {profile.deletedAt ? " (deleted)" : ""}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>
                          <div className="resume-list">
                            {bid.profiles.map((profile) => (
                              <details
                                className="record-details"
                                key={profile.id}
                                onClick={(event) => event.stopPropagation()}
                              >
                                <summary>{profile.name}</summary>
                                <p className="plain-resume">
                                  {profile.resumeHtml ?? profile.resume ?? "No resume stored."}
                                </p>
                              </details>
                            ))}
                          </div>
                        </td>
                        <td className="bidder-cell">
                          <span>{bid.bidder?.name ?? "Former member"}</span>
                          {bid.appliedRecordedBy &&
                          bid.appliedRecordedBy.id !== bid.createdByMemberId ? (
                            <span
                              title={`Marked applied by ${bid.appliedRecordedBy.name}${bid.appliedRecordedAt ? ` at ${displayDate(bid.appliedRecordedAt)}` : ""}`}
                            >
                              {bid.appliedRecordedBy.name}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          {displayDate(bid.bidAt)}
                          <div>
                            {bid.rejectedAt
                              ? "Rejected"
                              : bid.appliedAt
                                ? "Applied"
                                : bid.expired
                                  ? "Expired"
                                  : "Pending"}
                          </div>
                          {bid.appliedAt &&
                          (workspaceSession.member.roleKeys.includes("admin") ||
                            (workspaceSession.member.roleKeys.includes("bidder") &&
                              bid.createdByMemberId === memberId)) ? (
                            <button
                              className="secondary-action small"
                              type="button"
                              disabled={Boolean(pendingBidActions[bid.id])}
                              onClick={(event) => {
                                event.stopPropagation();
                                if (
                                  window.confirm(
                                    bid.rejectedAt
                                      ? "Undo rejection? This application will count toward the company cooldown again."
                                      : "Mark this submitted application rejected by the company? Any company-specific reset period will still apply."
                                  )
                                ) {
                                  if (beginBidAction(bid.id, "rejection"))
                                    rejectionMutation.mutate({
                                      bidId: bid.id,
                                      rejected: !bid.rejectedAt
                                    });
                                }
                              }}
                            >
                              {pendingBidActions[bid.id] === "rejection"
                                ? "Saving…"
                                : bid.rejectedAt
                                  ? "Undo rejection"
                                  : "Mark rejected"}
                            </button>
                          ) : null}
                          {eligibilityById.has(bid.id) ? (
                            <ApplicationEligibilityBadge
                              result={eligibilityById.get(bid.id)!}
                              importedAt={bid.importedAt ?? null}
                              timeZone={eligibilityQuery.data!.rules.timeZone}
                              onReview={() => setReviewEligibility(eligibilityById.get(bid.id)!)}
                            />
                          ) : bid.importedAt ? (
                            <span className="record-muted">
                              {eligibilityQuery.data?.failedIds.includes(bid.id)
                                ? "Eligibility unavailable"
                                : "Checking eligibility…"}
                            </span>
                          ) : null}
                          {!bid.appliedAt && isAdmin ? (
                            <button
                              type="button"
                              className="secondary-action small"
                              disabled={
                                Boolean(pendingBidActions[bid.id]) || applicationBlocked(bid.id)
                              }
                              onClick={(event) => {
                                event.stopPropagation();
                                adminApplyMutation.reset();
                                setAdminReviewError(null);
                                setAdminReviewBid(bid);
                              }}
                            >
                              Mark applied
                            </button>
                          ) : null}
                          {!bid.appliedAt && !bid.expired && !isAdmin && canEditBid(bid) ? (
                            <button
                              className="secondary-action small"
                              type="button"
                              disabled={
                                Boolean(pendingBidActions[bid.id]) || applicationBlocked(bid.id)
                              }
                              onClick={(event) => {
                                event.stopPropagation();
                                if (
                                  window.confirm(
                                    "Mark this application as actually submitted now? This starts the company cooldown."
                                  )
                                ) {
                                  if (beginBidAction(bid.id, "applied"))
                                    appliedMutation.mutate(bid.id);
                                }
                              }}
                            >
                              {pendingBidActions[bid.id] === "applied"
                                ? "Marking…"
                                : "Mark applied"}
                            </button>
                          ) : null}
                        </td>
                        <td>
                          <BidReferenceInterviews
                            interviews={bid.referenceInterviews}
                            workspaceSlug={slug}
                            compact
                          />
                        </td>
                        <td>
                          <div className="record-links">
                            <a
                              href={bid.jobLink}
                              data-job-eligibility-link={slug === "big-ben" ? "" : undefined}
                              data-rghs-bid-id={slug === "big-ben" ? bid.id : undefined}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <ExternalLink aria-hidden="true" />
                              Open
                            </a>
                          </div>
                        </td>
                        {showActions ? (
                          <td>
                            <div className="record-actions">
                              {bidsQuery.data.canCreateInterview &&
                              bid.profiles.some((profile) => !profile.deletedAt) ? (
                                <button
                                  className="secondary-action compact-action"
                                  type="button"
                                  disabled={Boolean(pendingBidActions[bid.id])}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    navigate(paths.workspaceInterviewForBid(slug, bid.id));
                                  }}
                                >
                                  <CalendarPlus aria-hidden="true" />
                                  Interview
                                </button>
                              ) : null}
                              {canDeleteBid(bid) ? (
                                <button
                                  className="secondary-action compact-action danger-action"
                                  type="button"
                                  disabled={Boolean(pendingBidActions[bid.id])}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    const confirmed = window.confirm(
                                      `Delete the bid for "${bid.jobTitle}" at ${bid.company}? Existing interview history will be preserved.`
                                    );
                                    if (confirmed) {
                                      if (beginBidAction(bid.id, "delete"))
                                        deleteMutation.mutate(bid.id);
                                    }
                                  }}
                                >
                                  {pendingBidActions[bid.id] === "delete" ? (
                                    <LoaderCircle className="spin-icon" aria-hidden="true" />
                                  ) : (
                                    <Trash2 aria-hidden="true" />
                                  )}
                                  {pendingBidActions[bid.id] === "delete" ? "Deleting" : "Delete"}
                                </button>
                              ) : null}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    ))
                  ) : (
                    <tr className="tracking-table-empty-row">
                      <td colSpan={columnCount}>No bids match the current view.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <PaginationControls
              label="Bids pagination below table"
              pagination={bidsQuery.data.pagination}
              disabled={bidsQuery.isFetching}
              onPageChange={(page) => updateListQuery({ page })}
              onPageSizeChange={(pageSize) => updateListQuery({ pageSize, page: 1 })}
            />
            {bidsQuery.isError ? (
              <p className="form-error">{errorMessage(bidsQuery.error)}</p>
            ) : null}
          </>
        ) : null}
        {deleteMutation.isError ? (
          <p className="form-error">{errorMessage(deleteMutation.error)}</p>
        ) : null}
        {requestedBidQuery.isError ? (
          <p className="form-error">{errorMessage(requestedBidQuery.error)}</p>
        ) : null}
      </section>

      {exporting && isAdmin && bidsQuery.data ? (
        <PendingBidExportModal
          session={session}
          slug={slug}
          members={bidsQuery.data.filterMembers ?? []}
          profiles={bidsQuery.data.filterProfiles}
          initialMemberId={listQuery.memberId}
          initialProfileId={listQuery.profileId}
          onClose={() => setExporting(false)}
        />
      ) : null}
      {exportMutation.error ? (
        <p className="form-error" role="alert">
          {errorMessage(exportMutation.error)}
        </p>
      ) : null}
      {rejectionMutation.error ? (
        <p className="form-error" role="alert">
          {errorMessage(rejectionMutation.error)}
        </p>
      ) : null}
      {eligibilityQuery.data?.failedIds.length ? (
        <p className="form-error">
          Eligibility unavailable for {eligibilityQuery.data.failedIds.length} records.{" "}
          <button
            type="button"
            disabled={eligibilityQuery.isFetching}
            onClick={() => void eligibilityQuery.refetch()}
          >
            Retry eligibility
          </button>
        </p>
      ) : null}
      {eligibilityQuery.error || appliedMutation.error ? (
        <p className="form-error">
          {errorMessage(eligibilityQuery.error ?? appliedMutation.error)}
        </p>
      ) : null}
      {adminReviewBid ? (
        <Modal
          title={requiresAdminReason ? "Record application on behalf of bidder" : "Mark applied"}
          onClose={() => {
            if (!adminApplyMutation.isPending) setAdminReviewBid(null);
          }}
        >
          <form
            className="modal-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const appliedAt = localDateTimeToIso(String(form.get("appliedAt") ?? ""));
              if (!appliedAt) {
                setAdminReviewError(
                  "Choose a valid Central date/time; that time may not exist during daylight saving."
                );
                return;
              }
              setAdminReviewError(null);
              if (appliedAt)
                adminApplyMutation.mutate({
                  bidId: adminReviewBid.id,
                  appliedAt,
                  reason: requiresAdminReason ? String(form.get("reason") ?? "") : undefined
                });
            }}
          >
            <p>
              {adminReviewBid.bidder?.name ?? "Former member"} — {adminReviewBid.company} —{" "}
              {adminReviewBid.jobTitle}
            </p>
            <label>
              Actual application time (America/Chicago)
              <input
                type="datetime-local"
                name="appliedAt"
                required
                defaultValue={localDateTimeValue()}
                max={localDateTimeValue()}
                disabled={adminApplyMutation.isPending}
              />
            </label>
            {requiresAdminReason ? (
              <>
                <label>
                  Reason / screenshot reference
                  <textarea
                    name="reason"
                    required
                    maxLength={2000}
                    disabled={adminApplyMutation.isPending}
                  />
                </label>
                <p>
                  The bidder remains the owner. Your name will be recorded as the person marking
                  this application applied.
                </p>
              </>
            ) : null}
            {adminReviewError ? <p className="form-error">{adminReviewError}</p> : null}
            {adminApplyMutation.error ? (
              <p className="form-error">{errorMessage(adminApplyMutation.error)}</p>
            ) : null}
            <button
              type="submit"
              className="primary-action"
              disabled={adminApplyMutation.isPending || applicationBlocked(adminReviewBid.id)}
            >
              {adminApplyMutation.isPending ? "Saving…" : "Mark applied"}
            </button>
          </form>
        </Modal>
      ) : null}
      {reviewEligibility ? (
        <Modal
          title="Company application history"
          size="large"
          onClose={() => setReviewEligibility(null)}
        >
          <div className="modal-form">
            <p>
              {eligibilityQuery.data?.rules.cooldownDays}-day default cooldown. Company-specific
              reset periods run from application even after rejection. Same-profile company matches
              across all bidders. Earlier pending import rows also count. An earlier application to
              the same opening blocks another submission, including after rejection. A matching
              company and title alone prompts a review. Company reset periods and blacklists still
              apply.
            </p>
            {reviewEligibility.blacklistMatches?.map((entry) => (
              <p key={entry.id}>
                ⛔ {entry.company} —{" "}
                {entry.profileId
                  ? (bidsQuery.data?.filterProfiles.find((p) => p.id === entry.profileId)?.name ??
                    "Former profile")
                  : "Global — all profiles"}
                {entry.reason ? `: ${entry.reason}` : ""}
              </p>
            ))}
            <p>
              {reviewEligibility.blacklisted
                ? "⛔ Blacklisted"
                : reviewEligibility.duplicated
                  ? "❌ Duplicated"
                  : reviewEligibility.possibleRepeat
                    ? "⚠ Possible repeat"
                    : "✅ Applicable"}
            </p>
            {reviewEligibility.previousOpening && (
              <p>
                This profile already applied to this opening on{" "}
                {displayDate(reviewEligibility.previousOpening.appliedAt, "second")}.{" "}
                <Link
                  to={paths.workspaceBid(slug, reviewEligibility.previousOpening.bidId)}
                  onClick={() => setReviewEligibility(null)}
                >
                  View prior application
                </Link>
              </p>
            )}
            {reviewEligibility.possibleRepeat && (
              <p>
                Possible repeat. This profile previously applied to a role with the same company and
                title. Compare the postings before applying.
              </p>
            )}
            {reviewEligibility.matches.length ? (
              <table className="tracking-table">
                <thead>
                  <tr>
                    <th>Company / role</th>
                    <th>Date / state</th>
                    <th>Matching profiles</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {reviewEligibility.matches.map((match) => (
                    <tr key={match.id}>
                      <td>
                        {match.deleted ? (
                          <span>
                            {match.company} — {match.jobTitle} (deleted)
                          </span>
                        ) : (
                          <Link
                            to={paths.workspaceBid(slug, match.id)}
                            onClick={() => setReviewEligibility(null)}
                          >
                            {match.company} — {match.jobTitle}
                          </Link>
                        )}
                      </td>
                      <td>
                        {displayDate(match.appliedAt ?? match.importedAt, "second")} /{" "}
                        {match.rejectedAt ? "Rejected" : match.appliedAt ? "Applied" : "Pending"}
                      </td>
                      <td>
                        {match.profileIds
                          .map(
                            (id) =>
                              bidsQuery.data?.filterProfiles.find((profile) => profile.id === id)
                                ?.name ?? "Former profile"
                          )
                          .join(", ")}
                      </td>
                      <td>
                        {match.reason}
                        {match.resetUntil && (
                          <div>Eligible again {displayDate(match.resetUntil, "second")}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : !reviewEligibility.previousOpening ? (
              <p>No earlier matching applications or pending import rows.</p>
            ) : null}
            <p>To skip this role, close this dialog and delete its pending bid from the table.</p>
          </div>
        </Modal>
      ) : null}

      {bulkDeleting && bidsQuery.data ? (
        <BulkBidDeleteModal
          key={`${slug}:${memberId}`}
          session={session}
          slug={slug}
          profiles={bidsQuery.data.filterProfiles}
          initialQuery={listQuery}
          members={isAdmin ? bidsQuery.data.filterMembers : undefined}
          isAdmin={isAdmin}
          onClose={() => setBulkDeleting(false)}
          onDeleted={refreshAfterBulkDelete}
        />
      ) : null}

      {showBidForm && bidsQuery.data ? (
        <Modal
          title={selectedBid ? "Bid Details" : editingBid ? "Edit Bid" : "Save Bid"}
          size="large"
          onClose={closeBidForm}
        >
          <form
            className="modal-form"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              if (selectedBid) {
                return;
              }
              const form = new FormData(event.currentTarget);
              if (!selectedProfileIds.length) {
                setFormError("Select at least one bid profile.");
                return;
              }
              const bidAt = localDateTimeToIso(fieldValue(form, "bidAt"));
              if (!bidAt) {
                setFormError("Enter a valid bid date and time.");
                return;
              }
              setFormError(null);
              const input = {
                jobTitle: fieldValue(form, "jobTitle"),
                company: fieldValue(form, "company"),
                jobLink: fieldValue(form, "jobLink"),
                bidAt,
                jobMarketId: fieldValue(form, "jobMarketId"),
                jobDescription:
                  jobDescription && !isRichTextEmpty(jobDescription) ? jobDescription : undefined,
                profileIds: selectedProfileIds,
                profileResumes: selectedProfileIds.flatMap((profileId) => {
                  const resume = profileResumes[profileId]?.trim();
                  return resume ? [{ profileId, resume }] : [];
                })
              };
              if (editingBid) {
                updateMutation.mutate({ bidId: editingBid.id, input });
              } else {
                createMutation.mutate(input);
              }
            }}
          >
            <div className="form-grid">
              <label>
                Job company
                <input
                  name="company"
                  required
                  minLength={2}
                  maxLength={180}
                  autoComplete="organization"
                  value={company}
                  disabled={bidFormDisabled}
                  onChange={(event) => {
                    setCompany(event.target.value);
                    setSelectedBidId(null);
                    setFormError(null);
                  }}
                />
              </label>
              <label>
                Job market
                <select
                  name="jobMarketId"
                  required
                  defaultValue={modalBid?.jobMarket.id ?? bidsQuery.data.markets[0]?.id}
                  disabled={bidFormDisabled}
                >
                  {formMarkets.map((market) => (
                    <option value={market.id} key={market.id}>
                      {market.name}
                      {market.deletedAt ? " (deleted)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {selectedBid ? (
                <label>
                  Bid created by
                  <input value={selectedBid.bidder?.name ?? "Former member"} disabled readOnly />
                </label>
              ) : null}
            </div>

            {!modalBid && companyMatches.length ? (
              <section className="bid-company-matches" aria-live="polite">
                <h4>Similar company bids</h4>
                <div className="table-wrap">
                  <table className="bid-match-table">
                    <thead>
                      <tr>
                        <th>Date/time</th>
                        <th>Company name</th>
                        <th>Job title</th>
                        <th>Job link</th>
                        <th>Profiles</th>
                      </tr>
                    </thead>
                    <tbody>
                      {companyMatches.map((bid) => (
                        <tr
                          key={bid.id}
                          className={selectedBidId === bid.id ? "bid-match-selected" : undefined}
                        >
                          <td>{displayDate(bid.bidAt)}</td>
                          <td>{bid.company}</td>
                          <td>
                            <button
                              className="bid-match-select"
                              type="button"
                              disabled={bidFormDisabled}
                              aria-pressed={selectedBidId === bid.id}
                              aria-label={`Use job details for ${bid.jobTitle}`}
                              onClick={() => {
                                setJobTitle(bid.jobTitle);
                                setJobLink(bid.jobLink);
                                setSelectedBidId(bid.id);
                                setFormError(null);
                              }}
                            >
                              {bid.jobTitle}
                            </button>
                          </td>
                          <td>
                            <a
                              className="record-link"
                              href={bid.jobLink}
                              data-job-eligibility-link={slug === "big-ben" ? "" : undefined}
                              data-rghs-bid-id={
                                slug === "big-ben" && bid.createdByMemberId === memberId
                                  ? bid.id
                                  : undefined
                              }
                              target="_blank"
                              rel="noreferrer"
                            >
                              <ExternalLink aria-hidden="true" />
                              Open
                            </a>
                          </td>
                          <td>
                            <div className="profile-tags compact-profile-tags">
                              {bid.profiles.map((profile) => (
                                <span key={profile.id}>{profile.name}</span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}

            <div className="form-grid">
              <label>
                Job title
                <input
                  name="jobTitle"
                  required
                  minLength={2}
                  maxLength={180}
                  value={jobTitle}
                  disabled={bidFormDisabled}
                  onChange={(event) => {
                    setJobTitle(event.target.value);
                    setSelectedBidId(null);
                    setFormError(null);
                  }}
                />
              </label>
              <label>
                Job link
                <input
                  name="jobLink"
                  type="url"
                  required
                  value={jobLink}
                  disabled={bidFormDisabled}
                  onChange={(event) => {
                    setJobLink(event.target.value);
                    setSelectedBidId(null);
                    setFormError(null);
                  }}
                />
                {selectedBid ? (
                  <a
                    className="record-link"
                    href={selectedBid.jobLink}
                    data-job-eligibility-link={slug === "big-ben" ? "" : undefined}
                    data-rghs-bid-id={
                      slug === "big-ben" && selectedBid.createdByMemberId === memberId
                        ? selectedBid.id
                        : undefined
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink aria-hidden="true" />
                    Open job posting
                  </a>
                ) : null}
              </label>
            </div>
            <label>
              Bid date and time (Central Time — America/Chicago)
              <input
                name="bidAt"
                type="datetime-local"
                required
                defaultValue={localDateTimeValue(modalBid ? new Date(modalBid.bidAt) : new Date())}
                disabled={bidFormDisabled}
              />
            </label>
            {modalBid ? (
              <section className="bid-reference-section">
                {modalBid.appliedAt ? (
                  <p>
                    Applied: {displayDate(modalBid.appliedAt, "second")}
                    {modalBid.appliedRecordedAt
                      ? ` · Recorded: ${displayDate(modalBid.appliedRecordedAt, "second")}`
                      : ""}
                    {modalBid.appliedRecordedBy
                      ? ` · Marked by: ${modalBid.appliedRecordedBy.name}`
                      : ""}
                  </p>
                ) : null}
                <h4>Interviews</h4>
                <BidReferenceInterviews
                  interviews={modalBid.referenceInterviews}
                  workspaceSlug={slug}
                />
              </section>
            ) : null}
            <div className="collapsible-field">
              <div className="collapsible-field-header">
                <span className="field-label">
                  Job description <span className="optional-label">Optional</span>
                </span>
                <div className="field-action-row">
                  <button
                    className="icon-button compact-copy-button"
                    type="button"
                    title="Copy"
                    aria-label="Copy job description"
                    disabled={!richTextPlainText(jobDescription).trim()}
                    onClick={() =>
                      void copyToClipboard(richTextPlainText(jobDescription), setFormError)
                    }
                  >
                    <Copy aria-hidden="true" />
                  </button>
                  <button
                    className="collapsible-toggle-button"
                    type="button"
                    onClick={() => setJobDescriptionExpanded((expanded) => !expanded)}
                  >
                    {jobDescriptionExpanded ? "Show less" : "Show more"}
                  </button>
                </div>
              </div>
              <div
                className={`collapsible-input-shell ${
                  jobDescriptionExpanded ? "expanded" : "collapsed"
                }`}
              >
                <RichTextEditor
                  value={jobDescription}
                  disabled={bidFormDisabled}
                  onChange={setJobDescription}
                />
              </div>
            </div>
            <fieldset className="profile-selector">
              <legend>Bid profiles</legend>
              {formProfiles.map((profile) => (
                <label key={profile.id}>
                  <input
                    type="checkbox"
                    value={profile.id}
                    checked={selectedProfileIds.includes(profile.id)}
                    disabled={bidFormDisabled}
                    onChange={(event) => {
                      setSelectedProfileIds((current) =>
                        event.target.checked
                          ? [...current, profile.id]
                          : current.filter((profileId) => profileId !== profile.id)
                      );
                      if (!event.target.checked) {
                        setProfileResumes((current) => {
                          const next = { ...current };
                          delete next[profile.id];
                          return next;
                        });
                        setExpandedProfileResumes((current) => {
                          const next = { ...current };
                          delete next[profile.id];
                          return next;
                        });
                      }
                      setFormError(null);
                    }}
                  />
                  {profile.name}
                </label>
              ))}
            </fieldset>
            {selectedProfileIds.length ? (
              <fieldset className="profile-resume-editor">
                <legend>Resume per profile (optional)</legend>
                {selectedProfileIds.map((profileId) => {
                  const profile = formProfiles.find((item) => item.id === profileId);
                  if (!profile) {
                    return null;
                  }
                  const resumeValue = profileResumes[profile.id] ?? "";
                  const expanded = expandedProfileResumes[profile.id] ?? false;
                  return (
                    <div className="collapsible-field" key={profile.id}>
                      <div className="collapsible-field-header">
                        <span className="field-label">
                          {profile.name} <span className="optional-label">Optional</span>
                        </span>
                        <div className="field-action-row">
                          <button
                            className="icon-button compact-copy-button"
                            type="button"
                            title="Copy"
                            aria-label={`Copy resume for ${profile.name}`}
                            disabled={!resumeValue.trim()}
                            onClick={() => void copyToClipboard(resumeValue, setFormError)}
                          >
                            <Copy aria-hidden="true" />
                          </button>
                          <button
                            className="secondary-action compact-print-button"
                            type="button"
                            title="Print PDF"
                            aria-label={`Print resume for ${profile.name}`}
                            disabled={!resumeValue.trim()}
                            onClick={() => printResume(resumeValue, profile.name, setFormError)}
                          >
                            <Printer aria-hidden="true" />
                            Print PDF
                          </button>
                          <button
                            className="collapsible-toggle-button"
                            type="button"
                            onClick={() =>
                              setExpandedProfileResumes((current) => ({
                                ...current,
                                [profile.id]: !expanded
                              }))
                            }
                          >
                            {expanded ? "Show less" : "Show more"}
                          </button>
                        </div>
                      </div>
                      <div
                        className={`collapsible-input-shell ${expanded ? "expanded" : "collapsed"}`}
                      >
                        <textarea
                          rows={8}
                          maxLength={250000}
                          value={resumeValue}
                          disabled={bidFormDisabled}
                          placeholder={`Paste the resume used for ${profile.name}`}
                          onChange={(event) => {
                            setProfileResumes((current) => ({
                              ...current,
                              [profile.id]: event.target.value
                            }));
                            setFormError(null);
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </fieldset>
            ) : null}
            {formError ? <p className="form-error">{formError}</p> : null}
            {createMutation.isError || updateMutation.isError ? (
              <p className="form-error">
                {errorMessage(createMutation.error ?? updateMutation.error)}
              </p>
            ) : null}
            <div className="modal-actions">
              <button
                className="secondary-action"
                type="button"
                disabled={bidMutationPending}
                onClick={closeBidForm}
              >
                <X aria-hidden="true" />
                {selectedBid ? "Close" : "Cancel"}
              </button>
              {!selectedBid ? (
                <button
                  className="primary-action small"
                  type="submit"
                  disabled={bidMutationPending}
                >
                  <Save aria-hidden="true" />
                  {createMutation.isPending || updateMutation.isPending
                    ? "Saving"
                    : editingBid
                      ? "Save changes"
                      : "Save bid"}
                </button>
              ) : null}
            </div>
          </form>
        </Modal>
      ) : null}
      {bulkImporting && bidsQuery.data ? (
        <BulkBidImportModal
          session={session}
          slug={slug}
          memberId={memberId}
          profiles={bidsQuery.data.profiles}
          markets={bidsQuery.data.markets}
          onClose={() => setBulkImporting(false)}
          onImported={() => setBulkImporting(false)}
        />
      ) : null}
    </WorkspaceShell>
  );
}

function BidReferenceInterviews({
  interviews,
  workspaceSlug,
  compact = false
}: {
  interviews: BidInterviewReference[];
  workspaceSlug: string;
  compact?: boolean;
}) {
  if (!interviews.length) {
    return <span className="record-muted">No reference interviews</span>;
  }

  const list = (
    <ol className={`reference-interview-list${compact ? " compact-reference-list" : ""}`}>
      {interviews.map((interview) => (
        <li key={interview.id}>
          <div>
            <strong>{interview.step}</strong>
            <span>
              {interview.profileName}
              {interview.profileDeleted ? " (deleted profile)" : ""}
            </span>
          </div>
          <span>
            {displayZonedDateTimeRange(interview.startAt, interview.endAt, interview.timeZone)}
          </span>
          <span>Interviewer: {interview.interviewer?.name ?? "Former member"}</span>
          <div className="record-links">
            <Link
              to={paths.workspaceInterview(workspaceSlug, interview.id)}
              onClick={(event) => event.stopPropagation()}
            >
              <ExternalLink aria-hidden="true" />
              Record
            </Link>
            <a
              href={interview.interviewLink}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => event.stopPropagation()}
            >
              <ExternalLink aria-hidden="true" />
              Link
            </a>
          </div>
          {interview.notes ? <p className="plain-notes">{interview.notes}</p> : null}
        </li>
      ))}
    </ol>
  );

  if (!compact) {
    return list;
  }

  return (
    <details
      className="record-details reference-interviews"
      onClick={(event) => event.stopPropagation()}
    >
      <summary>{interviewCountLabel(interviews.length)}</summary>
      {list}
    </details>
  );
}

function interviewCountLabel(count: number): string {
  return count === 1 ? "1 interview" : `${count} interviews`;
}

async function copyToClipboard(text: string, onError: (message: string) => void): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    onError("Copy failed. Check browser clipboard permission and try again.");
  }
}

function printResume(
  resume: string,
  profileName: string,
  onError: (message: string) => void
): void {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    onError("Allow popups to open the resume print preview.");
    return;
  }
  printWindow.opener = null;

  const printable = printableResumeHtml(resume);
  printWindow.document.open();
  printWindow.document.write(
    `<!doctype html><html><head><title>${escapeHtml(profileName)} Resume</title><style>body{font-family:Arial,sans-serif;margin:32px;line-height:1.35;color:#111827}pre{font:inherit;white-space:pre-wrap}@page{margin:0.5in}@media print{body{margin:0}}</style></head><body>${printable}</body></html>`
  );
  printWindow.document.close();
  printWindow.focus();
  window.setTimeout(() => printWindow.print(), 100);
}

function printableResumeHtml(resume: string): string {
  if (!/<[a-z][\s\S]*>/i.test(resume)) {
    return `<pre>${escapeHtml(resume)}</pre>`;
  }

  const parsed = new DOMParser().parseFromString(resume, "text/html");
  parsed
    .querySelectorAll("script,iframe,object,embed,form,input,button,link,meta,base")
    .forEach((element) => element.remove());
  parsed.querySelectorAll("*").forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      if (
        /^on/i.test(attribute.name) ||
        ((attribute.name === "href" || attribute.name === "src") &&
          /^\s*javascript:/i.test(attribute.value))
      ) {
        element.removeAttribute(attribute.name);
      }
    }
  });
  return parsed.body.innerHTML;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function richTextPlainText(value: RichTextDocument | null): string {
  if (!value) {
    return "";
  }

  return richTextNodeText(value)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function richTextNodeText(value: unknown): string {
  if (!value || typeof value !== "object") {
    return "";
  }
  const node = value as {
    type?: string;
    text?: string;
    content?: unknown[];
  };
  if (typeof node.text === "string") {
    return node.text;
  }
  const content = node.content?.map(richTextNodeText).filter(Boolean) ?? [];
  const separator = node.type === "paragraph" || node.type === "heading" ? "\n" : "";
  const suffix = node.type === "paragraph" || node.type === "heading" ? "\n" : "";
  if (node.type === "listItem") {
    return content.join("").trim() ? `- ${content.join("").trim()}\n` : "";
  }
  return `${content.join(separator)}${suffix}`;
}

function RecordLoading({ label }: { label: string }) {
  return (
    <div className="admin-empty-state">
      <LoaderCircle className="spin-icon" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

function TableLoadingRow({ colSpan, label }: { colSpan: number; label: string }) {
  return (
    <tr className="tracking-table-loading-row">
      <td colSpan={colSpan}>
        <LoaderCircle className="spin-icon" aria-hidden="true" />
        <span>{label}</span>
      </td>
    </tr>
  );
}

function canEditBid(bid: BidRecord): boolean {
  return bid.canEdit;
}

function canDeleteBid(bid: BidRecord): boolean {
  return bid.canDelete;
}

import { useMutation, useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { AccessErrorPanel } from "../../../components/shared/AccessErrorPanel";
import { LoadingSurface } from "../../../components/shared/LoadingSurface";
import { errorMessage, UserFacingError } from "../../../errors";
import { createApplyAssistantConnectionCode } from "../../../services/apply-assistant.service";
import { paths, workspaceRecoveryPath } from "../../../routing/paths";
import {
  sessionMatchesAuthScope,
  signOut,
  workspaceAuthScope,
  type AuthSession
} from "../../../services/auth.service";
import {
  fetchPublicWorkspace,
  fetchWorkspaceMembership,
  fetchWorkspaceSession
} from "../../../services/workspace.service";
import { currentImpersonation, endImpersonation } from "../../../services/impersonation.service";
import { useAuthStore } from "../../../stores/auth.store";
import { MfaGate } from "../../setup/MfaGate";
import { FirstPasswordChange } from "../components/FirstPasswordChange";
import { WorkspaceLandingPage } from "../components/WorkspaceLandingPage";
import { WorkspaceMembershipStatus } from "../components/WorkspaceMembershipStatus";
import { WorkspaceRegisterPage } from "../components/WorkspaceRegisterPage";
import type { WorkspaceView } from "../workspace.types";

const WorkspaceAccountPage = lazy(() =>
  import("../components/WorkspaceAccountPage").then((module) => ({
    default: module.WorkspaceAccountPage
  }))
);
const BidsPage = lazy(() =>
  import("../components/BidsPage").then((module) => ({
    default: module.BidsPage
  }))
);
const InterviewsPage = lazy(() =>
  import("../components/InterviewsPage").then((module) => ({
    default: module.InterviewsPage
  }))
);
const JobsPage = lazy(() =>
  import("../components/JobsPage").then((module) => ({
    default: module.JobsPage
  }))
);
const PaymentManagementPage = lazy(() =>
  import("../components/PaymentManagementPage").then((module) => ({
    default: module.PaymentManagementPage
  }))
);
const PaymentLedgerPage = lazy(() =>
  import("../components/PaymentLedgerPage").then((module) => ({
    default: module.PaymentLedgerPage
  }))
);
const TrackingProfilesPage = lazy(() =>
  import("../components/TrackingProfilesPage").then((module) => ({
    default: module.TrackingProfilesPage
  }))
);
const WorkspaceOverviewPage = lazy(() =>
  import("../components/WorkspaceOverviewPage").then((module) => ({
    default: module.WorkspaceOverviewPage
  }))
);
const WorkspaceUsersPage = lazy(() =>
  import("../components/WorkspaceUsersPage").then((module) => ({
    default: module.WorkspaceUsersPage
  }))
);

export function WorkspaceLoginAlias() {
  const { workspaceSlug = "" } = useParams();
  return <Navigate to={paths.workspaceRoot(workspaceSlug)} replace />;
}

function useExtensionSignInRequest(workspaceSlug: string) {
  const { search } = useLocation();
  if (workspaceSlug !== "big-ben") return null;
  const params = new URLSearchParams(search);
  for (const extension of ["resume-generator", "job-eligibility"] as const) {
    const request = params.get(extension);
    if (request && /^[a-f0-9-]{36}$/.test(request)) return { extension, request };
  }
  return null;
}

export function WorkspaceEntryRoute() {
  const { workspaceSlug = "" } = useParams();
  const request = useExtensionSignInRequest(workspaceSlug);
  const destination =
    paths.workspaceDashboard(workspaceSlug) +
    (request ? `?${request.extension}=${request.request}` : "");
  const session = useAuthStore((state) => state.session);
  const setSession = useAuthStore((state) => state.setSession);
  const navigate = useNavigate();
  const publicWorkspaceQuery = usePublicWorkspace(workspaceSlug);
  const workspaceSession = sessionMatchesAuthScope(session, workspaceAuthScope(workspaceSlug))
    ? session
    : null;

  if (workspaceSession) {
    return <Navigate to={destination} replace />;
  }

  if (publicWorkspaceQuery.isLoading) {
    return <LoadingSurface label="Loading workspace" />;
  }

  if (publicWorkspaceQuery.isError || !publicWorkspaceQuery.data) {
    return <WorkspaceNotFound onBack={() => navigate(paths.landing)} />;
  }

  return (
    <WorkspaceLandingPage
      workspace={publicWorkspaceQuery.data.workspace}
      onAuthenticated={(nextSession) => {
        setSession(nextSession);
        navigate(destination, { replace: true });
      }}
      onRecoverPassword={() => navigate(workspaceRecoveryPath(workspaceSlug))}
      onRegister={() => navigate(paths.workspaceRegister(workspaceSlug))}
    />
  );
}

export function WorkspaceRegisterRoute() {
  const { workspaceSlug = "" } = useParams();
  const session = useAuthStore((state) => state.session);
  const clearSession = useAuthStore((state) => state.clearSession);
  const navigate = useNavigate();
  const [registrationSubmitted, setRegistrationSubmitted] = useState(false);
  const publicWorkspaceQuery = usePublicWorkspace(workspaceSlug);
  const workspaceSession = sessionMatchesAuthScope(session, workspaceAuthScope(workspaceSlug))
    ? session
    : null;

  if (registrationSubmitted) {
    return (
      <AccessErrorPanel
        eyebrow="Registration submitted"
        title="Waiting for approval"
        detail="Your account is ready. A workspace admin must approve it before you can sign in and set up MFA."
        actionLabel="Back to sign in"
        onAction={() => navigate(paths.workspaceRoot(workspaceSlug))}
      />
    );
  }

  if (publicWorkspaceQuery.isLoading) {
    return <LoadingSurface label="Loading registration" />;
  }

  if (publicWorkspaceQuery.isError || !publicWorkspaceQuery.data) {
    return <WorkspaceNotFound onBack={() => navigate(paths.landing)} />;
  }

  return (
    <WorkspaceRegisterPage
      workspace={publicWorkspaceQuery.data.workspace}
      session={workspaceSession}
      onRegistered={() => {
        clearSession();
        setRegistrationSubmitted(true);
      }}
      onBack={() => navigate(paths.workspaceRoot(workspaceSlug))}
    />
  );
}

export function WorkspaceDashboardRoute() {
  return <WorkspaceProtectedRoute view="overview" />;
}

export function WorkspaceAccountRoute() {
  return <WorkspaceProtectedRoute view="account" />;
}

export function WorkspaceUsersRoute() {
  return <WorkspaceProtectedRoute view="users" />;
}

export function WorkspaceProfilesRoute() {
  return <WorkspaceProtectedRoute view="profiles" />;
}

export function WorkspaceBidsRoute() {
  return <WorkspaceProtectedRoute view="bids" />;
}

export function WorkspaceInterviewsRoute() {
  return <WorkspaceProtectedRoute view="interviews" />;
}

export function WorkspaceJobsRoute() {
  return <WorkspaceProtectedRoute view="jobs" />;
}

export function WorkspacePaymentsRoute() {
  return <WorkspaceProtectedRoute view="payments" />;
}

export function WorkspacePaymentLedgerRoute() {
  return <WorkspaceProtectedRoute view="payment-ledger" />;
}

function WorkspaceProtectedRoute({ view }: { view: WorkspaceView }) {
  const { workspaceSlug = "" } = useParams();
  const request = useExtensionSignInRequest(workspaceSlug);
  const session = useAuthStore((state) => state.session);
  const setSession = useAuthStore((state) => state.setSession);
  const clearSession = useAuthStore((state) => state.clearSession);
  const navigate = useNavigate();
  const scopedSession = sessionMatchesAuthScope(session, workspaceAuthScope(workspaceSlug))
    ? session
    : null;
  const membershipQuery = useQuery({
    queryKey: [
      "workspace-membership",
      workspaceSlug,
      scopedSession?.user.id,
      scopedSession?.accessToken.slice(-12)
    ],
    queryFn: () => fetchWorkspaceMembership(scopedSession as AuthSession, workspaceSlug),
    refetchInterval: 30000,
    refetchOnWindowFocus: "always",
    retry: false,
    enabled: Boolean(workspaceSlug) && Boolean(scopedSession)
  });

  if (!scopedSession) {
    const root = paths.workspaceRoot(workspaceSlug);
    return (
      <Navigate to={request ? `${root}?${request.extension}=${request.request}` : root} replace />
    );
  }
  const authenticatedWorkspaceSession = scopedSession;

  async function handleSignOut() {
    await signOut(authenticatedWorkspaceSession).catch(() => undefined);
    clearSession();
  }
  const registrationRequired =
    membershipQuery.error instanceof UserFacingError &&
    membershipQuery.error.code === "workspace_registration_required";

  if (membershipQuery.isLoading) {
    return <LoadingSurface label="Checking workspace access" />;
  }

  if (isMaintenance(membershipQuery.error)) return <MaintenanceNotice onSignOut={handleSignOut} />;
  if (membershipQuery.isError || !membershipQuery.data) {
    return (
      <AccessErrorPanel
        eyebrow="RGHS1 workspace"
        title={
          registrationRequired ? "Workspace registration required" : "Workspace access required"
        }
        detail={membershipQuery.error ? errorMessage(membershipQuery.error) : undefined}
        actionLabel={
          registrationRequired ? "Register this account" : "Sign in with another account"
        }
        onAction={() => {
          if (registrationRequired) {
            navigate(paths.workspaceRegister(workspaceSlug));
            return;
          }

          void handleSignOut().then(() => {
            navigate(paths.workspaceRoot(workspaceSlug), { replace: true });
          });
        }}
      />
    );
  }

  if (!membershipQuery.data.canAccess) {
    return (
      <WorkspaceMembershipStatus
        workspaceSession={membershipQuery.data}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <MfaGate
      session={authenticatedWorkspaceSession}
      issuerUrl={`${window.location.origin}${paths.workspaceRoot(workspaceSlug)}`}
      onVerified={setSession}
      onSignOut={handleSignOut}
    >
      <WorkspaceMfaContent
        session={authenticatedWorkspaceSession}
        workspaceSlug={workspaceSlug}
        view={view}
        onSignOut={handleSignOut}
      />
    </MfaGate>
  );
}

function isMaintenance(error: unknown) {
  return error instanceof UserFacingError && error.code === "workspace_maintenance";
}

function MaintenanceNotice({ onSignOut }: { onSignOut: () => void }) {
  return (
    <AccessErrorPanel
      eyebrow="Maintenance"
      title="This site is under maintenance"
      detail="Please contact your administrator for more information."
      actionLabel="Sign out"
      onAction={onSignOut}
    />
  );
}

type WorkspaceContentProps = {
  session: AuthSession;
  workspaceSlug: string;
  view: WorkspaceView;
  onSignOut: () => void;
};

function WorkspaceMfaContent(props: WorkspaceContentProps) {
  const { session, workspaceSlug, view } = props;
  const support = currentImpersonation(session, workspaceSlug);
  const expires = support ? Date.parse(support.expiresAt) : 0;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!expires) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expires]);
  const exit = useMutation({
    mutationFn: (id: string) => endImpersonation(session, workspaceSlug, id)
  });
  if (!support) return <WorkspaceContent {...props} />;
  const expired = now >= expires;
  return (
    <>
      <aside className="impersonation-banner" aria-label="Admin impersonation">
        <strong>
          {expired ? "Impersonation expired" : "Impersonating"} · {support.displayName}
        </strong>
        <button
          type="button"
          className="secondary-action compact-action"
          disabled={exit.isPending}
          onClick={() => exit.mutate(support.id)}
        >
          Return to admin
        </button>
        {exit.error ? <span role="alert">{errorMessage(exit.error)}</span> : null}
      </aside>
      {!expired &&
        (view === "account" || view === "users" || view === "payment-ledger" ? (
          <Navigate to={paths.workspaceBids(workspaceSlug)} replace />
        ) : (
          <WorkspaceContent {...props} session={{ ...session, impersonationId: support.id }} />
        ))}
    </>
  );
}

function WorkspaceContent({ session, workspaceSlug, view, onSignOut }: WorkspaceContentProps) {
  const request = useExtensionSignInRequest(workspaceSlug);
  const navigate = useNavigate();
  const workspaceSessionQuery = useQuery({
    queryKey: [
      "workspace-session",
      workspaceSlug,
      session.user.id,
      session.accessToken.slice(-12),
      session.impersonationId
    ],
    queryFn: () => fetchWorkspaceSession(session, workspaceSlug)
  });

  if (workspaceSessionQuery.isLoading) {
    return <LoadingSurface label="Opening workspace" />;
  }

  if (isMaintenance(workspaceSessionQuery.error))
    return <MaintenanceNotice onSignOut={onSignOut} />;
  if (workspaceSessionQuery.isError || !workspaceSessionQuery.data) {
    return (
      <AccessErrorPanel
        eyebrow="RGHS1 workspace"
        title="Workspace access failed"
        detail={workspaceSessionQuery.error ? errorMessage(workspaceSessionQuery.error) : undefined}
        actionLabel="Sign in again"
        onAction={onSignOut}
      />
    );
  }

  if (!workspaceSessionQuery.data.canAccess) {
    return (
      <WorkspaceMembershipStatus
        workspaceSession={workspaceSessionQuery.data}
        onSignOut={onSignOut}
      />
    );
  }

  if (workspaceSessionQuery.data.requiresPasswordChange) {
    if (session.impersonationId)
      return <p>This bidder needs to complete their first password change.</p>;
    return <FirstPasswordChange session={session} workspaceSlug={workspaceSlug} />;
  }

  if (
    (view === "users" || view === "payment-ledger") &&
    !workspaceSessionQuery.data.member.roleKeys.includes("admin")
  ) {
    return (
      <AccessErrorPanel
        eyebrow={workspaceSessionQuery.data.workspace.name}
        title="Workspace admin access required"
        onAction={() => navigate(paths.workspaceDashboard(workspaceSlug))}
      />
    );
  }

  if (view === "overview" && request && !session.impersonationId) {
    return (
      <ExtensionSignIn
        session={session}
        request={request}
        displayName={workspaceSessionQuery.data.member.displayName}
        onSignOut={onSignOut}
      />
    );
  }

  const sharedProps = {
    session,
    workspaceSession: workspaceSessionQuery.data,
    onSignOut
  };

  if (view === "account") {
    return (
      <Suspense fallback={<LoadingSurface label="Loading profile" />}>
        <WorkspaceAccountPage
          {...sharedProps}
          onRecoverPassword={() =>
            navigate(workspaceRecoveryPath(workspaceSlug, paths.workspaceAccount(workspaceSlug)))
          }
        />
      </Suspense>
    );
  }

  if (view === "users") {
    return (
      <Suspense fallback={<LoadingSurface label="Loading user management" />}>
        <WorkspaceUsersPage
          {...sharedProps}
          onRecoverPassword={() =>
            navigate(workspaceRecoveryPath(workspaceSlug, paths.workspaceUsers(workspaceSlug)))
          }
        />
      </Suspense>
    );
  }

  if (view === "profiles") {
    return (
      <Suspense fallback={<LoadingSurface label="Loading profiles" />}>
        <TrackingProfilesPage
          {...sharedProps}
          onRecoverPassword={() =>
            navigate(workspaceRecoveryPath(workspaceSlug, paths.workspaceProfiles(workspaceSlug)))
          }
        />
      </Suspense>
    );
  }

  if (view === "bids") {
    return (
      <Suspense fallback={<LoadingSurface label="Loading bids" />}>
        <BidsPage
          {...sharedProps}
          onRecoverPassword={() =>
            navigate(workspaceRecoveryPath(workspaceSlug, paths.workspaceBids(workspaceSlug)))
          }
        />
      </Suspense>
    );
  }

  if (view === "interviews") {
    return (
      <Suspense fallback={<LoadingSurface label="Loading interviews" />}>
        <InterviewsPage
          {...sharedProps}
          onRecoverPassword={() =>
            navigate(workspaceRecoveryPath(workspaceSlug, paths.workspaceInterviews(workspaceSlug)))
          }
        />
      </Suspense>
    );
  }

  if (view === "jobs") {
    return (
      <Suspense fallback={<LoadingSurface label="Loading jobs" />}>
        <JobsPage
          {...sharedProps}
          onRecoverPassword={() =>
            navigate(workspaceRecoveryPath(workspaceSlug, paths.workspaceJobs(workspaceSlug)))
          }
        />
      </Suspense>
    );
  }

  if (view === "payments") {
    return (
      <Suspense fallback={<LoadingSurface label="Loading payments" />}>
        <PaymentManagementPage
          {...sharedProps}
          onRecoverPassword={() =>
            navigate(workspaceRecoveryPath(workspaceSlug, paths.workspacePayments(workspaceSlug)))
          }
        />
      </Suspense>
    );
  }

  if (view === "payment-ledger") {
    return (
      <Suspense fallback={<LoadingSurface label="Loading user ledger" />}>
        <PaymentLedgerPage
          {...sharedProps}
          onRecoverPassword={() =>
            navigate(
              workspaceRecoveryPath(workspaceSlug, paths.workspacePaymentLedger(workspaceSlug))
            )
          }
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<LoadingSurface label="Loading dashboard" />}>
      <WorkspaceOverviewPage
        {...sharedProps}
        onRecoverPassword={() =>
          navigate(workspaceRecoveryPath(workspaceSlug, paths.workspaceDashboard(workspaceSlug)))
        }
      />
    </Suspense>
  );
}

function usePublicWorkspace(workspaceSlug: string) {
  return useQuery({
    queryKey: ["public-workspace", workspaceSlug],
    queryFn: () => fetchPublicWorkspace(workspaceSlug),
    enabled: Boolean(workspaceSlug)
  });
}

function WorkspaceNotFound({ onBack }: { onBack: () => void }) {
  return (
    <AccessErrorPanel eyebrow="RGHS1 workspace" title="Workspace not found" onAction={onBack} />
  );
}

function ExtensionSignIn({
  session,
  request,
  displayName,
  onSignOut
}: {
  session: AuthSession;
  request: NonNullable<ReturnType<typeof useExtensionSignInRequest>>;
  displayName: string;
  onSignOut: () => void;
}) {
  const isGuard = request.extension === "job-eligibility";
  const extensionName = isGuard ? "Job Eligibility Guard" : "Resume Generator";
  const connect = useMutation({
    mutationFn: async () => {
      const connection = await createApplyAssistantConnectionCode(session, "big-ben", {
        scopes: isGuard ? ["apply_assistant:use"] : ["apply_assistant:use", "application:create"],
        ttlMinutes: 1
      });
      window.postMessage(
        { type: `rghs-${request.extension}-code`, request: request.request, code: connection.code },
        window.location.origin
      );
    }
  });

  return (
    <main className="panel">
      <h1>Sign in to {extensionName}</h1>
      <p>Continue as {displayName} to use your Big Ben records in the extension.</p>
      <button type="button" onClick={() => connect.mutate()} disabled={connect.isPending}>
        Continue as {displayName}
      </button>
      <button type="button" onClick={onSignOut}>
        Sign in with a different account
      </button>
      {connect.error ? <p role="alert">{errorMessage(connect.error)}</p> : null}
      {connect.isSuccess ? (
        <p role="status">Check the {extensionName} extension for the connection result.</p>
      ) : null}
    </main>
  );
}
